import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/** Kata sandi: 6–64 karakter tercetak tanpa spasi (PIN 6 angka lama tetap valid). Lockout di `auth` yang menahan tebakan. */
export const PIN_PATTERN = /^[!-~]{6,64}$/;

const KEY_LENGTH = 32;

export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pin, salt, KEY_LENGTH);
  return `s1$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const [version, saltText, hashText] = stored.split("$");
  if (version !== "s1" || !saltText || !hashText) return false;
  const expected = Buffer.from(hashText, "base64url");
  const actual = scryptSync(pin, Buffer.from(saltText, "base64url"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** A random 6-digit PIN without a leading-zero surprise or an obvious run. */
export function generatePin(): string {
  for (;;) {
    const pin = String(100_000 + (randomBytes(4).readUInt32BE(0) % 900_000));
    if (!/^(\d)\1{5}$/.test(pin) && pin !== "123456" && pin !== "654321") return pin;
  }
}
