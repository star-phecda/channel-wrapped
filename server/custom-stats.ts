import type { CustomStatResult, CustomStatRule, StoredMessage } from "./types";

const REPORT_TIME_ZONE = process.env.REPORT_TIME_ZONE || "Africa/Lagos";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function countOccurrences(text: string, phrase: string, wholeWord: boolean, caseSensitive: boolean): number {
  if (!phrase) return 0;
  const escaped = escapeRegex(phrase);
  const source = wholeWord
    ? `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`
    : escaped;
  const flags = caseSensitive ? "gu" : "giu";
  try {
    return [...text.matchAll(new RegExp(source, flags))].length;
  } catch {
    return 0;
  }
}

function withinDateRange(timestamp: number | null, dateStart: string | null, dateEnd: string | null): boolean {
  if (!dateStart && !dateEnd) return true;
  if (timestamp === null) return false;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: REPORT_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date(timestamp * 1000));
  const get = (part: string) => parts.find(item => item.type === part)?.value || "";
  const day = `${get("year")}-${get("month")}-${get("day")}`;
  return (!dateStart || day >= dateStart) && (!dateEnd || day <= dateEnd);
}

function samePerson(author: string | null | undefined, person: string): boolean {
  return Boolean(author && author.trim().toLocaleLowerCase() === person.trim().toLocaleLowerCase());
}

export function calculateCustomStat(rule: CustomStatRule, messages: StoredMessage[]): CustomStatResult {
  const excluded = new Set(rule.excludedMessageIds || []);
  const phraseMatches = messages
    .filter(message => message.text && !excluded.has(message.id))
    .filter(message => withinDateRange(message.timestamp, rule.dateStart, rule.dateEnd))
    .map(message => ({
      message,
      occurrences: countOccurrences(message.text || "", rule.phrase, rule.wholeWord, rule.caseSensitive)
    }))
    .filter(item => item.occurrences > 0);

  if (!rule.person) {
    const count = phraseMatches.reduce((sum, item) => sum + item.occurrences, 0);
    return {
      count,
      confirmedCount: count,
      possibleCount: count,
      matchedPosts: phraseMatches.length,
      status: "ready",
      evidence: phraseMatches.slice(0, 100).map(({ message, occurrences }) => ({
        messageId: message.id,
        timestamp: message.timestamp,
        text: message.text || "",
        occurrences,
        authorName: message.authorName || null,
        authorVerified: message.authorVerified === true
      }))
    };
  }

  let confirmedCount = 0;
  let possibleCount = 0;
  let confirmedPosts = 0;
  let unresolvedPosts = 0;
  const evidence: CustomStatResult["evidence"] = [];

  for (const { message, occurrences } of phraseMatches) {
    const verified = message.authorVerified === true && Boolean(message.authorName);
    if (verified && samePerson(message.authorName, rule.person)) {
      confirmedCount += occurrences;
      confirmedPosts++;
      evidence.push({
        messageId: message.id, timestamp: message.timestamp, text: message.text || "",
        occurrences, authorName: message.authorName || null, authorVerified: true
      });
    } else if (!verified) {
      possibleCount += occurrences;
      unresolvedPosts++;
      evidence.push({
        messageId: message.id, timestamp: message.timestamp, text: message.text || "",
        occurrences, authorName: message.authorName || null, authorVerified: false
      });
    }
  }

  const countIsComplete = unresolvedPosts === 0;
  return {
    count: countIsComplete ? confirmedCount : null,
    confirmedCount,
    possibleCount,
    matchedPosts: confirmedPosts + unresolvedPosts,
    status: countIsComplete ? "ready" : confirmedCount > 0 ? "partial" : "awaiting-attribution",
    evidence: evidence.slice(0, 100)
  };
}
