import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import type { ChannelInfo, CollectionState, ConnectionState, CustomStatRule, ReactionEventRecord, StoredMessage, ViewEventRecord } from "./types";

const dataDir = path.resolve(process.env.DATA_DIR || "./data");
const localPath = path.join(dataDir, "channel-wrapped.store.json");

function clean(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== "object") return value;
  if (Buffer.isBuffer(value)) return { __type: "Buffer", base64: value.toString("base64") };
  if (Array.isArray(value)) return value.map(clean);
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const cleaned = clean(child);
    if (cleaned !== undefined) out[key] = cleaned;
  }
  return out;
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function initializeFirestore(): Firestore | null {
  const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
  if (serviceAccountPath) {
    const serviceAccount = JSON.parse(readFileSync(serviceAccountPath, "utf8")) as {
      project_id?: string;
      client_email?: string;
      private_key?: string;
    };
    const projectId = serviceAccount.project_id;
    const clientEmail = serviceAccount.client_email;
    const privateKey = serviceAccount.private_key?.replace(/\\n/g, "\n");
    if (!projectId || !clientEmail || !privateKey) {
      throw new Error("Firebase service-account file is missing required fields.");
    }
    const app = getApps()[0] || initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
    return getFirestore(app);
  }

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!projectId || !clientEmail || !privateKey) return null;
  const app = getApps()[0] || initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
  return getFirestore(app);
}

export const firestore = initializeFirestore();
export const persistenceMode: "firestore" | "local" = firestore ? "firestore" : "local";

const initialCollection: CollectionState = {
  status: "not_started", channelId: null,
  periodStart: Math.floor(Date.UTC(2025, 11, 21) / 1000),
  periodEnd: Math.floor(Date.UTC(2026, 11, 22) / 1000) - 1,
  cursor: 0, scanned: 0, saved: 0,
  lastCheckpointAt: null, startedAt: null, completedAt: null,
  lastError: null, retries: 0
};

interface LocalData {
  channel: ChannelInfo | null;
  messages: StoredMessage[];
  collection: CollectionState;
  connection: ConnectionState;
  reactionEvents: ReactionEventRecord[];
  viewEvents: ViewEventRecord[];
  customStats: CustomStatRule[];
}
const initialLocal: LocalData = {
  channel: null,
  messages: [],
  collection: initialCollection,
  connection: { status: "disconnected", connected: false, updatedAt: new Date().toISOString(), qr: null, pairingCode: null },
  reactionEvents: [],
  viewEvents: [],
  customStats: []
};

class LocalStore {
  private state: LocalData | null = null;
  private queue: Promise<void> = Promise.resolve();

  private async load(): Promise<LocalData> {
    if (this.state) return this.state;
    await mkdir(dataDir, { recursive: true });
    try {
      this.state = { ...structuredClone(initialLocal), ...JSON.parse(await readFile(localPath, "utf8")) } as LocalData;
    } catch {
      this.state = structuredClone(initialLocal);
    }
    return this.state;
  }

  private async mutate<T>(fn: (state: LocalData) => T | Promise<T>): Promise<T> {
    let result!: T;
    const task = this.queue.then(async () => {
      const state = await this.load();
      result = await fn(state);
      const temp = `${localPath}.tmp`;
      await writeFile(temp, JSON.stringify(clean(state)), "utf8");
      await rename(temp, localPath);
    });
    this.queue = task.then(() => undefined, () => undefined);
    await task;
    return result;
  }

