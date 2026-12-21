import type { AnalyticsSummary, ChannelInfo, CollectionStatus, CustomStatEntry, CustomStatRule, HealthState } from "./types";

const API = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/$/, "");

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await fetch(`${API}${path}`, {
      ...init,
      signal: controller.signal,
      credentials: "include",
      headers: { "Content-Type": "application/json", ...init?.headers }
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || `Request failed (${response.status})`);
    }
    return response.json() as Promise<T>;
  } catch (error) {
    if (controller.signal.aborted) throw new Error("The server took too long to respond. Please retry once the service is awake.");
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

export const api = {
  health: () => request<HealthState>("/health"),
  session: () => request<{ authenticated: boolean; authenticationRequired: boolean }>("/auth/session"),
  login: (password: string) => request<{ ok: boolean; authenticationRequired: boolean }>("/auth/login", { method: "POST", body: JSON.stringify({ password }) }),
  pairingCode: (phoneNumber: string) => request<{ code: string }>("/whatsapp/pairing-code", { method: "POST", body: JSON.stringify({ phoneNumber }) }),
  restoreBackup: (backup: unknown) => request<{ ok: boolean; imported: number; rulesImported?: number }>("/backup/restore", { method: "POST", body: JSON.stringify(backup) }),
  status: () => request<{ connected: boolean; connection: string; qrAvailable: boolean; lastError?: string | null }>("/whatsapp/status"),
  qr: () => request<{ qr: string | null }>("/whatsapp/qr"),
  connect: () => request<{ ok: boolean }>("/whatsapp/connect", { method: "POST" }),
  disconnect: () => request<{ ok: boolean }>("/whatsapp/disconnect", { method: "POST" }),
  resolveChannel: (inviteUrl: string) => request<{ channel: ChannelInfo }>("/channel/resolve", {
    method: "POST", body: JSON.stringify({ inviteUrl })
  }),
  analytics: () => request<{ summary: AnalyticsSummary; channel: ChannelInfo | null }>("/analytics/summary"),
  exportBackup: async (scope: "all" | "analytics" = "analytics") => {
    const response = await fetch(`${API}/backup/export?scope=${scope}`, { credentials: "include" });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || `Export failed (${response.status})`);
    }
    return response.blob();
  },
  customStats: () => request<{ entries: CustomStatEntry[] }>("/custom-stats"),
  saveCustomStat: (rule: Partial<CustomStatRule>) => request<{ entry: CustomStatEntry }>("/custom-stats", { method: "POST", body: JSON.stringify(rule) }),
  excludeCustomStatMessage: (ruleId: string, messageId: string) => request<{ ok: boolean }>(`/custom-stats/${encodeURIComponent(ruleId)}/exclude`, { method: "POST", body: JSON.stringify({ messageId }) }),
  deleteCustomStat: (ruleId: string) => request<{ ok: boolean }>(`/custom-stats/${encodeURIComponent(ruleId)}`, { method: "DELETE" }),
  collection: () => request<{ status: CollectionStatus; scanned: number; saved: number; checkpointAt: string | null }>("/collector/status"),
  startCollection: () => request<{ ok: boolean }>("/collector/start", { method: "POST" }),
  pauseCollection: () => request<{ ok: boolean }>("/collector/pause", { method: "POST" }),
  resumeCollection: () => request<{ ok: boolean }>("/collector/resume", { method: "POST" }),
  stopCollection: () => request<{ ok: boolean }>("/collector/stop", { method: "POST" })
};
