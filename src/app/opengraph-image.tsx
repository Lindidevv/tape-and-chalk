import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#0c0f14",
          color: "#f1ede4",
          padding: "64px",
          border: "1px solid rgba(241, 237, 228, 0.14)",
          fontFamily: "Georgia, serif",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 22,
            letterSpacing: "0.08em",
            color: "#e59a3c",
            textTransform: "uppercase",
            fontFamily: "monospace",
          }}
        >
          <span>TAPE &amp; CHALK</span>
          <span>QLIB · GS-QUANT · JPM · JANE STREET</span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 68, lineHeight: 1.05, fontWeight: 500 }}>
            Quantitative Technical Analysis &amp; Socratic Studio
          </div>
          <div style={{ fontSize: 26, color: "#98a4b3", fontFamily: "sans-serif" }}>
            Evidence-linked charts for stocks and crypto paired with an earned-mastery tutoring bench.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            gap: 28,
            fontSize: 18,
            color: "#98a4b3",
            fontFamily: "monospace",
          }}
        >
          <span>CLOSED-BAR CAUSAL ENGINE</span>
          <span>·</span>
          <span>252 / 365 BASIS</span>
          <span>·</span>
          <span>ZERO LOOKAHEAD</span>
        </div>
      </div>
    ),
    { ...size },
  );
}
