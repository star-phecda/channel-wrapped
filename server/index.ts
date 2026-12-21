import "dotenv/config";
import express from "express";
import cors from "cors";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { calculateAnalytics } from "./analytics";
import { calculateCustomStat } from "./custom-stats";
import { collector } from "./collector";
import { whatsapp } from "./whatsapp";
import { firestore, persistenceMode, store } from "./storage";
import type { CustomStatRule, StoredMessage } from "./types";

const port = Number(process.env.PORT || 8787);
const appPassword = process.env.APP_PASSWORD || "";
const sessionSecret = process.env.SESSION_SECRET || "";

if (process.env.NODE_ENV === "production" && (!appPassword || sessionSecret.length < 32)) {
  throw new Error("Production requires APP_PASSWORD and a SESSION_SECRET of at least 32 characters.");
}
if (process.env.NODE_ENV === "production" && !firestore) {
  throw new Error("Production requires Firebase Admin Firestore credentials.");
}

const app = express();
const allowedOrigin = process.env.WEB_ORIGIN || "http://localhost:5173";
app.disable("x-powered-by");
app.use((_, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});
app.use(cors({ origin: allowedOrigin, credentials: true }));
app.use("/api", (req, res, next) => {
  if (req.path.startsWith("/whatsapp/") || req.path.startsWith("/auth/")) {
    const startedAt = Date.now();
    const hasSessionCookie = Boolean(req.headers.cookie?.includes("cw_session="));
    console.info(`[http] ${req.method} ${req.path} origin=${req.headers.origin || "none"} sessionCookie=${hasSessionCookie ? "present" : "absent"}`);
    res.on("finish", () => console.info(`[http] ${req.method} ${req.path} -> ${res.statusCode} (${Date.now() - startedAt}ms)`));
  }
  next();
});
app.use("/api", (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && origin !== allowedOrigin) return res.status(403).json({ error: "Request origin is not allowed." });
  return next();
});
app.use(express.json({ limit: "20mb" }));

