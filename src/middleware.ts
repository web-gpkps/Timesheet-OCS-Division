import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const SESSION_MAX_AGE = 365 * 24 * 3600;

function toLogin(request: NextRequest): NextResponse {
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Sesi berakhir. Masuk kembali." }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

/**
 * Gerbang pertama. Mode Sheets lama: tanpa cookie sesi -> login (tanda tangan dan akun diperiksa lagi di server
 * untuk tiap halaman dan aksi, lihat `lib/auth`). Mode Supabase: sesi Supabase Auth diverifikasi (tanda tangan JWT
 * diperiksa lokal lewat JWKS, tanpa panggilan jaringan) dan, bila token hampir habis, disegarkan di sini sehingga
 * Server Component yang tidak boleh menulis cookie tetap mendapat sesi yang valid.
 */
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // /api/sync punya bearer rahasia sendiri (lihat rute); bukan untuk sesi pengguna.
  if (pathname === "/login" || pathname === "/api/health" || pathname === "/api/sync") return NextResponse.next();

  if (process.env.SHEETS_TRANSPORT?.trim().toLowerCase() !== "supabase") {
    if (request.cookies.has("ts_session")) return NextResponse.next();
    return toLogin(request);
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookieOptions: {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: SESSION_MAX_AGE,
      },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (written) => {
          for (const { name, value } of written) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of written) response.cookies.set(name, value, options);
        },
      },
    },
  );
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) {
    const redirect = toLogin(request);
    // Bawa cookie yang sudah dibersihkan (mis. token rusak) ke respons pengalihan.
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  }
  return response;
}

export const config = {
  // Berkas PWA (service worker, manifest, halaman offline) harus terbuka tanpa login: browser mengambilnya sebelum/di luar sesi.
  matcher: ["/((?!_next/|favicon|gapura-logo\\.png|sw\\.js$|manifest\\.webmanifest$|offline\\.html$|.*\\.(?:png|jpg|svg|ico|webp)$).*)"],
};
