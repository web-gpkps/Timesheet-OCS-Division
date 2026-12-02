import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "ts_session";
// Perangkat yang sudah login tetap masuk (tanpa PIN lagi) selama 1 tahun, sampai pengguna menekan Keluar.
export const SESSION_TTL_SECONDS = 365 * 24 * 3600;

interface Payload {
  /** Person name; role and permissions are always re-read from the sheet. */
  n: string;
  /** Expiry, seconds since epoch. */
  e: number;
}

function secret(): string {
  const value = process.env.SESSION_SECRET?.trim();
  if (value && value.length >= 32) return value;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET wajib diisi (minimal 32 karakter) di environment production.");
  }
  // Development only: stable per process so hot reloads keep you signed in.
  return "dev-only-session-secret-not-for-production-use-0000";
}

const sign = (body: string): string =>
  createHmac("sha256", secret()).update(body).digest("base64url");

export function createSessionToken(name: string, now = Date.now()): string {
  const payload: Payload = { n: name, e: Math.floor(now / 1000) + SESSION_TTL_SECONDS };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function readSessionToken(token: string | undefined, now = Date.now()): string | null {
  if (!token) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;
  const expected = Buffer.from(sign(body));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Payload;
    if (typeof payload.n !== "string" || typeof payload.e !== "number") return null;
    if (payload.e * 1000 < now) return null;
    return payload.n;
  } catch {
    return null;
  }
}
