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
          background: "linear-gradient(135deg, #05070b 0%, #09131f 58%, #041512 100%)",
          color: "#f3f7fb",
          padding: "64px",
          border: "1px solid rgba(226, 240, 255, 0.14)",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 22,
            letterSpacing: "0.08em",
            color: "#34d399",
            textTransform: "uppercase",
            fontFamily: "monospace",
          }}
        >
          <span>TAPE &amp; CHALK</span>
          <span>LIVE CHARTS · PLAIN ENGLISH · QUANT PROOF</span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 66, lineHeight: 1.02, fontWeight: 600, letterSpacing: "-0.03em" }}>
            Read Any Stock or Crypto Chart Without Guessing
          </div>
          <div style={{ fontSize: 26, color: "#94a3b8" }}>
            Institutional math from Qlib, GS-Quant, JPMorgan, and Jane Street translated into crystal-clear visual guides.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            gap: 28,
            fontSize: 18,
            color: "#38bdf8",
            fontFamily: "monospace",
          }}
        >
          <span>BEGINNER MODE DEFAULT</span>
          <span>·</span>
          <span>4-STEP CHART TOUR</span>
          <span>·</span>
          <span>ZERO LOOKAHEAD</span>
        </div>
      </div>
    ),
    { ...size },
  );
}
