/**
 * Spreadsheet coordinates and credential lookup. Free of `server-only` so the
 * maintenance scripts in `scripts/` can import the same values the app uses.
 */

/** Tabs the manager designed. Their layout is fixed: formulas elsewhere point at it. */
export const TAB = {
  input: "Input Harian",
  pegawai: "Pegawai",
  kegiatan: "Kegiatan",
  libur: "Libur",
  laporan: "Laporan Direksi",
  /** Added by this app. */
  todo: "To Do",
  akun: "Akun",
  log: "Log Aktivitas",
} as const;

/** `Input Harian` data rows run 5 … 3004 (formulas are pre-filled across them). */
export const INPUT_FIRST_ROW = 5;
export const INPUT_LAST_ROW = 3004;

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} belum diisi. Lengkapi kredensial service account (lihat .env.example), atau set SHEETS_TRANSPORT=memory untuk mode offline.`,
    );
  }
  return value;
}

export interface GoogleCredentials {
  spreadsheetId: string;
  clientEmail: string;
  privateKey: string;
}

/**
 * A PEM carried in an environment variable arrives in several shapes: newlines
 * escaped as `\n`, wrapped in quotes, or already literal. Normalise all of them and
 * name the problem instead of letting OpenSSL fail with ERR_OSSL_UNSUPPORTED.
 */
export function privateKeyFromEnv(raw: string): string {
  let key = raw.trim();
  const quote = key[0];
  if ((quote === '"' || quote === "'") && key.endsWith(quote)) key = key.slice(1, -1);
  key = key.replace(/\\n/g, "\n").trim();
  if (!/^-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(key)) {
    throw new Error(
      "GOOGLE_PRIVATE_KEY bukan PEM yang valid. Salin ulang nilai private_key dari file JSON service account.",
    );
  }
  return `${key}\n`;
}

export function googleCredentials(): GoogleCredentials {
  return {
    spreadsheetId: requireEnv("GOOGLE_SHEETS_SPREADSHEET_ID"),
    clientEmail: requireEnv("GOOGLE_SERVICE_ACCOUNT_EMAIL"),
    privateKey: privateKeyFromEnv(requireEnv("GOOGLE_PRIVATE_KEY")),
  };
}

export function evidenceDriveFolderId(): string {
  return requireEnv("GOOGLE_DRIVE_EVIDENCE_FOLDER_ID");
}
