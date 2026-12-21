import test from "node:test";
import assert from "node:assert/strict";
import { calculateCustomStat } from "./custom-stats";
import type { CustomStatRule, StoredMessage } from "./types";

const baseRule: CustomStatRule = {
  id: "test", title: "Roy's word", person: null, phrase: "gay",
  caseSensitive: false, wholeWord: true, dateStart: null, dateEnd: null,
  description: "", excludedMessageIds: [], createdAt: "", updatedAt: ""
};
const messages: StoredMessage[] = [
  { id: "a", channelId: "c", messageId: "a", serverId: "1", serverIdNumber: 1, timestamp: 1767225600, contentType: "conversation", text: "Gay, gayyy, not-gay and GAY.", reactionCounts: null, viewCount: null, rawNode: {}, collectedAt: "" },
  { id: "b", channelId: "c", messageId: "b", serverId: "2", serverIdNumber: 2, timestamp: 1767312000, contentType: "conversation", text: "today is sunny", reactionCounts: null, viewCount: null, rawNode: {}, collectedAt: "" }
];

test("counts whole-word phrase occurrences case-insensitively without matching substrings", () => {
  const result = calculateCustomStat(baseRule, messages);
  assert.equal(result.count, 3);
  assert.equal(result.status, "ready");
  assert.equal(result.matchedPosts, 1);
});

test("applies inclusive report-time-zone date filters", () => {
  const includesFirstDay = calculateCustomStat({ ...baseRule, dateStart: "2026-01-01", dateEnd: "2026-01-01" }, messages);
  const excludesFirstDay = calculateCustomStat({ ...baseRule, dateStart: "2026-01-02" }, messages);
  assert.equal(includesFirstDay.count, 3);
  assert.equal(excludesFirstDay.count, 0);
});

test("excludes selected false-positive messages", () => {
  const result = calculateCustomStat({ ...baseRule, excludedMessageIds: ["a"] }, messages);
  assert.equal(result.count, 0);
  assert.equal(result.matchedPosts, 0);
});

test("supports case-sensitive and literal regular-expression characters", () => {
  const caseSensitive = calculateCustomStat({ ...baseRule, caseSensitive: true }, messages);
  assert.equal(caseSensitive.count, 1);
  const literal = calculateCustomStat({ ...baseRule, phrase: "a+b" }, [
    { ...messages[0], text: "a+b is literal; aab is not." }
  ]);
  assert.equal(literal.count, 1);
});

test("does not attribute a person's phrase when author identity is unavailable", () => {
  const rule = { ...baseRule, person: "Roy" };
  const result = calculateCustomStat(rule, messages);
  assert.equal(result.count, null);
  assert.equal(result.status, "awaiting-attribution");
  assert.equal(result.possibleCount, 3);
  assert.ok(result.evidence.every(item => !item.authorVerified));
});

test("counts only verified author matches and marks unresolved matches as partial", () => {
  const rule = { ...baseRule, person: "Roy" };
  const attributed = [
    { ...messages[0], id: "a", authorName: "Roy", authorVerified: true },
    { ...messages[0], id: "b", authorName: null, authorVerified: false }
  ];
  const result = calculateCustomStat(rule, attributed);
  assert.equal(result.count, null);
  assert.equal(result.confirmedCount, 3);
  assert.equal(result.possibleCount, 3);
  assert.equal(result.status, "partial");
});
