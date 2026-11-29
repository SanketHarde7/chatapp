import { monotonicFactory } from "ulid";
import { getUserById } from "../user/user.queries.js";
import { findOrCreateConversation, insertMessage,isConversationMember,getMessages, getPendingMessages , markDelivered ,getMessagesAfter, type Message } from "./chat.queries.js";
import {selectConversation} from "./chat.queries.js";
import { cacheGet, cacheSet } from "../../shared/redis.js";
const ulid = monotonicFactory();

export class ChatError extends Error {}
const CONVERSATION_TTL_SECONDS = 24 * 60 * 60;

export async function saveMessage(senderId: string, to: string, text: string): Promise<Message> {
  const from = senderId.toLowerCase();
  const target = to.toLowerCase();

  if (from === target) {
    throw new ChatError("cannot message yourself");
  }

  const [userA, userB] = from < target ? [from, target] : [target, from];

  // Conversation ek baar ban jaye toh uski id kabhi nahi badalti, isliye cache karna surakshit hai.
  // Cache mein hone ka matlab: dono users maujood hain aur conversation bhi (FK ki wajah se).
  // Dhyan: kabhi user delete karna ho toh yeh cache mitana padega.
  const key = `conv:${userA}:${userB}`;
  let conversationId = await cacheGet(key);

  if (!conversationId) {
    const recipient = await getUserById(target);
    if (!recipient) {
      throw new ChatError("recipient not found"); // "nahi mila" kabhi cache nahi karte
    }
    conversationId = (await findOrCreateConversation(userA, userB)).id;
    await cacheSet(key, conversationId, CONVERSATION_TTL_SECONDS);
  }

  return insertMessage(ulid(), conversationId, from, text);
}

export async function getHistory(
  userId: string,
  conversationId: string,
  limit: number,
  before: string | null
): Promise<{ messages: Message[]; hasMore: boolean } | null> {
  const isMember = await isConversationMember(conversationId, userId);
  if (!isMember) return null;

  const rows = await getMessages(conversationId, limit + 1, before);
  return { messages: rows.slice(0, limit), hasMore: rows.length > limit };
}

export async function syncMessages(
  userId: string,
  after: string | null,
  limit: number
): Promise<{ messages: Message[]; hasMore: boolean }> {
  const rows = after
    ? await getMessagesAfter(userId, after, limit + 1)
    : await getPendingMessages(userId, limit + 1);

  return { messages: rows.slice(0, limit), hasMore: rows.length > limit };
}
export function confirmDelivered(messageId: string, userId: string) {
  return markDelivered(messageId, userId);
}

export async function lookupConversation(
  userId: string,
  otherId: string
): Promise<string | null> {
  const a = userId.toLowerCase();
  const b = otherId.toLowerCase();
  if (a === b) return null;

  const [userA, userB] = a < b ? [a, b] : [b, a];
  const conversation = await selectConversation(userA, userB);
  return conversation ? conversation.id : null;
}