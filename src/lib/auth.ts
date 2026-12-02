import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { userByName } from "@/data/accounts";
import { isAdmin, isManager } from "@/domain/access";
import type { SessionUser } from "@/domain/types";
import { readSessionToken, SESSION_COOKIE } from "./session";

/** The signed-in user, re-checked against the sheet on every request. */
export const getUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const name = readSessionToken(token);
  return name ? userByName(name) : null;
});

export async function requireUser(options: { allowPinChange?: boolean } = {}): Promise<SessionUser> {
  const user = await getUser();
  if (!user) redirect("/login");
  if (user.mustChangePin && !options.allowPinChange) redirect("/ganti-pin");
  return user;
}

export async function requireManager(): Promise<SessionUser> {
  const user = await requireUser();
  if (!isManager(user.role)) redirect("/");
  return user;
}

/** Pengaturan dan semua perubahan master/akun: hanya Admin Analyst. */
export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (!isAdmin(user.role)) redirect("/");
  return user;
}
