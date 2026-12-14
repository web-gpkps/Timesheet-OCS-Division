import type { MetadataRoute } from "next";

/** Manifest PWA: dipasang di layar utama Android/iOS dan dibuka layar penuh seperti aplikasi. Warna mengikuti tema Gapura. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Productivity Dashboard Unit OCS",
    short_name: "Productivity Dashboard Unit OCS",
    description: "Catatan jam kerja harian Customer Service Division (OCS), PT Gapura Angkasa.",
    lang: "id",
    start_url: "/?source=pwa",
    scope: "/",
    display: "standalone",
    background_color: "#e6f2ea",
    theme_color: "#0a7f59",
    categories: ["business", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Riwayat", url: "/riwayat?source=shortcut", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
