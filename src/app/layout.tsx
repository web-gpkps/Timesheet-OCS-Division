import type { Metadata, Viewport } from "next";
import { Big_Shoulders, Schibsted_Grotesk } from "next/font/google";
import { InstallSheet } from "@/components/InstallSheet";
import { PwaClient } from "@/components/PwaClient";
import { ToastHost } from "@/components/Toast";
import "./globals.css";

const ui = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-schibsted", display: "swap" });
const sign = Big_Shoulders({ subsets: ["latin"], variable: "--font-shoulders", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Productivity Dashboard Unit OCS", template: "%s · Productivity Dashboard Unit OCS" },
  description: "Catatan jam kerja harian Customer Service Division (OCS), PT Gapura Angkasa.",
  robots: { index: false, follow: false },
  // Manifest PWA dibuat oleh src/app/manifest.ts. appleWebApp: iPhone membuka dari layar utama tanpa bilah Safari.
  applicationName: "Productivity Dashboard Unit OCS",
  appleWebApp: { capable: true, title: "Productivity Dashboard Unit OCS", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

// viewportFit "cover": layar penuh di ponsel berponi; area aman diatur dengan env(safe-area-inset-*) di CSS.
export const viewport: Viewport = { themeColor: "#0a7f59", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className={`${ui.variable} ${sign.variable}`} suppressHydrationWarning>
      <head>
        {/* Pulihkan Mode presentasi sebelum halaman digambar, supaya tidak berkedip saat pindah halaman. */}
        <script dangerouslySetInnerHTML={{ __html: "try{if(sessionStorage.getItem('ocs-present')==='1')document.documentElement.dataset.present='on'}catch(e){}" }} />
        {/* Simpan dialog pasang bawaan Chrome/Edge/Android; bisa tiba sebelum React siap. Dipakai InstallSheet. */}
        <script dangerouslySetInnerHTML={{ __html: "addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__installPrompt=e;dispatchEvent(new Event('ts:installable'))});addEventListener('appinstalled',function(){window.__installPrompt=null})" }} />
      </head>
      <body>
        <ToastHost>
          <PwaClient />
          {children}
          <InstallSheet />
        </ToastHost>
      </body>
    </html>
  );
}
