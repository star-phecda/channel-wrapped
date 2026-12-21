import { parseNewsletterPage } from "./newsletter-parser";
import { store } from "./storage";
import { whatsapp } from "./whatsapp";
import type { CollectionState } from "./types";

const BATCH_SIZE = Math.min(100, Math.max(10, Number(process.env.COLLECTION_BATCH_SIZE || 100)));
const BATCH_DELAY = Math.max(250, Number(process.env.COLLECTION_BATCH_DELAY_MS || 1200));
const MAX_RETRIES = Math.max(1, Number(process.env.MAX_COLLECTION_RETRIES || 5));
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export class HistoricalCollector {
  private running = false;
  private pauseRequested = false;
  private stopRequested = false;
  private runPromise: Promise<void> | null = null;
  private resumeRequested = false;

  async status() { return store.getCollection(); }

  private async backwardCursor(channelId: string, state: CollectionState): Promise<number> {
    if (state.cursorDirection === "before") return state.cursor;
    // Older deployments persisted an `after` cursor at the newest server ID.
    // Resume safely from the oldest already-saved ID instead of skipping history.
    const messages = await store.getMessages(channelId);
    const ids = messages
      .map(message => message.serverIdNumber)
      .filter((value): value is number => value !== null && Number.isSafeInteger(value) && value > 0);
    return ids.reduce((oldest, id) => Math.min(oldest, id), Number.POSITIVE_INFINITY) === Number.POSITIVE_INFINITY
      ? 0
      : ids.reduce((oldest, id) => Math.min(oldest, id), Number.POSITIVE_INFINITY);
  }

  async start() {
    const channel = await store.getChannel();
    if (!channel) throw new Error("Resolve a channel before starting historical collection.");
    if (!whatsapp.isSocketReady()) throw new Error("WhatsApp is still reconnecting on the server. Wait until the live connection is ready, then start collection.");
    if (this.running) return;
    const previous = await store.getCollection();
    const sameChannel = previous.channelId === channel.id;
    const cursor = sameChannel ? await this.backwardCursor(channel.id, previous) : 0;
    const next: CollectionState = {
      ...previous,
      status: "collecting",
      channelId: channel.id,
      periodStart: sameChannel ? previous.periodStart : Math.floor(Date.UTC(2025, 11, 21) / 1000),
      periodEnd: sameChannel ? previous.periodEnd : Math.floor(Date.UTC(2026, 11, 22) / 1000) - 1,
      cursor,
      cursorDirection: "before",
      scanned: sameChannel ? previous.scanned : 0,
      saved: sameChannel ? previous.saved : 0,
      startedAt: sameChannel && previous.startedAt ? previous.startedAt : new Date().toISOString(),
      lastError: null,
      completedAt: null,
      retries: 0
    };
    await store.setCollection(next);
    this.pauseRequested = false;
    this.stopRequested = false;
    this.launch();
  }

  async resume() {
    const current = await store.getCollection();
    if (!current.channelId) throw new Error("No channel is selected.");
    if (this.running) {
      this.resumeRequested = true;
      return;
    }
    if (!whatsapp.isSocketReady()) throw new Error("WhatsApp is still reconnecting on the server. Collection will resume when the live connection returns.");
    const cursor = await this.backwardCursor(current.channelId, current);
    await store.setCollection({ status: "collecting", cursor, cursorDirection: "before", lastError: null });
    this.pauseRequested = false;
    this.stopRequested = false;
    this.launch();
  }

  async pause() {
    this.pauseRequested = true;
    await store.setCollection({ status: "paused" });
  }

  async stop() {
    this.stopRequested = true;
    this.pauseRequested = false;
    await store.setCollection({ status: "interrupted", lastError: "Stopped by user. The last checkpoint is safe to resume." });
  }

  async recoverAfterRestart() {
    const current = await store.getCollection();
    if (current.status === "collecting") {
      await store.setCollection({ status: "interrupted", lastError: "Worker restarted. The saved cursor is ready for resumption." });
    }
  }

  async resumeAfterReconnect() {
    const current = await store.getCollection();
    if (current.status === "interrupted" && !current.lastError?.startsWith("Stopped by user.")) {
      await this.resume();
    }
  }

  private launch() {
    if (this.running) return;
    this.running = true;
    this.runPromise = this.run().finally(() => {
      this.running = false;
      this.runPromise = null;
      if (this.resumeRequested) {
        this.resumeRequested = false;
        void this.resume().catch(error => {
          const message = error instanceof Error ? error.message : "Collection could not resume after reconnection.";
          console.error("[collector] Deferred resume failed:", message);
          void store.setCollection({ status: "interrupted", lastError: message });
        });
      }
    });
  }

  private async run() {
    try {
      while (true) {
        const state = await store.getCollection();
        if (this.stopRequested || state.status === "interrupted") return;
        if (this.pauseRequested || state.status === "paused") return;
        if (!whatsapp.isSocketReady()) {
          const message = "WhatsApp disconnected before the next batch. The saved checkpoint is safe; collection will resume automatically after reconnection.";
          console.warn("[collector]", message);
          await store.setCollection({ status: "interrupted", lastError: message });
          return;
        }

        let raw: unknown;
        let attempt = 0;
        while (attempt < MAX_RETRIES) {
          try {
            const socket = whatsapp.getSocket() as unknown as {
              query: (node: {
                tag: string;
                attrs: Record<string, string>;
                content: Array<{ tag: string; attrs: Record<string, string> }>;
              }) => Promise<unknown>;
              generateMessageTag: () => string;
            };
            // Historical traversal uses an exclusive `before` server-ID cursor.
            // `after` walks toward newer posts and was the reason collection stopped
            // after the latest 107 records instead of moving into older history.
            console.info("[collector] Fetching newsletter history batch with backward cursor", {
              channelId: state.channelId,
              count: BATCH_SIZE,
              before: state.cursor || null
            });
            raw = await socket.query({
              tag: "iq",
              attrs: {
                id: socket.generateMessageTag(),
                type: "get",
                to: "s.whatsapp.net",
                xmlns: "newsletter"
              },
              content: [{
                tag: "messages",
                attrs: {
                  type: "jid",
                  jid: state.channelId!,
                  count: String(BATCH_SIZE),
                  ...(state.cursor > 0 ? { before: String(state.cursor) } : {})
                }
              }]
            });
            if (!raw || typeof raw !== "object") {
              throw new Error("WhatsApp returned no response to the newsletter messages query. The server may have rejected the request or timed out.");
            }
            break;
          } catch (error) {
            attempt++;
            const fetchError = error instanceof Error ? error.message : "Newsletter fetch failed";
            console.warn("[collector] Newsletter history fetch failed", {
              attempt,
              maxRetries: MAX_RETRIES,
              message: fetchError
            });
            await store.setCollection({ retries: attempt, lastError: fetchError });
            if (attempt >= MAX_RETRIES) {
              await store.setCollection({ status: "interrupted", lastError: "Fetch retries exhausted. The last completed batch is saved." });
              return;
            }
            await sleep(Math.min(30_000, 1000 * 2 ** attempt));
          }
        }

        const page = parseNewsletterPage(raw, state.channelId!);
        const root = raw && typeof raw === "object" ? raw as { tag?: string; content?: unknown } : null;
        const childTags = root && Array.isArray(root.content)
          ? root.content.map((item: unknown) => item && typeof item === "object" ? (item as { tag?: string }).tag || "untagged" : "unknown")
          : [];
        console.info("[collector] Newsletter batch parsed", {
          rootTag: root?.tag || "unknown",
          childTags,
          messageNodes: page.nodeCount,
          parsedMessages: page.messages.length,
          missingServerIds: page.missingServerIds
        });
        const hasMessagesContainer = Boolean(root && Array.isArray(root.content) && root.content.some((item: unknown) => item && typeof item === "object" && (item as { tag?: string }).tag === "messages"));
        if (!hasMessagesContainer) {
          await store.setCollection({ status: "interrupted", lastCheckpointAt: new Date().toISOString(), lastError: "WhatsApp returned an unexpected newsletter history response without a messages container. Existing posts were preserved." });
          return;
        }
        if (!page.nodeCount || !page.messages.length) {
          await store.setCollection({ status: "completed", lastCheckpointAt: new Date().toISOString(), completedAt: new Date().toISOString(), lastError: null });
          return;
        }

        const timestamps = page.messages
          .map(message => message.timestamp)
          .filter((value): value is number => value !== null && Number.isSafeInteger(value));
        const oldestTimestamp = timestamps.length ? Math.min(...timestamps) : null;
        const inPeriod = page.messages.filter(message => message.timestamp === null || (message.timestamp >= state.periodStart && message.timestamp <= state.periodEnd));
        const saved = await store.upsertMessages(inPeriod);
        const scanned = state.scanned + page.nodeCount;
        const savedTotal = state.saved + saved;
        console.info("[collector] Newsletter history batch saved", {
          scannedThisBatch: page.nodeCount,
          inPeriodThisBatch: inPeriod.length,
          newlySavedThisBatch: saved,
          scannedTotal: scanned,
          savedTotal,
          oldestServerId: page.minServerId,
          newestServerId: page.maxServerId,
          oldestTimestamp
        });
        const nextCursor = page.minServerId;

        if (nextCursor === null || (state.cursor > 0 && nextCursor >= state.cursor)) {
          await store.setCollection({
            status: "interrupted",
            scanned, saved: savedTotal,
            lastCheckpointAt: new Date().toISOString(),
            lastError: "The oldest numeric server_id did not move backward. Collection paused to prevent duplicate-page looping; stored posts were preserved."
          });
          return;
        }

        const reachedPeriodStart = oldestTimestamp !== null && oldestTimestamp < state.periodStart;
        const checkpointAt = new Date().toISOString();
        await store.setCollection({
          status: this.stopRequested ? "interrupted" : this.pauseRequested ? "paused" : reachedPeriodStart ? "completed" : "collecting",
          scanned,
          saved: savedTotal,
          cursor: nextCursor,
          cursorDirection: "before",
          lastCheckpointAt: checkpointAt,
          completedAt: reachedPeriodStart ? checkpointAt : null,
          lastError: this.stopRequested ? "Stopped by user. The last completed batch is safe to resume." : page.missingServerIds ? `${page.missingServerIds} message record(s) lacked numeric server_id values; raw records were retained.` : null,
          retries: 0
        });

        if (this.stopRequested || this.pauseRequested || reachedPeriodStart) return;
        if (page.nodeCount < BATCH_SIZE) {
          console.info("[collector] WhatsApp returned a short history page; continuing with the before cursor.", { returned: page.nodeCount, before: nextCursor });
        }
        await sleep(BATCH_DELAY);
      }
    } catch (error) {
      await store.setCollection({
        status: "interrupted",
        lastError: error instanceof Error ? error.message : "Collection worker failed",
        lastCheckpointAt: new Date().toISOString()
      });
    }
  }
}

export const collector = new HistoricalCollector();
whatsapp.setReadyHandler(() => collector.resumeAfterReconnect());
