export type CollectionStatus = "not_started" | "connecting" | "collecting" | "paused" | "completed" | "interrupted" | "failed";
export type ConnectionStatus = "disconnected" | "connecting" | "qr" | "connected" | "reconnecting" | "logged_out" | "replaced" | "failed";

export interface ChannelInfo {
  id: string;
  name: string;
  description?: string;
  invite?: string;
  creationTime?: number;
  subscribers?: number;
  pictureUrl?: string;
  verification?: string;
}

export interface ReactionCount {
  code: string;
  count: number;
}

export interface StoredMessage {
  id: string;
  channelId: string;
  messageId: string;
  serverId: string | null;
  serverIdNumber: number | null;
  timestamp: number | null;
  contentType: string | null;
  text: string | null;
  authorName?: string | null;
  authorVerified?: boolean;
  reactionCounts: ReactionCount[] | null;
  viewCount: number | null;
  rawNode: unknown;
  collectedAt: string;
}

export interface CollectionState {
  status: CollectionStatus;
  channelId: string | null;
  periodStart: number;
  periodEnd: number;
  cursor: number;
  cursorDirection?: "before";
  scanned: number;
  saved: number;
  lastCheckpointAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  lastError: string | null;
  retries: number;
}

export interface ConnectionState {
  status: ConnectionStatus;
  connected: boolean;
  updatedAt: string;
  qr?: string | null;
  pairingCode?: string | null;
  lastError?: string | null;
}

export interface ReactionEventRecord {
  id: string;
  channelId: string;
  serverId: string;
  code: string | null;
  eventCount: number | null;
  removed: boolean;
  receivedAt: string;
}

export interface ViewEventRecord {
  id: string;
  channelId: string;
  serverId: string;
  count: number | null;
  receivedAt: string;
}

export interface AnalyticsSummary {
  totalPosts: number;
  totalReactions: number | null;
  reactionCoverage: { knownPosts: number; unknownPosts: number };
  averageReactions: number | null;
  medianReactions: number | null;
  highestReactionCount: number | null;
  lowestReactionCount: number | null;
  topEmoji: string | null;
  reactionDistribution: Array<{ code: string; count: number; percentage: number }>;
  monthlyPosts: Array<{ month: string; posts: number; reactions: number | null }>;
  mostActiveMonth: string | null;
  leastActiveMonth: string | null;
  averagePostsPerWeek: number | null;
  longestGapBetweenPosts: { hours: number; from: number; to: number } | null;
  averageHoursBetweenPosts: number | null;
  longestPostingStreakDays: number | null;
  mostActiveWeekday: string | null;
  mostActiveHour: number | null;
  highestEngagementDay: string | null;
  contentTypes: Array<{ type: string; count: number }>;
  topPosts: Array<{ id: string; timestamp: number | null; text: string | null; reactions: number }>;
  quietestPost: { id: string; timestamp: number | null; text: string | null; reactions: number } | null;
  totalViews: number | null;
  uniqueViewers: null;
  lastCollectedAt: string | null;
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
