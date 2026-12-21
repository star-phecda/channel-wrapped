import makeWASocket, { Browsers, DisconnectReason, type NewsletterMetadata, type WASocket } from "@whiskeysockets/baileys";
import pino from "pino";
import { loadAuthState } from "./auth-state";
import { store } from "./storage";
import type { ChannelInfo } from "./types";

function inviteCode(value: string): string {
  const trimmed = value.trim();
  const match = trimmed.match(/(?:whatsapp\.com\/channel\/|\/channel\/)([A-Za-z0-9_-]+)/i);
  if (match?.[1]) return match[1];
  if (/^[A-Za-z0-9_-]{8,}$/.test(trimmed)) return trimmed;
  throw new Error("Enter a valid WhatsApp Channel invite URL or invite code.");
}

export class WhatsAppManager {
  private socket: WASocket | null = null;
  private socketReady = false;
  private auth: Awaited<ReturnType<typeof loadAuthState>> | null = null;
  private connecting: Promise<void> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private manualClose = false;
  private authReset: Promise<void> | null = null;
  private authResetError: string | null = null;
  private onReady: (() => Promise<void>) | null = null;

  setReadyHandler(handler: () => Promise<void>) { this.onReady = handler; }

  isSocketReady(): boolean {
    return Boolean(this.socket && this.socketReady && !this.socket.ws.isClosed);
  }

  async status() {
    const state = await store.getConnection();
    const connected = this.isSocketReady();
    return {
      ...state,
      status: connected ? "connected" : state.status === "connected" ? "reconnecting" : state.status,
      connected,
      lastError: connected ? null : state.status === "connected"
        ? state.lastError || "The saved session exists, but the live server connection is not open yet."
        : state.lastError
    };
  }

  private async ensureAuth() {
    if (!this.auth) this.auth = await loadAuthState();
    return this.auth;
  }

  async restoreSavedSession() {
    const auth = await this.ensureAuth();
    if (auth.state.creds.me?.id) {
      await this.connect();
      return;
    }

    // Firestore survives Render restarts, but the in-memory socket does not.
    // Never leave an expired QR or an orphaned "connecting" state blocking retry.
    const previous = await store.getConnection();
    if (["connecting", "qr", "reconnecting", "connected"].includes(previous.status)) {
      console.warn("[whatsapp] Clearing an orphaned connection state after server restart.");
      await store.setConnection({
        status: "disconnected",
        connected: false,
        qr: null,
        pairingCode: null,
        lastError: "The previous linking attempt was interrupted by a server restart. Start a fresh connection."
      });
    }
  }

  async connect() {
    if (this.authReset) await this.authReset;
    if (this.authResetError) throw new Error(this.authResetError);
    if (this.connecting) return this.connecting;
    if (this.socket && !this.socket.ws.isClosed) return;
    this.socket = null;
    this.socketReady = false;
    this.manualClose = false;
    this.connecting = this.openSocket().finally(() => { this.connecting = null; });
    return this.connecting;
  }

