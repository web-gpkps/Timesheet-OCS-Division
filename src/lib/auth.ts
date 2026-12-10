import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { userByName } from "@/data/accounts";
import { isSupabaseTransport } from "@/sheets";
import { supabaseSession } from "./supabase";
import { isAdmin, isManagerUser } from "@/domain/access";
import type { SessionUser } from "@/domain/types";
import { readSessionToken, SESSION_COOKIE } from "./session";

/** The signed-in user, re-checked against the sheet on every request. */
export const getUser = cache(async (): Promise<SessionUser | null> => {
  if (isSupabaseTransport()) {
    // Tanda tangan token diverifikasi lokal (JWKS); nama dibaca dari app_metadata yang hanya bisa diisi server.
    const { data } = await (await supabaseSession()).auth.getClaims();
    const claims = data?.claims as { app_metadata?: { nama?: unknown } } | undefined;
    const nama = claims?.app_metadata?.nama;
    return typeof nama === "string" && nama ? userByName(nama) : null;
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const name = readSessionToken(token);
  return name ? userByName(name) : null;
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireManager(): Promise<SessionUser> {
  const user = await requireUser();
  if (!isManagerUser(user)) redirect("/");
  return user;
}

/** Pengaturan dan semua perubahan master/akun: hanya Admin Analyst. */
export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (!isAdmin(user.role)) redirect("/");
  return user;
}
