import { randomBytes, randomUUID, createCipheriv, createDecipheriv } from "node:crypto";
import path from "node:path";
import { rm } from "node:fs/promises";
import pino from "pino";
import {
  BufferJSON, initAuthCreds, makeCacheableSignalKeyStore, useMultiFileAuthState,
  type AuthenticationState, type SignalDataSet, type SignalDataType, type SignalDataTypeMap, type SignalKeyStore
} from "@whiskeysockets/baileys";
import { firestore } from "./storage";

function encryptionKey(): Buffer {
  const raw = process.env.AUTH_STATE_ENCRYPTION_KEY || "";
  const key = /^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("AUTH_STATE_ENCRYPTION_KEY must decode to exactly 32 bytes (64 hex characters or base64).");
  return key;
}
function seal(value: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv.toString("base64"), cipher.getAuthTag().toString("base64"), encrypted.toString("base64")].join(".");
}
function unseal(value: string, key: Buffer): string {
  const [ivText, tagText, bodyText] = value.split(".");
  if (!ivText || !tagText || !bodyText) throw new Error("Stored WhatsApp auth record is malformed.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivText, "base64"));
  decipher.setAuthTag(Buffer.from(tagText, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(bodyText, "base64")), decipher.final()]).toString("utf8");
}
const serialize = (value: unknown) => JSON.stringify(value, BufferJSON.replacer);
const deserialize = <T>(value: string): T => JSON.parse(value, BufferJSON.reviver) as T;

async function firestoreAuthState(): Promise<{ state: AuthenticationState; saveCreds: () => Promise<void>; clear: () => Promise<void> }> {
  if (!firestore) throw new Error("Firestore is not configured.");
  const key = encryptionKey();
  const root = firestore.collection("privateState").doc("whatsappAuth");
  const rootSnapshot = await root.get();
  const savedGeneration = rootSnapshot.data()?.generation;
  // Existing deployments stored creds and keys directly on the root document.
  // Continue reading that legacy layout, then isolate fresh sessions under a
  // generation-specific document so late writes from an old socket cannot leak in.
  const generation = typeof savedGeneration === "string" && savedGeneration ? savedGeneration : "legacy";
  const authDocument = generation === "legacy" ? root : root.collection("sessions").doc(generation);
  const authDoc = generation === "legacy" ? rootSnapshot : await authDocument.get();
  const keyCollection = authDocument.collection("keys");
  const creds = authDoc.exists && typeof authDoc.data()?.sealed === "string"
    ? deserialize<AuthenticationState["creds"]>(unseal(authDoc.data()!.sealed as string, key))
    : initAuthCreds();

  const keys: SignalKeyStore = {
    get: async <T extends SignalDataType>(type: T, ids: string[]) => {
      const refs = ids.map(id => keyCollection.doc(Buffer.from(`${type}:${id}`).toString("base64url")));
      const snapshots = refs.length ? await firestore!.getAll(...refs) : [];
      const result: Record<string, SignalDataTypeMap[T]> = {};
      snapshots.forEach((snapshot, index) => {
        const sealed = snapshot.data()?.sealed;
        if (typeof sealed === "string") result[ids[index]] = deserialize<SignalDataTypeMap[T]>(unseal(sealed, key));
      });
      return result;
    },
    set: async (data: SignalDataSet) => {
      const entries: Array<{ ref: FirebaseFirestore.DocumentReference; type: string; id: string; value: unknown | null }> = [];
      for (const [type, values] of Object.entries(data) as Array<[string, Record<string, unknown | null>]>) {
        for (const [id, value] of Object.entries(values || {})) {
          const docId = Buffer.from(`${type}:${id}`).toString("base64url");
          entries.push({ ref: keyCollection.doc(docId), type, id, value });
        }
      }
      for (let start = 0; start < entries.length; start += 400) {
        const batch = firestore!.batch();
        for (const entry of entries.slice(start, start + 400)) {
          if (entry.value === null) batch.delete(entry.ref);
          else batch.set(entry.ref, { type: entry.type, id: entry.id, sealed: seal(serialize(entry.value), key) });
        }
        await batch.commit();
      }
    },
    clear: async () => {
      // Atomically abandon the old key collection. Old keys become unreachable,
      // and the next loadAuthState() starts with fresh credentials without an
      // expensive full-collection read/delete during a pairing request.
      await root.set({ generation: randomUUID(), updatedAt: new Date().toISOString() }, { merge: true });
    },
    listIds: async function* <T extends SignalDataType>(type: T) {
      const snapshot = await keyCollection.where("type", "==", type).get();
      for (const doc of snapshot.docs) yield String(doc.data().id);
    },
    list: async function* <T extends SignalDataType>(type: T) {
      const snapshot = await keyCollection.where("type", "==", type).get();
      for (const doc of snapshot.docs) {
        const data = doc.data();
        if (typeof data.sealed === "string") yield [String(data.id), deserialize<SignalDataTypeMap[T]>(unseal(data.sealed, key))] as const;
      }
    }
  };

  return {
    state: { creds, keys: makeCacheableSignalKeyStore(keys, pino({ level: "silent" })) },
    saveCreds: async () => { await authDocument.set({ sealed: seal(serialize(creds), key), updatedAt: new Date().toISOString() }, { merge: true }); },
    clear: async () => keys.clear?.()
  };
}

export async function loadAuthState() {
  if (firestore) return firestoreAuthState();
  if (process.env.NODE_ENV === "production") {
    throw new Error("Production WhatsApp auth requires Firestore and AUTH_STATE_ENCRYPTION_KEY.");
  }
  const folder = path.resolve(process.env.DATA_DIR || "./data", "auth_info_baileys");
  const state = await useMultiFileAuthState(folder);
  return { ...state, clear: async () => { await rm(folder, { recursive: true, force: true }); } };
}