function createSessionToken() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + 8 * 60 * 60 * 1000 })).toString("base64url");
  const signature = createHmac("sha256", sessionSecret || "development-only-session-key").update(payload).digest("base64url");
  return `${payload}.${signature}`;
}
function validSession(req: express.Request): boolean {
  const token = req.headers.cookie?.split(";").map(item => item.trim()).find(item => item.startsWith("cw_session="))?.slice("cw_session=".length);
  if (!token) return false;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return false;
  const expected = createHmac("sha256", sessionSecret || "development-only-session-key").update(payload).digest();
  let received: Buffer;
  try { received = Buffer.from(signature, "base64url"); } catch { return false; }
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return false;
  try { return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")).exp > Date.now(); } catch { return false; }
}
function authGuard(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (!appPassword || validSession(req)) return next();
  console.warn(`[auth] Rejected ${req.method} ${req.path}: no valid workspace session.`);
  return res.status(401).json({ error: "Your workspace session expired. Sign in again, then retry the connection." });
}
function safePasswordEquals(provided: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(appPassword);
  return left.length === right.length && timingSafeEqual(left, right);
}

app.get("/api/health", async (_req, res) => {
  res.json({ ok: true, persistence: persistenceMode, whatsappConnected: (await whatsapp.status()).connected });
});
app.post("/api/auth/login", (req, res) => {
  if (!appPassword) return res.json({ ok: true, authenticationRequired: false });
  if (typeof req.body?.password !== "string" || !safePasswordEquals(req.body.password)) {
    return res.status(401).json({ error: "Incorrect access password." });
  }
  const production = process.env.NODE_ENV === "production";
  const cookiePolicy = production ? "SameSite=None; Secure" : "SameSite=Strict";
  res.setHeader("Set-Cookie", `cw_session=${createSessionToken()}; HttpOnly; ${cookiePolicy}; Path=/; Max-Age=28800`);
  return res.json({ ok: true, authenticationRequired: true });
});
app.get("/api/auth/session", (req, res) => {
  res.json({ authenticated: !appPassword || validSession(req), authenticationRequired: Boolean(appPassword) });
});
app.post("/api/auth/logout", (_req, res) => {
  res.setHeader("Set-Cookie", `cw_session=; HttpOnly; ${process.env.NODE_ENV === "production" ? "SameSite=None; Secure" : "SameSite=Strict"}; Path=/; Max-Age=0`);
  res.json({ ok: true });
});

app.use("/api", authGuard);

app.get("/api/whatsapp/status", async (_req, res) => {
  const state = await whatsapp.status();
  res.json({ connected: state.connected, connection: state.status, qrAvailable: Boolean(state.qr), lastError: state.lastError || null });
});
app.post("/api/whatsapp/connect", (_req, res) => {
  console.info("[whatsapp] Connection request received from the studio.");
  // A slow auth-store read must not leave the browser waiting on this request.
  res.status(202).json({ ok: true, started: true });
  void whatsapp.connect().then(() => {
    console.info("[whatsapp] Socket initialization finished; waiting for WhatsApp to emit QR or open.");
  }).catch(async error => {
    const message = error instanceof Error ? error.message : "WhatsApp connection could not start.";
    console.error("[whatsapp] Connection start failed:", message);
    try {
      await store.setConnection({ status: "failed", connected: false, qr: null, pairingCode: null, lastError: message });
    } catch (persistError) {
      console.error("[whatsapp] Could not persist connection failure:", persistError instanceof Error ? persistError.message : persistError);
    }
  });
});
app.get("/api/whatsapp/qr", async (_req, res, next) => {
  try {
    const qr = await whatsapp.getQrData();
    if (!qr) return res.json({ qr: null });
    const QRCode = await import("qrcode");
    res.json({ qr: await QRCode.toDataURL(qr, { width: 320, margin: 1 }) });
  } catch (error) { next(error); }
});
app.post("/api/whatsapp/pairing-code", async (req, res, next) => {
  try {
    const code = await whatsapp.requestPairingCode(String(req.body?.phoneNumber || ""));
    res.json({ code });
  } catch (error) { next(error); }
});
app.post("/api/whatsapp/disconnect", async (_req, res, next) => {
  try { await whatsapp.disconnect(); res.json({ ok: true }); } catch (error) { next(error); }
});

app.post("/api/channel/resolve", async (req, res, next) => {
  try {
    const inviteUrl = String(req.body?.inviteUrl || "");
    if (!inviteUrl) return res.status(400).json({ error: "A channel invite URL or code is required." });
    const channel = await whatsapp.resolveChannel(inviteUrl);
    res.json({ channel });
  } catch (error) { next(error); }
});

app.get("/api/analytics/summary", async (_req, res, next) => {
  try {
    const [channel, collection] = await Promise.all([store.getChannel(), store.getCollection()]);
    const messages = channel ? await store.getMessages(channel.id) : [];
    const summary = calculateAnalytics(messages, collection.periodStart, collection.periodEnd);
    res.json({ summary, channel });
  } catch (error) { next(error); }
});
app.get("/api/analytics", async (_req, res, next) => {
  try {
    const [channel, collection] = await Promise.all([store.getChannel(), store.getCollection()]);
    const messages = channel ? await store.getMessages(channel.id) : [];
    res.json({ channel, period: { start: collection.periodStart, end: collection.periodEnd }, analytics: calculateAnalytics(messages, collection.periodStart, collection.periodEnd) });
  } catch (error) { next(error); }
});
app.get("/api/posts/top", async (_req, res, next) => {
  try {
    const channel = await store.getChannel();
    const collection = await store.getCollection();
    const messages = channel ? await store.getMessages(channel.id) : [];
    res.json({ posts: calculateAnalytics(messages, collection.periodStart, collection.periodEnd).topPosts });
  } catch (error) { next(error); }
});

app.get("/api/custom-stats", async (_req, res, next) => {
  try {
    const [channel, collection, rules] = await Promise.all([store.getChannel(), store.getCollection(), store.getCustomStats()]);
    const messages = channel ? await store.getMessages(channel.id) : [];
    const entries = rules.map(rule => ({ rule, result: calculateCustomStat(rule, messages.filter(message => message.timestamp === null || (message.timestamp >= collection.periodStart && message.timestamp <= collection.periodEnd))) }));
    res.json({ entries });
  } catch (error) { next(error); }
});
app.post("/api/custom-stats", async (req, res, next) => {
  try {
    const title = typeof req.body?.title === "string" ? req.body.title.trim().slice(0, 80) : "";
    const phrase = typeof req.body?.phrase === "string" ? req.body.phrase.trim().slice(0, 160) : "";
    const person = typeof req.body?.person === "string" && req.body.person.trim() ? req.body.person.trim().slice(0, 80) : null;
    const dateStart = typeof req.body?.dateStart === "string" && req.body.dateStart ? req.body.dateStart : null;
    const dateEnd = typeof req.body?.dateEnd === "string" && req.body.dateEnd ? req.body.dateEnd : null;
    const validDate = (value: string | null) => !value || (/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value + "T00:00:00.000Z").toISOString().slice(0, 10) === value);
    if (!title || !phrase) return res.status(400).json({ error: "A title and matching phrase are required." });
    if (!validDate(dateStart) || !validDate(dateEnd) || (dateStart && dateEnd && dateStart > dateEnd)) return res.status(400).json({ error: "Enter a valid date range." });
    const existing = await store.getCustomStats();
    const id = typeof req.body?.id === "string" && existing.some(rule => rule.id === req.body.id) ? req.body.id : randomUUID();
    const previous = existing.find(rule => rule.id === id);
    const now = new Date().toISOString();
    const rule: CustomStatRule = {
      id, title, person, phrase,
      caseSensitive: req.body?.caseSensitive === true,
      wholeWord: req.body?.wholeWord !== false,
      dateStart, dateEnd,
      description: typeof req.body?.description === "string" ? req.body.description.trim().slice(0, 240) : "",
      excludedMessageIds: previous?.excludedMessageIds || [],
      createdAt: previous?.createdAt || now,
      updatedAt: now
    };
    await store.saveCustomStat(rule);
    const channel = await store.getChannel();
    const messages = channel ? await store.getMessages(channel.id) : [];
    res.json({ entry: { rule, result: calculateCustomStat(rule, messages) } });
  } catch (error) { next(error); }
});
app.post("/api/custom-stats/:id/exclude", async (req, res, next) => {
  try {
    const messageId = typeof req.body?.messageId === "string" ? req.body.messageId : "";
    if (!messageId) return res.status(400).json({ error: "A message ID is required." });
    const rules = await store.getCustomStats();
    const rule = rules.find(item => item.id === req.params.id);
    if (!rule) return res.status(404).json({ error: "Statistic rule not found." });
    const updated = { ...rule, excludedMessageIds: [...new Set([...rule.excludedMessageIds, messageId])], updatedAt: new Date().toISOString() };
    await store.saveCustomStat(updated);
    res.json({ ok: true });
  } catch (error) { next(error); }
});
app.delete("/api/custom-stats/:id", async (req, res, next) => {
  try {
    const rules = await store.getCustomStats();
    if (!rules.some(rule => rule.id === req.params.id)) return res.status(404).json({ error: "Statistic rule not found." });
    await store.deleteCustomStat(req.params.id);
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.get("/api/collector/status", async (_req, res) => {
  const state = await collector.status();
  res.json({ status: state.status, scanned: state.scanned, saved: state.saved, checkpointAt: state.lastCheckpointAt, cursor: state.cursor, lastError: state.lastError, retries: state.retries });
});
app.post("/api/collector/start", async (_req, res, next) => {
  try { await collector.start(); res.json({ ok: true }); } catch (error) { next(error); }
});
app.post("/api/collector/pause", async (_req, res) => { await collector.pause(); res.json({ ok: true }); });
app.post("/api/collector/resume", async (_req, res, next) => {
  try { await collector.resume(); res.json({ ok: true }); } catch (error) { next(error); }
});
app.post("/api/collector/stop", async (_req, res) => { await collector.stop(); res.json({ ok: true }); });

app.get("/api/backup/export", async (req, res, next) => {
  try {
    const backup = await store.getBackupData();
    const scope = req.query.scope === "analytics" ? "analytics" : "all";
    const data = scope === "all" ? backup : {
      format: "channel-wrapped-analytics",
      version: 1,
      exportedAt: new Date().toISOString(),
      channel: backup.channel,
      collection: backup.collection,
      analytics: calculateAnalytics((backup.messages || []) as StoredMessage[], backup.collection.periodStart, backup.collection.periodEnd)
    };
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", `attachment; filename="channel-wrapped-${scope}-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(data);
  } catch (error) { next(error); }
});
app.post("/api/backup/restore", async (req, res, next) => {
  try {
    const backup = req.body;
    if (!backup || backup.format !== "channel-wrapped-backup" || backup.version !== 1 || !Array.isArray(backup.messages)) {
      return res.status(400).json({ error: "Backup format is invalid or unsupported." });
    }
    const messages = backup.messages as StoredMessage[];
    if (messages.some(message => !message.id || !message.channelId || !message.messageId)) {
      return res.status(400).json({ error: "Backup contains a message without a stable identifier." });
    }
    await store.importBackup({ channel: backup.channel || null, messages, collection: backup.collection, reactionEvents: backup.reactionEvents, viewEvents: backup.viewEvents, customStats: backup.customStats });
    res.json({
      ok: true,
      imported: messages.length,
      rulesImported: Array.isArray(backup.customStats) ? backup.customStats.length : 0,
      duplicatesSkippedByStableId: true
    });
  } catch (error) { next(error); }
});

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const message = error instanceof Error ? error.message : "Unexpected server error";
  console.error("[api]", message);
  res.status(500).json({ error: message });
});

const server = app.listen(port, "0.0.0.0", () => {
  console.log(`Channel Wrapped API listening on :${port} (persistence: ${persistenceMode})`);

  // Startup recovery tasks are independent. A Firestore quota error while
  // checkpointing collection must not prevent WhatsApp auth restoration.
  void collector.recoverAfterRestart().catch(error => {
    console.error("[startup] Collector recovery deferred:", error instanceof Error ? error.message : error);
  });
  void whatsapp.restoreSavedSession().catch(error => {
    console.error("[startup] WhatsApp session restore deferred:", error instanceof Error ? error.message : error);
  });
});

const shutdown = () => {
  server.close(() => process.exit(0));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

