import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sistem Split Formulir Arsip Induk Langganan (AIL) - PLN ULP Karang",
  description:
    "Aplikasi Web Next.js PLN ULP Karang untuk pemisahan, klasifikasi OCR, validasi IDPEL, workflow persetujuan, scanner ADF, dan pengarsipan dokumen AIL.",
  icons: {
    icon: "/favicon.ico",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
