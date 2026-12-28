import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans, Space_Grotesk } from "next/font/google";
import { Motion } from "@/components/Motion";
import { getSiteUrl } from "@/lib/site-url";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

const SITE_URL = getSiteUrl();

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Tape & Chalk · Plain-English Stock & Crypto Studio",
    template: "%s · Tape & Chalk",
  },
  description:
    "Live stock and crypto analysis that translates institutional quant indicators (Qlib, GS-Quant, JPMorgan, Jane Street) into plain-English beginner visual guides.",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "Tape & Chalk · Modern Quantitative Charting & Beginner Trading Studio",
    description:
      "Plain-English stock & crypto chart analysis backed by institutional quantitative math and an interactive Socratic tutor.",
    type: "website",
    siteName: "Tape & Chalk",
  },
  twitter: {
    card: "summary_large_image",
    title: "Tape & Chalk · Modern Quantitative Charting & Beginner Trading Studio",
    description:
      "Plain-English stock & crypto chart analysis backed by institutional quantitative math and an interactive Socratic tutor.",
  },
};

export const viewport: Viewport = {
  themeColor: "#05070b",
  width: "device-width",
  initialScale: 1,
};

const FLAGS_SCRIPT = `document.documentElement.classList.add('js');if(!matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.add('motion');`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Tape & Chalk",
    applicationCategory: "FinanceApplication",
    operatingSystem: "Web",
    url: SITE_URL,
    description:
      "Beginner-friendly stock and crypto quantitative analysis studio with interactive plain-English chart explainers and Socratic learning.",
  };

  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${plusJakarta.variable} ${jetbrains.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: FLAGS_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-[var(--ground)] text-[var(--ink)] antialiased">
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>

        {/* Subtle atmospheric grain + wide-desktop architectural rails */}
        <div className="chalk-grain" aria-hidden="true" />
        <div className="arch-rails" aria-hidden="true" />

        {/* Persistent Luminous Emerald/Cyan Optical-Beam Page Transition Curtain */}
        <div id="curtain" aria-hidden="true">
          <div className="curtain__panel">
            <div className="curtain__rule" />
          </div>
        </div>

        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
          }}
        />
        {children}
        <Motion />
      </body>
    </html>
  );
}
