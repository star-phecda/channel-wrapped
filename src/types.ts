export type ThemeMode = "system" | "light" | "dark";
export type MainTab = "home" | "analytics" | "wrapped" | "settings";
export type CollectionStatus = "not_started" | "connecting" | "collecting" | "paused" | "completed" | "interrupted" | "failed";

export interface ChannelInfo {
  id: string;
  name: string;
  description?: string;
  invite?: string;
  creationTime?: number;
  subscribers?: number;
  pictureUrl?: string;
}

export interface AnalyticsSummary {
  totalPosts: number | null;
  totalReactions: number | null;
  averageReactions: number | null;
  medianReactions: number | null;
  topEmoji: string | null;
  lastCollectedAt: string | null;
  monthlyPosts: Array<{ month: string; posts: number; reactions: number | null }>;
}

export interface HealthState {
  ok: boolean;
  persistence: "firestore" | "local" | "unconfigured";
  whatsappConnected: boolean;
}