  async getChannel() { return (await this.load()).channel; }
  async saveChannel(channel: ChannelInfo) { return this.mutate(state => { state.channel = channel; }); }
  async getMessages(channelId?: string) {
    return (await this.load()).messages.filter(item => !channelId || item.channelId === channelId);
  }
  async upsertMessages(messages: StoredMessage[]) {
    return this.mutate(state => {
      const existing = new Set(state.messages.map(item => item.id));
      let added = 0;
      for (const message of messages) {
        if (!existing.has(message.id)) added++;
        const index = state.messages.findIndex(item => item.id === message.id);
        if (index >= 0) state.messages[index] = message;
        else state.messages.push(message);
      }
      return added;
    });
  }
  async getCollection() { return (await this.load()).collection; }
  async setCollection(patch: Partial<CollectionState>) {
    return this.mutate(state => { state.collection = { ...state.collection, ...patch }; });
  }
  async getConnection() { return (await this.load()).connection; }
  async setConnection(patch: Partial<ConnectionState>) {
    return this.mutate(state => { state.connection = { ...state.connection, ...patch, updatedAt: new Date().toISOString() }; });
  }
  async saveReactionEvent(event: ReactionEventRecord) {
    return this.mutate(state => {
      if (!state.reactionEvents.some(item => item.id === event.id)) state.reactionEvents.push(event);
    });
  }
  async saveViewEvent(event: ViewEventRecord) {
    return this.mutate(state => {
      if (!state.viewEvents.some(item => item.id === event.id)) state.viewEvents.push(event);
    });
  }
  async getCustomStats(): Promise<CustomStatRule[]> { return (await this.load()).customStats || []; }
  async saveCustomStat(rule: CustomStatRule) {
    return this.mutate(state => {
      state.customStats ||= [];
      const index = state.customStats.findIndex(item => item.id === rule.id);
      if (index >= 0) state.customStats[index] = rule;
      else state.customStats.push(rule);
    });
  }
  async deleteCustomStat(id: string) {
    return this.mutate(state => { state.customStats = (state.customStats || []).filter(item => item.id !== id); });
  }
  async getBackupData() {
    const state = await this.load();
    return {
      format: "channel-wrapped-backup",
      version: 1,
      exportedAt: new Date().toISOString(),
      channel: state.channel,
      messages: state.messages,
      collection: state.collection,
      reactionEvents: state.reactionEvents,
      viewEvents: state.viewEvents,
      customStats: state.customStats || []
    };
  }
  async importBackup(data: { channel?: ChannelInfo | null; messages?: StoredMessage[]; collection?: CollectionState; reactionEvents?: ReactionEventRecord[]; viewEvents?: ViewEventRecord[]; customStats?: CustomStatRule[] }) {
    return this.mutate(state => {
      if (data.channel) state.channel = data.channel;
      const ids = new Set(state.messages.map(item => item.id));
      for (const message of data.messages || []) {
        if (!ids.has(message.id)) state.messages.push(message);
      }
      if (data.collection) state.collection = { ...state.collection, ...data.collection };
      for (const event of data.reactionEvents || []) if (!state.reactionEvents.some(item => item.id === event.id)) state.reactionEvents.push(event);
      for (const event of data.viewEvents || []) if (!state.viewEvents.some(item => item.id === event.id)) state.viewEvents.push(event);
      state.customStats ||= [];
      for (const rule of data.customStats || []) {
        const index = state.customStats.findIndex(item => item.id === rule.id);
        if (index >= 0) state.customStats[index] = rule; else state.customStats.push(rule);
      }
    });
  }
}

