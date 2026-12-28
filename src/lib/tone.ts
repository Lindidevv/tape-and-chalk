import type { BeginnerMood, MeterTone } from "@/quant/beginner";

export function getMoodColor(mood: BeginnerMood): string {
  if (mood === "bullish") return "var(--positive)";
  if (mood === "bearish") return "var(--negative)";
  return "var(--accent-cyan)";
}

export function getMeterVisuals(tone: MeterTone): { barBg: string; badgeColor: string } {
  switch (tone) {
    case "positive":
      return {
        barBg: "linear-gradient(90deg, #34d399, #38bdf8)",
        badgeColor: "var(--positive)",
      };
    case "negative":
      return {
        barBg: "#fb7185",
        badgeColor: "var(--negative)",
      };
    case "caution":
      return {
        barBg: "#fbbf24",
        badgeColor: "var(--caution)",
      };
    default:
      return {
        barBg: "#38bdf8",
        badgeColor: "var(--accent-cyan)",
      };
  }
}

export const GUIDE_SWATCH_COLOR: Record<
  "candles" | "averages" | "trend" | "bollinger" | "cone" | "rsi",
  string
> = {
  candles: "#34d399",
  averages: "#a7f3d0",
  trend: "#38bdf8",
  bollinger: "#94a3b8",
  cone: "#2dd4bf",
  rsi: "#fbbf24",
};
