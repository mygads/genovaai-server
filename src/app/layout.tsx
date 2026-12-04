import type { Metadata } from "next";
import "./globals.css";


export const metadata: Metadata = {
  metadataBase: new URL('https://genova.genfity.my.id'),
  title: {
    default: "Genova AI - Asisten AI Pintar untuk Kuis, Belajar, Riset & Memahami Konsep Sulit",
    template: "%s | Genova AI"
  },
  description: "Chrome Extension AI untuk belajar, riset, dan memahami konsep sulit dengan model OpenAI-compatible. Gunakan endpoint dan model AI Anda sendiri.",
  keywords: ["genovaai", "ai assistant indonesia", "chrome extension ai", "asisten belajar ai", "riset dengan ai", "pahami konsep sulit", "openai compatible", "byok ai", "ai research assistant", "homework helper", "study ai tool"],
  authors: [{ name: "PT Generation Infinity Indonesia", url: "https://genova.genfity.my.id" }],
  creator: "PT Generation Infinity Indonesia",
  publisher: "PT Generation Infinity Indonesia",
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  openGraph: {
    type: 'website',
    locale: 'id_ID',
    url: 'https://genova.genfity.my.id',
    title: 'Genova AI - Asisten AI untuk Kuis, Belajar & Riset',
    description: 'Chrome Extension AI dengan BYOK OpenAI-compatible dengan endpoint Anda sendiri.',
    siteName: 'Genova AI',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Genova AI - Asisten AI untuk Kuis, Belajar & Riset',
    description: 'Chrome Extension AI dengan BYOK OpenAI-compatible dengan endpoint Anda sendiri.',
  },
  alternates: {
    canonical: 'https://genova.genfity.my.id',
  },
  category: 'Education',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className="antialiased"
      >
        {children}
      </body>
    </html>
  );
}
