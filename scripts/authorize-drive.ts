/**
 * Gets the Google Drive refresh token for evidence uploads.
 *
 *   npm run authorize-drive
 *
 * Open the printed URL and sign in as the OWNER of the evidence folder. Files are created
 * under that account's storage, which is why uploads do not use the service account
 * (a service account has no storage quota in My Drive and every upload would fail).
 * The token is written to .env; the app never needs your password.
 */
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { loadEnvConfig } from "@next/env";
import { auth } from "@googleapis/drive";

loadEnvConfig(process.cwd());

const clientId = process.env.GOOGLE_DRIVE_OAUTH_CLIENT_ID?.trim();
const clientSecret = process.env.GOOGLE_DRIVE_OAUTH_CLIENT_SECRET?.trim();
const isPlaceholder = (value?: string) => !value || /^(ISI_|your_|change_me|xxx)/i.test(value);

if (isPlaceholder(clientId) || isPlaceholder(clientSecret)) {
  console.error(
    "Isi GOOGLE_DRIVE_OAUTH_CLIENT_ID dan GOOGLE_DRIVE_OAUTH_CLIENT_SECRET di .env dengan OAuth client jenis Desktop app, lalu jalankan ulang.",
  );
  process.exitCode = 1;
} else {
  const port = 53682;
  const redirectUri = `http://127.0.0.1:${port}/oauth2callback`;
  const oauth = new auth.OAuth2(clientId!, clientSecret!, redirectUri);
  const state = randomUUID();
  const url = oauth.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: ["https://www.googleapis.com/auth/drive"],
    state,
  });

  const server = createServer(async (request, response) => {
    const text = (status: number, body: string) => {
      response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
      response.end(body);
    };
    try {
      const incoming = new URL(request.url ?? "/", redirectUri);
      if (incoming.pathname !== "/oauth2callback") return text(404, "Not found");
      if (incoming.searchParams.get("state") !== state) {
        return text(400, "Callback ini dari proses lama. Pakai URL terbaru yang tercetak di terminal.");
      }
      const code = incoming.searchParams.get("code");
      if (!code) throw new Error(incoming.searchParams.get("error") ?? "Kode OAuth tidak diterima.");

      const { tokens } = await oauth.getToken(code);
      if (!tokens.refresh_token) {
        throw new Error(
          "Google tidak mengembalikan refresh token. Cabut akses aplikasi di https://myaccount.google.com/permissions lalu jalankan ulang.",
        );
      }
      await saveRefreshToken(tokens.refresh_token);
      console.log("\nRefresh token tersimpan di .env. Restart `npm run dev` agar terbaca.");
      console.log("Untuk Vercel: salin nilainya ke Environment Variables (jangan tempel ke chat atau commit).");
      text(200, "Otorisasi berhasil. Anda boleh menutup tab ini.");
      server.close();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Otorisasi gagal: ${message}`);
      text(400, `Otorisasi gagal: ${message}`);
      process.exitCode = 1;
      server.close();
    }
  });

  server.listen(port, "127.0.0.1", () => {
    console.log("Buka URL ini dan masuk sebagai PEMILIK folder Drive evidence:\n");
    console.log(url);
    console.log(`\nMenunggu callback di ${redirectUri}`);
  });
}

async function saveRefreshToken(refreshToken: string): Promise<void> {
  const envPath = join(process.cwd(), ".env");
  const current = await readFile(envPath, "utf8").catch(() => "");
  const line = `GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN=${refreshToken}`;
  const pattern = /^GOOGLE_DRIVE_OAUTH_REFRESH_TOKEN=.*$/m;
  const next = pattern.test(current)
    ? current.replace(pattern, line)
    : `${current.trimEnd()}${current.trim() ? "\n" : ""}${line}\n`;
  await writeFile(envPath, next, "utf8");
}
