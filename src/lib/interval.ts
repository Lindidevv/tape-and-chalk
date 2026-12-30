import type { Interval } from "@/quant/types";

export function parseInterval(raw: string | null | undefined, fallback: Interval = "1d"): Interval {
  if (raw === "15m" || raw === "1h" || raw === "4h" || raw === "1d" || raw === "1w") return raw;
  return fallback;
}
