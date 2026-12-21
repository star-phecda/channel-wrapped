import type { AnalyticsSummary, StoredMessage } from "./types";

const REPORT_TIME_ZONE = process.env.REPORT_TIME_ZONE || "Africa/Lagos";
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
function countReactions(message: StoredMessage): number | null {
  if (!message.reactionCounts) return null;
  return message.reactionCounts.reduce((sum, item) => sum + item.count, 0);
}
function localParts(timestamp: number): { day: string; weekday: string; hour: number; month: string } {
  const date = new Date(timestamp * 1000);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: REPORT_TIME_ZONE,
    year: "numeric", month: "2-digit", day: "2-digit", weekday: "long", hour: "2-digit", hourCycle: "h23"
  }).formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value || "";
  return {
    day: `${get("year")}-${get("month")}-${get("day")}`,
    weekday: get("weekday"),
    hour: Number(get("hour")),
    month: `${get("year")}-${get("month")}`
  };
}

export function calculateAnalytics(messages: StoredMessage[], periodStart: number, periodEnd: number): AnalyticsSummary {
  const posts = messages.filter(message => message.timestamp !== null && message.timestamp >= periodStart && message.timestamp <= periodEnd);
  const reactionValues = posts.map(countReactions).filter((value): value is number => value !== null);
  const knownPosts = reactionValues.length;
  const unknownPosts = posts.length - knownPosts;
  const completeReactionCoverage = posts.length > 0 && unknownPosts === 0;
  const totalReactions = completeReactionCoverage ? reactionValues.reduce((sum, value) => sum + value, 0) : null;
  const averageReactions = knownPosts ? reactionValues.reduce((sum, value) => sum + value, 0) / knownPosts : null;
  const reactionMap = new Map<string, number>();
  for (const post of posts) {
    for (const reaction of post.reactionCounts || []) {
      reactionMap.set(reaction.code, (reactionMap.get(reaction.code) || 0) + reaction.count);
    }
  }
  const distributionTotal = [...reactionMap.values()].reduce((sum, count) => sum + count, 0);
  const reactionDistribution = [...reactionMap.entries()]
    .map(([code, count]) => ({ code, count, percentage: distributionTotal ? count / distributionTotal * 100 : 0 }))
    .sort((a, b) => b.count - a.count);

  const monthCounts = new Map<string, { posts: number; reactions: number; known: number }>();
  const monthCursor = new Date(periodStart * 1000);
  monthCursor.setUTCDate(1);
  const end = new Date(periodEnd * 1000);
  while (monthCursor <= end) {
    const key = `${monthCursor.getUTCFullYear()}-${String(monthCursor.getUTCMonth() + 1).padStart(2, "0")}`;
    monthCounts.set(key, { posts: 0, reactions: 0, known: 0 });
    monthCursor.setUTCMonth(monthCursor.getUTCMonth() + 1);
  }
  const weekdayCounts = new Map<string, number>();
  const hourCounts = new Map<number, number>();
  const typeCounts = new Map<string, number>();
  const dayPosts = new Map<string, number>();
  const dayReactions = new Map<string, { total: number; known: number; posts: number }>();

  for (const post of posts) {
    if (post.timestamp === null) continue;
    const parts = localParts(post.timestamp);
    const month = monthCounts.get(parts.month) || { posts: 0, reactions: 0, known: 0 };
    month.posts++;
    const reactions = countReactions(post);
    if (reactions !== null) { month.reactions += reactions; month.known++; }
    monthCounts.set(parts.month, month);
    weekdayCounts.set(parts.weekday, (weekdayCounts.get(parts.weekday) || 0) + 1);
    hourCounts.set(parts.hour, (hourCounts.get(parts.hour) || 0) + 1);
    typeCounts.set(post.contentType || "unknown", (typeCounts.get(post.contentType || "unknown") || 0) + 1);
    dayPosts.set(parts.day, (dayPosts.get(parts.day) || 0) + 1);
    const day = dayReactions.get(parts.day) || { total: 0, known: 0, posts: 0 };
    day.posts++;
    if (reactions !== null) { day.total += reactions; day.known++; }
    dayReactions.set(parts.day, day);
  }

  const monthlyPosts = [...monthCounts.entries()].map(([key, value]) => ({
    month: `${MONTHS[Number(key.slice(5)) - 1]} '${key.slice(2, 4)}`,
    posts: value.posts,
    reactions: value.posts > 0 && value.known === value.posts ? value.reactions : null
  }));
  const nonEmptyMonths = [...monthCounts.entries()].filter(([, value]) => value.posts > 0);
  const mostActiveMonth = nonEmptyMonths.length
    ? `${MONTHS[Number(nonEmptyMonths.sort((a, b) => b[1].posts - a[1].posts)[0][0].slice(5)) - 1]} '${nonEmptyMonths[0][0].slice(2, 4)}` : null;
  const leastKey = nonEmptyMonths.length ? nonEmptyMonths.sort((a, b) => a[1].posts - b[1].posts)[0][0] : null;
  const leastActiveMonth = leastKey ? `${MONTHS[Number(leastKey.slice(5)) - 1]} '${leastKey.slice(2, 4)}` : null;

  const days = [...dayPosts.keys()].sort();
  let longestStreakDays: number | null = days.length ? 1 : null;
  let streak = days.length ? 1 : 0;
  for (let i = 1; i < days.length; i++) {
    const previous = new Date(`${days[i - 1]}T00:00:00Z`).getTime();
    const current = new Date(`${days[i]}T00:00:00Z`).getTime();
    if (current - previous === 86_400_000) streak++;
    else streak = 1;
    longestStreakDays = Math.max(longestStreakDays || 1, streak);
  }

  const ordered = posts.filter(post => post.timestamp !== null).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  const intervals = ordered.slice(1).map((post, index) => ((post.timestamp || 0) - (ordered[index].timestamp || 0)) / 3600);
  const longestGapBetweenPosts = ordered.length > 1
    ? ordered.slice(1).reduce<{ hours: number; from: number; to: number } | null>((best, post, index) => {
        const from = ordered[index].timestamp || 0;
        const to = post.timestamp || 0;
        const hours = (to - from) / 3600;
        return !best || hours > best.hours ? { hours: Number(hours.toFixed(2)), from, to } : best;
      }, null)
    : null;
  const weekdayWinner = [...weekdayCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const hourWinner = [...hourCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const highestEngagement = [...dayReactions.entries()]
    .filter(([, value]) => value.known === value.posts && value.posts > 0)
    .sort((a, b) => b[1].total - a[1].total)[0]?.[0] || null;

  const rankedPosts = posts
    .map(post => ({ post, reactions: countReactions(post) }))
    .filter((entry): entry is { post: StoredMessage; reactions: number } => entry.reactions !== null);
  const topPosts = rankedPosts
    .sort((a, b) => b.reactions - a.reactions)
    .slice(0, 5)
    .map(({ post, reactions }) => ({ id: post.id, timestamp: post.timestamp, text: post.text, reactions }));
  const quietestPost = [...rankedPosts].sort((a, b) => a.reactions - b.reactions)[0];

  const viewsKnown = posts.length > 0 && posts.every(post => post.viewCount !== null);
  const totalViews = viewsKnown ? posts.reduce((sum, post) => sum + (post.viewCount || 0), 0) : null;
  const now = new Date().toISOString();

  return {
    totalPosts: posts.length,
    totalReactions,
    reactionCoverage: { knownPosts, unknownPosts },
    averageReactions: averageReactions === null ? null : Number(averageReactions.toFixed(2)),
    medianReactions: median(reactionValues),
    highestReactionCount: reactionValues.length ? Math.max(...reactionValues) : null,
    lowestReactionCount: reactionValues.length ? Math.min(...reactionValues) : null,
    topEmoji: reactionDistribution[0]?.code || null,
    reactionDistribution,
    monthlyPosts,
    mostActiveMonth,
    leastActiveMonth,
    averagePostsPerWeek: posts.length ? Number((posts.length / ((periodEnd - periodStart) / 604800)).toFixed(2)) : null,
    longestGapBetweenPosts,
    averageHoursBetweenPosts: intervals.length ? Number((intervals.reduce((sum, value) => sum + value, 0) / intervals.length).toFixed(2)) : null,
    longestPostingStreakDays: longestStreakDays,
    mostActiveWeekday: weekdayWinner,
    mostActiveHour: hourWinner,
    highestEngagementDay: highestEngagement,
    contentTypes: [...typeCounts.entries()].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count),
    topPosts,
    quietestPost: quietestPost ? { id: quietestPost.post.id, timestamp: quietestPost.post.timestamp, text: quietestPost.post.text, reactions: quietestPost.reactions } : null,
    totalViews,
    uniqueViewers: null,
    lastCollectedAt: posts.reduce<string | null>((latest, post) => !latest || post.collectedAt > latest ? post.collectedAt : latest, null)
  };
}

