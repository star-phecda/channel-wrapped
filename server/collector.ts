import { parseNewsletterPage } from "./newsletter-parser";
import { store } from "./storage";
import { whatsapp } from "./whatsapp";
import type { CollectionState } from "./types";

const BATCH_SIZE = Math.min(500, Math.max(10, Number(process.env.COLLECTION_BATCH_SIZE || 100)));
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

  async start() {
    const channel = await store.getChannel();
    if (!channel) throw new Error("Resolve a channel before starting historical collection.");
    if (!whatsapp.isSocketReady()) throw new Error("WhatsApp is still reconnecting on the server. Wait until the live connection is ready, then start collection.");
    if (this.running) return;
    const previous = await store.getCollection();
    const next: CollectionState = {
      ...previous,
      status: "collecting",
      channelId: channel.id,
      periodStart: previous.channelId === channel.id ? previous.periodStart : Math.floor(Date.UTC(2025, 11, 21) / 1000),
      periodEnd: previous.channelId === channel.id ? previous.periodEnd : Math.floor(Date.UTC(2026, 11, 22) / 1000) - 1,
      cursor: previous.channelId === channel.id ? previous.cursor : 0,
      scanned: previous.channelId === channel.id ? previous.scanned : 0,
      saved: previous.channelId === channel.id ? previous.saved : 0,
      startedAt: previous.channelId === channel.id && previous.startedAt ? previous.startedAt : new Date().toISOString(),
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
    await store.setCollection({ status: "collecting", lastError: null });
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
            // Baileys 7.2.4 still sends the obsolete <message_updates> request
            // addressed to the channel JID. WhatsApp Web expects the newer
            // <iq to="s.whatsapp.net"><messages type="jid" jid="..."/></iq> form.
            // The upstream fix for this exact timeout is in Baileys PR #2620,
            // but it is not merged into the published package, so issue it here.
            console.info("[collector] Fetching newsletter batch with WA Web messages query", {
              channelId: state.channelId,
              count: BATCH_SIZE,
              after: state.cursor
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
                  ...(state.cursor > 0 ? { after: String(state.cursor) } : {})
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
        if (!page.nodeCount || !page.messages.length) {
          await store.setCollection({ status: "completed", lastCheckpointAt: new Date().toISOString(), completedAt: new Date().toISOString(), lastError: null });
          return;
        }
        const saved = await store.upsertMessages(page.messages);
        const scanned = state.scanned + page.nodeCount;
        console.info("[collector] Newsletter batch saved", {
          scannedThisBatch: page.nodeCount,
          newlySavedThisBatch: saved,
          scannedTotal: scanned,
          savedTotal: state.saved + saved
        });
        const savedTotal = state.saved + saved;
        const nextCursor = page.maxServerId;

        if (nextCursor === null || nextCursor <= state.cursor) {
          await store.setCollection({
            status: "interrupted",
            scanned, saved: savedTotal,
            lastCheckpointAt: new Date().toISOString(),
            lastError: "No advancing numeric server_id was returned. Collection paused to prevent an infinite pagination loop; stored posts were preserved."
          });
          return;
        }

        await store.setCollection({
          status: this.stopRequested ? "interrupted" : this.pauseRequested ? "paused" : "collecting",
          scanned,
          saved: savedTotal,
          cursor: nextCursor,
          lastCheckpointAt: new Date().toISOString(),
          lastError: this.stopRequested ? "Stopped by user. The last completed batch is safe to resume." : page.missingServerIds ? `${page.missingServerIds} message record(s) lacked numeric server_id values; raw records were retained.` : null,
          retries: 0
        });

        if (this.stopRequested || this.pauseRequested) return;
        if (page.nodeCount < BATCH_SIZE) {
          await store.setCollection({ status: "completed", completedAt: new Date().toISOString(), lastError: null });
          return;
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
