import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Newsreader, Schibsted_Grotesk } from "next/font/google";
import { Motion } from "@/components/Motion";
import { getSiteUrl } from "@/lib/site-url";
import "./globals.css";

const newsreader = Newsreader({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-display",
  display: "swap",
});

const schibsted = Schibsted_Grotesk({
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
    default: "Tape & Chalk · Quantitative Trading Analysis & Socratic Studio",
    template: "%s · Tape & Chalk",
  },
  description:
    "Stock and crypto quantitative technical analysis workbench uniting Qlib Alpha158, GS-Quant risk, JPMorgan cones, and Jane Street Socratic tutoring.",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "Tape & Chalk · Quantitative Trading Analysis & Socratic Studio",
    description:
      "Evidence-linked technical analysis for stocks and crypto paired with a Jane Street Socratic tutoring bench.",
    type: "website",
    siteName: "Tape & Chalk",
  },
  twitter: {
    card: "summary_large_image",
    title: "Tape & Chalk · Quantitative Trading Analysis & Socratic Studio",
    description:
      "Evidence-linked technical analysis for stocks and crypto paired with a Jane Street Socratic tutoring bench.",
  },
};

export const viewport: Viewport = {
  themeColor: "#0c0f14",
  width: "device-width",
  initialScale: 1,
};

// Runs before first paint: hidden-until-revealed styles apply only when JS and motion are allowed.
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
      "Stock and crypto quantitative technical analysis workbench and Jane Street Socratic learning studio.",
  };

  return (
    <html
      lang="en"
      className={`${newsreader.variable} ${schibsted.variable} ${jetbrains.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: FLAGS_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-[var(--ground)] text-[var(--ink)] antialiased">
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>

        {/* MotionSites subtle atmospheric grain + architectural rails (pointer-events-none) */}
        <div className="chalk-grain" aria-hidden="true" />
        <div className="arch-rails" aria-hidden="true" />

        {/* Persistent Awwwards Tape-Shutter Page Transition Curtain */}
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