  private async openSocket() {
    const auth = await this.ensureAuth();
    this.socketReady = false;
    console.info("[whatsapp] Opening Baileys socket with saved server-side auth state.");
    const socket = makeWASocket({
      auth: auth.state,
      logger: pino({ level: process.env.BAILEYS_LOG_LEVEL || "silent" }),
      browser: Browsers.ubuntu("Chrome"),
      printQRInTerminal: false,
      syncFullHistory: false,
      markOnlineOnConnect: false
    });
    this.socket = socket;
    console.info("[whatsapp] Baileys socket created; waiting for WhatsApp connection updates.");
    // Persist status without blocking socket creation or the HTTP request.
    void store.setConnection({ status: "connecting", connected: false, qr: null, pairingCode: null, lastError: null })
      .catch(error => console.error("[whatsapp] Could not persist connecting state:", error instanceof Error ? error.message : error));
    socket.ev.on("creds.update", () => { void auth.saveCreds(); });
    socket.ev.on("connection.update", update => {
      if (update.qr) {
        console.info("[whatsapp] WhatsApp emitted a linking QR code.");
        void store.setConnection({ status: "qr", connected: false, qr: update.qr, lastError: null });
      }
      if (update.connection === "open") {
        console.info("[whatsapp] WhatsApp connection opened successfully.");
        this.socketReady = true;
        this.reconnectAttempts = 0;
        void store.setConnection({ status: "connected", connected: true, qr: null, pairingCode: null, lastError: null })
          .then(async () => { if (this.onReady) await this.onReady(); })
          .catch(error => console.error("[whatsapp] Could not persist connected state or resume collection:", error instanceof Error ? error.message : error));
      }
      if (update.connection === "close") {
        this.socketReady = false;
        this.socket = null;
        const statusCode = (update.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
        console.warn("[whatsapp] WhatsApp connection closed.", statusCode || "no status code");
        if (this.manualClose) {
          void store.setConnection({ status: "disconnected", connected: false, qr: null, pairingCode: null });
          return;
        }
        if (statusCode === DisconnectReason.loggedOut || statusCode === DisconnectReason.forbidden) {
          console.warn("[whatsapp] WhatsApp rejected the saved auth state. Clearing it before another pairing attempt.");
          void this.invalidateRejectedAuth(auth);
          return;
        }
        if (statusCode === DisconnectReason.connectionReplaced) {
          void store.setConnection({ status: "replaced", connected: false, qr: null, lastError: "This session was replaced by another linked device." });
          return;
        }
        void store.setConnection({ status: "reconnecting", connected: false, qr: null, lastError: statusCode ? `Connection closed (${statusCode})` : "Connection interrupted" });
        this.scheduleReconnect();
      }
    });
    socket.ev.on("newsletter.reaction", event => {
      const record = {
        id: `${event.id}:${event.server_id}:${event.reaction.code || "removed"}:${Date.now()}`,
        channelId: event.id,
        serverId: event.server_id,
        code: event.reaction.code || null,
        eventCount: event.reaction.count ?? null,
        removed: Boolean(event.reaction.removed),
        receivedAt: new Date().toISOString()
      };
      void store.saveReactionEvent(record);
    });
    socket.ev.on("newsletter.view", event => {
      void store.saveViewEvent({
        id: `${event.id}:${event.server_id}:${Date.now()}`,
        channelId: event.id,
        serverId: event.server_id,
        count: Number.isFinite(event.count) ? event.count : null,
        receivedAt: new Date().toISOString()
      });
    });
  }

  private scheduleReconnect() {
    if (this.reconnectTimer || this.manualClose) return;
    this.reconnectAttempts++;
    const max = Number(process.env.MAX_RECONNECT_ATTEMPTS || 12);
    if (this.reconnectAttempts > max) {
      void store.setConnection({ status: "failed", connected: false, lastError: "Reconnect limit reached. Check diagnostics and retry manually." });
      return;
    }
    const delay = Math.min(30_000, 1000 * 2 ** Math.min(this.reconnectAttempts - 1, 5));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect().catch(error => {
        void store.setConnection({ status: "failed", connected: false, lastError: error instanceof Error ? error.message : "Reconnect failed" });
        this.scheduleReconnect();
      });
    }, delay);
  }

  private async invalidateRejectedAuth(auth: Awaited<ReturnType<typeof loadAuthState>>) {
    if (this.authReset) return this.authReset;
    this.socketReady = false;
    if (this.auth === auth) this.auth = null;
    const reset = (async () => {
      try {
        await auth.clear();
        this.authResetError = null;
        await store.setConnection({
          status: "logged_out",
          connected: false,
          qr: null,
          pairingCode: null,
          lastError: "WhatsApp rejected the previous session. Saved credentials were cleared. Pair this device again."
        });
        console.info("[whatsapp] Rejected WhatsApp credentials cleared from server-side storage.");
      } catch (error) {
        this.authResetError = error instanceof Error ? error.message : "Could not clear the rejected WhatsApp session.";
        console.error("[whatsapp] Could not clear rejected WhatsApp auth state:", this.authResetError);
        await store.setConnection({
          status: "failed",
          connected: false,
          qr: null,
          pairingCode: null,
          lastError: "WhatsApp rejected the saved session, but the server could not clear it. Check server storage before pairing again."
        });
      }
    })();
    this.authReset = reset;
    try {
      await reset;
    } finally {
      if (this.authReset === reset) this.authReset = null;
    }
  }

  async requestPairingCode(phoneNumber: string): Promise<string> {
    const normalized = phoneNumber.replace(/[^0-9]/g, "");
    if (normalized.length < 8 || normalized.length > 15) throw new Error("Enter a phone number with country code, digits only.");
    if (this.authReset) await this.authReset;
    if (this.authResetError) throw new Error("The rejected WhatsApp session could not be cleared. Check server storage before requesting another code.");
    await this.connect();
    if (!this.socket) throw new Error("WhatsApp socket is not ready yet. Wait for the connection request to initialize.");
    const code = await this.socket.requestPairingCode(normalized);
    await store.setConnection({ status: "qr", pairingCode: code, qr: null });
    return code;
  }

  async getQrData(): Promise<string | null> {
    const state = await store.getConnection();
    return state.qr || null;
  }

  getSocket(): WASocket {
    if (!this.isSocketReady()) throw new Error("WhatsApp is not connected on the server. The live Baileys socket is not open.");
    return this.socket!;
  }

  async resolveChannel(input: string): Promise<ChannelInfo> {
    const code = inviteCode(input);
    const metadata: NewsletterMetadata | null = await this.getSocket().newsletterMetadata("invite", code);
    if (!metadata?.id) throw new Error("WhatsApp did not return channel metadata for that invite.");
    const channel: ChannelInfo = {
      id: metadata.id,
      name: metadata.name,
      description: metadata.description,
      invite: metadata.invite,
      creationTime: metadata.creation_time,
      subscribers: metadata.subscribers ?? (metadata.thread_metadata?.subscribers_count ? Number(metadata.thread_metadata.subscribers_count) : undefined),
      pictureUrl: metadata.picture?.url,
      verification: metadata.verification
    };
    await store.saveChannel(channel);
    try { await this.getSocket().subscribeNewsletterUpdates(channel.id); } catch { /* Live updates are optional; historical collection remains separate. */ }
    return channel;
  }

  async disconnect() {
    this.manualClose = true;
    this.socketReady = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    if (this.socket) {
      const active = this.socket;
      this.socket = null;
      try { await active.logout(); } catch { try { active.end(undefined); } catch { /* already closed */ } }
    }
    if (this.auth) await this.auth.clear();
    this.auth = null;
    await store.setConnection({ status: "disconnected", connected: false, qr: null, pairingCode: null, lastError: null });
  }
}

export const whatsapp = new WhatsAppManager();
