import "server-only";

import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

/**
 * Tiga cara bicara ke Supabase, semuanya hanya di server:
 *  - `supabaseSession()`: klien yang membawa cookie sesi pengguna (publishable key). Dipakai untuk masuk/keluar
 *    dan membaca siapa yang sedang masuk.
 *  - `supabaseStateless()`: publishable key tanpa penyimpanan, untuk memeriksa kata sandi tanpa mengubah sesi.
 *  - `supabaseAdmin()`: kunci rahasia, hanya untuk mengelola akun (Admin API). Tidak pernah sampai ke browser.
 */

export const SESSION_MAX_AGE = 365 * 24 * 3600;

export function supabaseUrl(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || process.env.SUPABASE_URL?.trim();
  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL belum diisi.");
  return url;
}

export function publishableKey(): string {
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!key) throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY belum diisi.");
  return key;
}

export function secretKey(): string {
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!key) throw new Error("SUPABASE_SECRET_KEY belum diisi.");
  return key;
}

/** Cookie sesi hanya untuk server: tidak terbaca JavaScript di browser (tahan XSS), 1 tahun seperti sebelumnya. */
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_MAX_AGE,
};

export async function supabaseSession(): Promise<SupabaseClient> {
  const store = await cookies();
  return createServerClient(supabaseUrl(), publishableKey(), {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll: () => store.getAll(),
      setAll: (written) => {
        try {
          for (const { name, value, options } of written) store.set(name, value, options);
        } catch {
          // Dipanggil dari Server Component (cookie hanya baca): middleware sudah menyegarkan sesinya.
        }
      },
    },
  });
}

const noSession = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };

export function supabaseStateless(): SupabaseClient {
  return createClient(supabaseUrl(), publishableKey(), noSession);
}

const holder = globalThis as typeof globalThis & { __tsSupabaseAdmin?: SupabaseClient };

export function supabaseAdmin(): SupabaseClient {
  holder.__tsSupabaseAdmin ??= createClient(supabaseUrl(), secretKey(), noSession);
  return holder.__tsSupabaseAdmin;
}
