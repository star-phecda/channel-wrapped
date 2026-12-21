import { createHash } from "node:crypto";
import { proto } from "@whiskeysockets/baileys";
import type { StoredMessage, ReactionCount } from "./types";

interface RawNode {
  tag?: string;
  attrs?: Record<string, string>;
  content?: Buffer | Uint8Array | string | RawNode[];
}
export interface ParsedNewsletterPage {
  messages: StoredMessage[];
  nodeCount: number;
  minServerId: number | null;
  maxServerId: number | null;
  missingServerIds: number;
}

function children(node: RawNode): RawNode[] {
  return Array.isArray(node.content) ? node.content : [];
}
function walk(node: RawNode, output: RawNode[] = []): RawNode[] {
  output.push(node);
  for (const child of children(node)) walk(child, output);
  return output;
}
function descendants(node: RawNode, tag: string): RawNode[] {
  return walk(node).filter(item => item.tag === tag);
}
function directChild(node: RawNode, tag: string): RawNode | undefined {
  return children(node).find(item => item.tag === tag);
}
function textContent(node?: RawNode): string | null {
  if (!node?.content || Array.isArray(node.content)) return null;
  if (typeof node.content === "string") return node.content;
  return Buffer.from(node.content).toString("utf8");
}
function timestampSeconds(value?: string): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}
function safeNode(node: RawNode): unknown {
  const content = Array.isArray(node.content)
    ? node.content.map(child => safeNode(child))
    : Buffer.isBuffer(node.content) || node.content instanceof Uint8Array
      ? { encoding: "base64", data: Buffer.from(node.content).toString("base64") }
      : node.content ?? null;
  return { tag: node.tag ?? null, attrs: node.attrs ?? {}, content };
}
function decodePlaintext(node: RawNode): Record<string, unknown> | null {
  const plaintext = directChild(node, "plaintext");
  if (!plaintext?.content || Array.isArray(plaintext.content)) return null;
  try {
    const buffer = typeof plaintext.content === "string"
      ? Buffer.from(plaintext.content, "binary")
      : Buffer.from(plaintext.content);
    return proto.Message.decode(buffer).toJSON() as Record<string, unknown>;
  } catch {
    return null;
  }
}
function messageText(protoMessage: Record<string, unknown> | null): string | null {
  if (!protoMessage) return null;
  const conversation = protoMessage.conversation;
  if (typeof conversation === "string") return conversation;
  const extended = protoMessage.extendedTextMessage as Record<string, unknown> | undefined;
  if (typeof extended?.text === "string") return extended.text;
  const image = protoMessage.imageMessage as Record<string, unknown> | undefined;
  if (typeof image?.caption === "string") return image.caption;
  const video = protoMessage.videoMessage as Record<string, unknown> | undefined;
  if (typeof video?.caption === "string") return video.caption;
  const document = protoMessage.documentMessage as Record<string, unknown> | undefined;
  if (typeof document?.caption === "string") return document.caption;
  return null;
}
function contentType(protoMessage: Record<string, unknown> | null): string | null {
  if (!protoMessage) return null;
  const ignored = new Set(["messageContextInfo", "messageSecret"]);
  return Object.keys(protoMessage).find(key => !ignored.has(key)) || null;
}
function parseAggregateReactions(node: RawNode): ReactionCount[] | null {
  const results: ReactionCount[] = [];
  for (const container of descendants(node, "reactions")) {
    for (const reaction of children(container).filter(item => item.tag === "reaction")) {
      const code = reaction.attrs?.code || textContent(directChild(reaction, "code"));
      const countText = reaction.attrs?.count || textContent(directChild(reaction, "count"));
      const count = countText && /^\d+$/.test(countText) ? Number(countText) : null;
      if (code && count !== null && Number.isSafeInteger(count) && count >= 0) {
        results.push({ code, count });
      }
    }
  }
  return results.length ? results : null;
}
function parseViewCount(node: RawNode): number | null {
  const raw = node.attrs?.views_count || node.attrs?.view_count;
  if (raw && /^\d+$/.test(raw)) return Number(raw);
  for (const container of descendants(node, "views")) {
    const count = container.attrs?.count || textContent(directChild(container, "count"));
    if (count && /^\d+$/.test(count)) return Number(count);
  }
  return null;
}

export function parseNewsletterPage(input: unknown, channelId: string): ParsedNewsletterPage {
  const root = input as RawNode;
  const all = walk(root);
  const nodes = all.filter(node => node.tag === "message" && Boolean(node.attrs?.server_id || node.attrs?.message_id));
  const unique = new Map<string, StoredMessage>();
  let minServerId: number | null = null;
  let maxServerId: number | null = null;
  let missingServerIds = 0;

  for (const node of nodes) {
    const attrs = node.attrs || {};
    const serverId = attrs.server_id || null;
    const messageId = attrs.message_id || serverId || null;
    const serverIdNumber = serverId && /^\d+$/.test(serverId) && Number.isSafeInteger(Number(serverId))
      ? Number(serverId) : null;
    if (serverIdNumber !== null) {
      minServerId = minServerId === null ? serverIdNumber : Math.min(minServerId, serverIdNumber);
      maxServerId = maxServerId === null ? serverIdNumber : Math.max(maxServerId, serverIdNumber);
    } else missingServerIds++;

    const protoMessage = decodePlaintext(node);
    const timestamp = timestampSeconds(attrs.t);
    const fallbackIdentity = createHash("sha256").update(JSON.stringify(safeNode(node))).digest("hex").slice(0, 24);
    const stableId = messageId || `unknown-${timestamp ?? "no-time"}-${fallbackIdentity}`;
    const record: StoredMessage = {
      id: `${channelId}:${stableId}`,
      channelId,
      messageId: stableId,
      serverId,
      serverIdNumber,
      timestamp,
      contentType: contentType(protoMessage),
      text: messageText(protoMessage),
      reactionCounts: parseAggregateReactions(node),
      viewCount: parseViewCount(node),
      rawNode: safeNode(node),
      collectedAt: new Date().toISOString()
    };
    unique.set(record.id, record);
  }

  return { messages: [...unique.values()], nodeCount: nodes.length, minServerId, maxServerId, missingServerIds };
}
