import type { Metadata, Viewport } from "next";
import { Big_Shoulders, Schibsted_Grotesk } from "next/font/google";
import { ToastHost } from "@/components/Toast";
import "./globals.css";

const ui = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-schibsted", display: "swap" });
const sign = Big_Shoulders({ subsets: ["latin"], variable: "--font-shoulders", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Timesheet OCS", template: "%s · Timesheet OCS" },
  description: "Catatan jam kerja harian Customer Service Division (OCS), PT Gapura Angkasa.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#0a7f59", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className={`${ui.variable} ${sign.variable}`} suppressHydrationWarning>
      <head>
        {/* Pulihkan Mode presentasi sebelum halaman digambar, supaya tidak berkedip saat pindah halaman. */}
        <script dangerouslySetInnerHTML={{ __html: "try{if(sessionStorage.getItem('ocs-present')==='1')document.documentElement.dataset.present='on'}catch(e){}" }} />
      </head>
      <body>
        <ToastHost>{children}</ToastHost>
      </body>
    </html>
  );
}
