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
  reactionCoverage: { knownPosts: number; unknownPosts: number };
  averageReactions: number | null;
  medianReactions: number | null;
  topEmoji: string | null;
  lastCollectedAt: string | null;
  monthlyPosts: Array<{ month: string; posts: number; reactions: number | null }>;
  reactionDistribution: Array<{ code: string; count: number; percentage: number }>;
  topPosts: Array<{ id: string; timestamp: number | null; text: string | null; reactions: number }>;
  quietestPost: { id: string; timestamp: number | null; text: string | null; reactions: number } | null;
  longestPostingStreakDays: number | null;
  averageHoursBetweenPosts: number | null;
  longestGapBetweenPosts: { hours: number; from: number; to: number } | null;
  mostActiveWeekday: string | null;
  mostActiveHour: number | null;
  mostActiveMonth: string | null;
}

export interface HealthState {
  ok: boolean;
  persistence: "firestore" | "local" | "unconfigured";
  whatsappConnected: boolean;
}

export interface CustomStatRule {
  id: string;
  title: string;
  person: string | null;
  phrase: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  dateStart: string | null;
  dateEnd: string | null;
  description: string;
  excludedMessageIds: string[];
  createdAt: string;
  updatedAt: string;
}
export interface CustomStatEvidence {
  messageId: string;
  timestamp: number | null;
  text: string;
  occurrences: number;
  authorName: string | null;
  authorVerified: boolean;
}
export interface CustomStatResult {
  count: number | null;
  confirmedCount: number;
  possibleCount: number;
  matchedPosts: number;
  status: "ready" | "partial" | "awaiting-attribution";
  evidence: CustomStatEvidence[];
}
export interface CustomStatEntry { rule: CustomStatRule; result: CustomStatResult; }
