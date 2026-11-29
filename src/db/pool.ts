import pg from "pg";
import { env } from "../config/env.js";

const baseConfig = {
  user: env.db.user,
  password: env.db.password,
  database: env.db.name,
};

// Primary: saari writes, aur woh reads jinhe taaza data chahiye.
export const pool = new pg.Pool({ ...baseConfig, host: env.db.host, port: env.db.port });

// Replica: sirf woh reads jo thoda purana data sah sakte hain.
const replicaPool = env.db.replicaHost
  ? new pg.Pool({
      ...baseConfig,
      host: env.db.replicaHost,
      port: env.db.replicaPort,
      connectionTimeoutMillis: 2000, // replica band ho toh atke nahi, jaldi primary par jao
    })
  : null;

// Idle connection par DB band/restart ho jaye toh pg Pool 'error' event deta hai.
// Listener na ho toh Node poora process gira deta hai. Pool toote hue connection ko khud hata deta hai.
for (const [name, p] of [["primary", pool], ["replica", replicaPool]] as const) {
  p?.on("error", (err) => console.error(`${name} pool: idle connection error:`, err.message));
}

// Sirf "replica tak pahunch nahi paye / recovery se takra gaya" par primary par jao.
// SQL ki galti par nahi, warna asli bug chhup jayega aur query do baar chalegi.
const FALLBACK_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "57P01", "57P02", "57P03", "40001"]);

function shouldFallback(err: any): boolean {
  return FALLBACK_CODES.has(err?.code) || err?.message === "timeout exceeded when trying to connect";
}

export async function readQuery<T extends pg.QueryResultRow>(text: string, params: unknown[]): Promise<pg.QueryResult<T>> {
  if (!replicaPool) return pool.query<T>(text, params);
  try {
    return await replicaPool.query<T>(text, params);
  } catch (err) {
    if (!shouldFallback(err)) throw err;
    console.error("replica unavailable, using primary:", (err as Error).message);
    return pool.query<T>(text, params);
  }
}

export async function closePools(): Promise<void> {
  await Promise.all([pool.end(), replicaPool?.end()]);
}