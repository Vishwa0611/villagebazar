import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users, type Role } from "@/db/schema";

export type AuthUser = typeof users.$inferSelect;

function secret(): string {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 16) throw new Error("JWT_SECRET must be set (min 16 chars)");
  return s;
}
const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/** Minimal HS256 JWT (no external dependency). */
export function signToken(sub: string, role: Role, ttlSeconds = 60 * 60 * 24 * 7): string {
  const header = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64u(JSON.stringify({ sub, role, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + ttlSeconds }));
  const sig = crypto.createHmac("sha256", secret()).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

export function verifyToken(token: string): { sub: string; role: Role } | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const expected = crypto.createHmac("sha256", secret()).update(`${parts[0]}.${parts[1]}`).digest();
  const given = Buffer.from(parts[2], "base64url");
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    if (typeof p.exp !== "number" || p.exp < Date.now() / 1000) return null;
    return { sub: p.sub, role: p.role };
  } catch {
    return null;
  }
}

/** Resolve the authenticated user from `Authorization: Bearer` (mobile apps/web) or `vk_token` cookie. */
export async function getAuthUser(req: Request): Promise<AuthUser | null> {
  let token: string | null = null;
  const h = req.headers.get("authorization");
  if (h?.startsWith("Bearer ")) token = h.slice(7);
  if (!token) {
    const m = /(?:^|;\s*)vk_token=([^;]+)/.exec(req.headers.get("cookie") ?? "");
    if (m) token = decodeURIComponent(m[1]);
  }
  if (!token) return null;
  const claims = verifyToken(token);
  if (!claims) return null;
  const [u] = await db.select().from(users).where(eq(users.id, claims.sub)).limit(1);
  if (!u || u.status !== "ACTIVE") return null;
  return u;
}

export const hashOtp = (phone: string, code: string) =>
  crypto.createHmac("sha256", secret()).update(`${phone}:${code}`).digest("hex");

export const randomDigits = (n: number) => {
  let s = "";
  for (let i = 0; i < n; i++) s += crypto.randomInt(0, 10).toString();
  return s;
};

// AES-256-GCM for sensitive fields at rest (bank account numbers).
const dataKey = () => crypto.createHash("sha256").update(process.env.DATA_ENCRYPTION_KEY || secret()).digest();
export function encryptField(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", dataKey(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}
export function decryptField(blob: string): string {
  const [iv, tag, enc] = blob.split(".").map((p) => Buffer.from(p, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", dataKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

export const isStaff = (r: Role) => r === "ADMIN" || r === "SUPER_ADMIN";
