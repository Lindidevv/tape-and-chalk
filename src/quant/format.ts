/** Shared adaptive price & telemetry formatters (supports sub-cent crypto tokens cleanly). */
export function formatPrice(v: number): string {
  if (!Number.isFinite(v)) return "N/A";
  const abs = Math.abs(v);
  if (abs >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  if (abs >= 1) return v.toFixed(2);
  if (abs >= 0.01) return v.toFixed(4);
  if (abs >= 0.0001) return v.toFixed(6);
  return v.toFixed(8);
}

export function formatPriceInput(v: number): string {
  if (!Number.isFinite(v)) return "0";
  const abs = Math.abs(v);
  if (abs >= 1) return v.toFixed(2);
  if (abs >= 0.01) return v.toFixed(4);
  if (abs >= 0.0001) return v.toFixed(6);
  return v.toFixed(8);
}

export function formatPct(v: number | null, signed = true, digits = 2): string {
  if (v === null || !Number.isFinite(v)) return "N/A";
  const p = v * 100;
  const sign = signed && p > 0 ? "+" : "";
  return `${sign}${p.toFixed(digits)}%`;
}

export function formatNum(v: number | null, digits = 2): string {
  if (v === null || !Number.isFinite(v)) return "N/A";
  return v.toFixed(digits);
}