class FirestoreStore {
  private connectionCache: ConnectionState | null = null;
  constructor(private db: Firestore) {}
  async getChannel(): Promise<ChannelInfo | null> {
    const snapshot = await this.db.collection("channels").limit(1).get();
    return snapshot.empty ? null : snapshot.docs[0].data() as ChannelInfo;
  }
  async saveChannel(channel: ChannelInfo) {
    await this.db.collection("channels").doc(hash(channel.id)).set(clean(channel) as Record<string, unknown>, { merge: true });
  }
  async getMessages(channelId?: string): Promise<StoredMessage[]> {
    let query: FirebaseFirestore.Query = this.db.collection("messages");
    if (channelId) query = query.where("channelId", "==", channelId);
    const snapshot = await query.get();
    return snapshot.docs.map(doc => doc.data() as StoredMessage);
  }
  async upsertMessages(messages: StoredMessage[]): Promise<number> {
    let added = 0;
    for (let start = 0; start < messages.length; start += 400) {
      const part = messages.slice(start, start + 400);
      const refs = part.map(message => this.db.collection("messages").doc(hash(message.id)));
      const old = await this.db.getAll(...refs);
      const batch = this.db.batch();
      for (let index = 0; index < part.length; index++) {
        if (!old[index].exists) added++;
        batch.set(refs[index], clean(part[index]) as Record<string, unknown>, { merge: true });
        const message = part[index];
        for (const reaction of message.reactionCounts || []) {
          const reactionId = hash(`${message.id}:${reaction.code}`);
          batch.set(this.db.collection("reactions").doc(reactionId), {
            channelId: message.channelId,
            messageId: message.id,
            emoji: reaction.code,
            count: reaction.count,
            source: "newsletter-history"
          }, { merge: true });
        }
      }
      await batch.commit();
    }
    return added;
  }
  async getCollection(): Promise<CollectionState> {
    const snapshot = await this.db.collection("collectionSessions").doc("active").get();
    return snapshot.exists ? { ...initialCollection, ...snapshot.data() } as CollectionState : initialCollection;
  }
  async setCollection(patch: Partial<CollectionState>) {
    await this.db.collection("collectionSessions").doc("active").set({ ...(clean(patch) as Record<string, unknown>), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  }
  async getConnection(): Promise<ConnectionState> {
    if (this.connectionCache) return this.connectionCache;
    const snapshot = await this.db.collection("privateState").doc("connection").get();
    this.connectionCache = snapshot.exists
      ? snapshot.data() as ConnectionState
      : { status: "disconnected", connected: false, updatedAt: new Date().toISOString(), qr: null, pairingCode: null };
    return this.connectionCache;
  }
  async setConnection(patch: Partial<ConnectionState>) {
    const current = await this.getConnection();
    const updatedAt = new Date().toISOString();
    // Update runtime state before the remote write so the live UI remains accurate
    // even if Firestore temporarily rejects a status write because of quota limits.
    this.connectionCache = { ...current, ...patch, updatedAt };
    await this.db.collection("privateState").doc("connection").set({ ...(clean(patch) as Record<string, unknown>), updatedAt }, { merge: true });
  }
  async saveReactionEvent(event: ReactionEventRecord) {
    await this.db.collection("reactionEvents").doc(hash(event.id)).set(clean(event) as Record<string, unknown>, { merge: true });
  }
  async saveViewEvent(event: ViewEventRecord) {
    await this.db.collection("viewEvents").doc(hash(event.id)).set(clean(event) as Record<string, unknown>, { merge: true });
  }
  async getCustomStats(): Promise<CustomStatRule[]> {
    const snapshot = await this.db.collection("customStats").get();
    return snapshot.docs.map(doc => doc.data() as CustomStatRule);
  }
  async saveCustomStat(rule: CustomStatRule) {
    await this.db.collection("customStats").doc(hash(rule.id)).set(clean(rule) as Record<string, unknown>, { merge: true });
  }
  async deleteCustomStat(id: string) {
    await this.db.collection("customStats").doc(hash(id)).delete();
  }
  async getBackupData() {
    const [channel, messages, collection, reactions, views, customStats] = await Promise.all([this.getChannel(), this.getMessages(), this.getCollection(), this.db.collection("reactionEvents").get(), this.db.collection("viewEvents").get(), this.getCustomStats()]);
    return { format: "channel-wrapped-backup", version: 1, exportedAt: new Date().toISOString(), channel, messages, collection, reactionEvents: reactions.docs.map(doc => doc.data()), viewEvents: views.docs.map(doc => doc.data()), customStats };
  }
  async importBackup(data: { channel?: ChannelInfo | null; messages?: StoredMessage[]; collection?: CollectionState; reactionEvents?: ReactionEventRecord[]; viewEvents?: ViewEventRecord[]; customStats?: CustomStatRule[] }) {
    if (data.channel) await this.saveChannel(data.channel);
    if (data.messages?.length) await this.upsertMessages(data.messages);
    if (data.collection) await this.setCollection(data.collection);
    for (const event of data.reactionEvents || []) await this.saveReactionEvent(event);
    for (const event of data.viewEvents || []) await this.saveViewEvent(event);
    for (const rule of data.customStats || []) await this.saveCustomStat(rule);
  }
}

const active = firestore ? new FirestoreStore(firestore) : new LocalStore();

export const store = {
  getChannel: () => active.getChannel(),
  saveChannel: (channel: ChannelInfo) => active.saveChannel(channel),
  getMessages: (channelId?: string) => active.getMessages(channelId),
  upsertMessages: (messages: StoredMessage[]) => active.upsertMessages(messages),
  getCollection: () => active.getCollection(),
  setCollection: (patch: Partial<CollectionState>) => active.setCollection(patch),
  getConnection: () => active.getConnection(),
  setConnection: (patch: Partial<ConnectionState>) => active.setConnection(patch),
  saveReactionEvent: (event: ReactionEventRecord) => active.saveReactionEvent(event),
  saveViewEvent: (event: ViewEventRecord) => active.saveViewEvent(event),
  getCustomStats: () => active.getCustomStats(),
  saveCustomStat: (rule: CustomStatRule) => active.saveCustomStat(rule),
  deleteCustomStat: (id: string) => active.deleteCustomStat(id),
  getBackupData: () => active.getBackupData(),
  importBackup: (data: { channel?: ChannelInfo | null; messages?: StoredMessage[]; collection?: CollectionState; reactionEvents?: ReactionEventRecord[]; viewEvents?: ViewEventRecord[]; customStats?: CustomStatRule[] }) => active.importBackup(data)
};

