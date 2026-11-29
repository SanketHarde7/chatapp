import { cacheDel, cacheGet, cacheSet } from "../../shared/redis.js";
import { listUsers } from "./user.queries.js";

const USERS_LIST_KEY = "users:list";
// Safety net: invalidation kisi wajah se chhoot bhi jaye, toh list zyada se zyada itni der purani rahegi.
const USERS_LIST_TTL_SECONDS = 30;

type UserListItem = Awaited<ReturnType<typeof listUsers>>[number];

export async function getUsersCached(): Promise<UserListItem[]> {
  const hit = await cacheGet(USERS_LIST_KEY);
  if (hit) return JSON.parse(hit) as UserListItem[];

  const users = await listUsers();
  await cacheSet(USERS_LIST_KEY, JSON.stringify(users), USERS_LIST_TTL_SECONDS);
  return users;
}

// Nayi user banne par list badal jati hai, isliye purani cache turant mita do.
export function invalidateUsersCache(): Promise<void> {
  return cacheDel(USERS_LIST_KEY);
}