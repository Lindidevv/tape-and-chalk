import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Newsreader, Schibsted_Grotesk } from "next/font/google";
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

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://127.0.0.1:4410";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Tape & Chalk · Quantitative Trading Analysis & Socratic Studio",
    template: "%s · Tape & Chalk",
  },
  description:
    "Institutional-grade stock and crypto technical analysis workbench synthesizing Microsoft Qlib Alpha158, Goldman Sachs GS-Quant, JPMorgan scenario cones, and Jane Street Socratic tutoring.",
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
    description:
      "Stock and crypto quantitative technical analysis workbench and Jane Street Socratic learning studio.",
  };

  return (
    <html
      lang="en"
      className={`${newsreader.variable} ${schibsted.variable} ${jetbrains.variable}`}
    >
      <body className="min-h-screen bg-[var(--ground)] text-[var(--ink)] antialiased">
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        {children}
      </body>
    </html>
  );
}
