import test from "node:test";
import assert from "node:assert/strict";
import { proto } from "@whiskeysockets/baileys";
import { parseNewsletterPage } from "./newsletter-parser";
import { calculateAnalytics } from "./analytics";
import type { StoredMessage } from "./types";

const plain = (text: string) => Buffer.from(proto.Message.encode({ conversation: text }).finish());

test("parses newsletter message nodes and exposes both cursor bounds regardless of array order", () => {
  const input = {
    tag: "iq",
    attrs: {},
    content: [{
      tag: "messages",
      attrs: { type: "jid", jid: "channel-id", count: "100", before: "100" },
      content: [
        { tag: "message", attrs: { server_id: "82", message_id: "post-82", t: "1766275300" }, content: [{ tag: "plaintext", attrs: {}, content: plain("newer post") }] },
        { tag: "message", attrs: { server_id: "71", message_id: "post-71", t: "1766275200" }, content: [{ tag: "plaintext", attrs: {}, content: plain("older post") }] }
      ]
    }]
  };
  const result = parseNewsletterPage(input, "channel-id");
  assert.equal(result.nodeCount, 2);
  assert.equal(result.minServerId, 71);
  assert.equal(result.maxServerId, 82);
  assert.deepEqual(result.messages.map(message => message.text), ["newer post", "older post"]);
  assert.equal(result.missingServerIds, 0);
});

test("retains raw records and reports missing numeric server IDs instead of inventing a cursor", () => {
  const result = parseNewsletterPage({
    tag: "iq", attrs: {}, content: [{ tag: "messages", attrs: {}, content: [
      { tag: "message", attrs: { message_id: "opaque-id", t: "1766275200" }, content: [{ tag: "plaintext", attrs: {}, content: plain("kept") }] }
    ] }]
  }, "channel-id");
  assert.equal(result.nodeCount, 1);
  assert.equal(result.minServerId, null);
  assert.equal(result.maxServerId, null);
  assert.equal(result.missingServerIds, 1);
  assert.equal(result.messages[0].text, "kept");
  assert.ok(result.messages[0].rawNode);
});

test("deduplicates repeated newsletter message identifiers within one page", () => {
  const message = { tag: "message", attrs: { server_id: "9", message_id: "same-post", t: "1766275200" }, content: [{ tag: "plaintext", attrs: {}, content: plain("post") }] };
  const result = parseNewsletterPage({ tag: "iq", attrs: {}, content: [{ tag: "messages", attrs: {}, content: [message, message] }] }, "channel-id");
  assert.equal(result.nodeCount, 2);
  assert.equal(result.messages.length, 1);
});

test("does not report a complete reaction total when any post's reaction aggregate is missing", () => {
  const messages: StoredMessage[] = [
    { id: "a", channelId: "c", messageId: "a", serverId: "1", serverIdNumber: 1, timestamp: 1767225600, contentType: "conversation", text: "A", reactionCounts: [{ code: "❤", count: 3 }], viewCount: null, rawNode: {}, collectedAt: "2026-12-20T00:00:00.000Z" },
    { id: "b", channelId: "c", messageId: "b", serverId: "2", serverIdNumber: 2, timestamp: 1767312000, contentType: "imageMessage", text: null, reactionCounts: null, viewCount: null, rawNode: {}, collectedAt: "2026-12-20T00:00:00.000Z" }
  ];
  const result = calculateAnalytics(messages, 1766275200, 1797897599);
  assert.equal(result.totalPosts, 2);
  assert.equal(result.totalReactions, null);
  assert.deepEqual(result.reactionCoverage, { knownPosts: 1, unknownPosts: 1 });
  assert.equal(result.averageReactions, 3);
  assert.equal(result.topEmoji, "❤");
  assert.equal(result.totalViews, null);
  assert.equal(result.uniqueViewers, null);
});
