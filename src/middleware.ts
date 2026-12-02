import { NextResponse, type NextRequest } from "next/server";

/**
 * A cheap first gate: no session cookie → login. The cookie's signature and the person's
 * account are verified on the server for every page and action (`lib/auth`), so this only
 * saves an anonymous visitor a trip through rendering.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/login" || pathname === "/api/health") return NextResponse.next();
  if (request.cookies.has("ts_session")) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Sesi berakhir. Masuk kembali." }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/|favicon|gapura-logo\\.png|.*\\.(?:png|jpg|svg|ico|webp)$).*)"],
};
