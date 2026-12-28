"use client";

import { gsap } from "gsap";
import { useEffect, useRef } from "react";
import { onScroll, prefersReducedMotion, scrollState } from "@/engine";

interface TapeFibresCanvasProps {
  mode?: "cinematic" | "ambient";
  height?: number;
  className?: string;
}

const PHASE_LABELS = [
  { threshold: 0.28, label: "01 / CLOSED-BAR TAPE WALL", sub: "Normalization & anti-repainting boundary" },
  { threshold: 0.58, label: "02 / OLS LINEARITY CONVERGENCE", sub: "Qlib Alpha158 slope, R² & GS-Quant discipline" },
  { threshold: 0.84, label: "03 / GBM LOGNORMAL CONE", sub: "JPMorgan P05..P95 quantiles & straddle bounds" },
  { threshold: 1.01, label: "04 / EARNED MASTERY IRIS", sub: "Jane Street Socratic frozen-snapshot bench" },
];

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Ambrel-inspired procedural copper & chalk light-fibre canvas.
 * Runs exclusively on GSAP's single ticker + Lenis onScroll feed (zero rogue rAF loops).
 * Pauses off-screen and renders a static poster frame under prefers-reduced-motion.
 */
export function TapeFibresCanvas({
  mode = "cinematic",
  height = 340,
  className = "",
}: TapeFibresCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = prefersReducedMotion();
    let visible = true;
    let time = 0;
    let smoothProg = scrollState().progress;
    let targetProg = smoothProg;

    // Deterministic strand seeds (no Math.random jitter across frames)
    const strandCount = mode === "cinematic" ? 44 : 18;
    const seeds = Array.from({ length: strandCount }, (_, i) => {
      const norm = strandCount > 1 ? (i / (strandCount - 1)) * 2 - 1 : 0;
      const hash = Math.sin(i * 127.1 + 311.7) * 43758.5453;
      const rand = hash - Math.floor(hash);
      const hash2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
      const rand2 = hash2 - Math.floor(hash2);
      return {
        norm,
        rand,
        rand2,
        freq: 1.8 + rand * 2.1,
        speed: 0.7 + rand2 * 0.9,
        phase: rand * Math.PI * 2,
        wallOffset: (rand2 - 0.5) * 0.06,
      };
    });

    const draw = (t: number, prog: number) => {
      const rect = host.getBoundingClientRect();
      const W = Math.max(300, Math.floor(rect.width));
      const H = height;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.6);

      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#080a0e";
      ctx.fillRect(0, 0, W, H);

      // Subtle architectural coordinate hairlines
      ctx.strokeStyle = "rgba(241, 237, 228, 0.045)";
      ctx.lineWidth = 1;
      const rowStep = mode === "cinematic" ? 56 : 28;
      for (let y = rowStep; y < H; y += rowStep) {
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(W, y + 0.5);
        ctx.stroke();
      }

      if (mode === "ambient") {
        ctx.globalCompositeOperation = "lighter";
        const midY = H * 0.52;
        for (const s of seeds) {
          const absN = Math.abs(s.norm);
          ctx.beginPath();
          for (let x = 0; x <= W; x += 12) {
            const u = x / W;
            const envelope = Math.sin(u * Math.PI);
            const y =
              midY +
              s.norm * (H * 0.24) * (0.45 + 0.55 * u) +
              Math.sin(u * s.freq * 2.4 - t * s.speed + s.phase) * (5 + 6 * envelope) * (1 - absN * 0.4);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          const isSpine = absN < 0.08;
          ctx.strokeStyle = isSpine
            ? "rgba(247, 230, 196, 0.45)"
            : absN < 0.45
              ? "rgba(229, 154, 60, 0.16)"
              : "rgba(165, 110, 54, 0.09)";
          ctx.lineWidth = isSpine ? 1.4 : 0.9;
          ctx.stroke();
        }
        ctx.globalCompositeOperation = "source-over";
        return;
      }

      // Cinematic 4-phase morphing driven by scroll progress (Ambrel story grammar)
      const pLinear = smoothstep(0.18, 0.48, prog);
      const pCone = smoothstep(0.5, 0.76, prog);
      const pIris = smoothstep(0.78, 0.98, prog);

      const midY = H * 0.54;
      const wallX = lerp(0.56, 0.44, pLinear);

      ctx.globalCompositeOperation = "lighter";

      for (const s of seeds) {
        const absN = Math.abs(s.norm);
        const isSpine = absN < 0.05;

        if (pIris > 0.05) {
          // Radial chalk-and-copper iris emerging at finale
          const cx = W * 0.5;
          const cy = H * 0.52;
          const angle = s.norm * Math.PI + t * 0.14 * (s.rand > 0.5 ? 1 : -1);
          const rInner = lerp(10, 26, pIris);
          const rOuter = lerp(40, Math.min(W, H) * 0.42, pIris) * (0.82 + s.rand * 0.3);
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(angle) * rInner, cy + Math.sin(angle) * rInner);
          ctx.lineTo(cx + Math.cos(angle) * rOuter, cy + Math.sin(angle) * rOuter);
          ctx.strokeStyle = `rgba(229, 154, 60, ${(0.22 * pIris * (1 - absN * 0.35)).toFixed(3)})`;
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }

        const strandAlpha = 1 - pIris * 0.72;
        if (strandAlpha > 0.04) {
          ctx.beginPath();
          const steps = 48;
          let wallDotX = 0;
          let wallDotY = 0;
          let foundWall = false;
          const myWall = wallX + s.wallOffset;

          for (let k = 0; k <= steps; k++) {
            const u = k / steps;
            const x = u * W;

            // Phase 1: Fan from right with gentle gravity droop & travelling wave
            const fanSpread = Math.pow(1 - u, 0.85) * s.norm * (H * 0.42);
            const wave =
              Math.sin(u * s.freq * 3.1 - t * s.speed + s.phase) *
              (12 * (1 - absN * 0.35)) *
              (1 - pLinear * 0.55);
            const yFan = midY + fanSpread + wave;

            // Phase 2: Tightened OLS regression spine
            const trendY = midY + (0.5 - u) * (H * 0.28);
            const yLinear =
              trendY + s.norm * (H * 0.075) + Math.sin(u * 5.2 - t * 0.9 + s.phase) * 3.5;

            // Phase 3: GBM sqrt(t) dispersion cone anchored at left-center
            const coneU = Math.max(0, (u - 0.16) / 0.84);
            const yCone =
              midY -
              coneU * (H * 0.14) +
              Math.sqrt(coneU) * s.norm * (H * 0.4) +
              Math.sin(u * 6.5 - t * 0.7 + s.phase) * 2.5;

            let y = lerp(yFan, yLinear, pLinear);
            y = lerp(y, yCone, pCone);

            if (k === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);

            if (!foundWall && u >= myWall) {
              wallDotX = x;
              wallDotY = y;
              foundWall = true;
            }
          }

          if (isSpine) {
            ctx.strokeStyle = `rgba(247, 230, 196, ${(0.88 * strandAlpha).toFixed(3)})`;
            ctx.lineWidth = 2;
          } else if (absN > 0.76) {
            ctx.strokeStyle = `rgba(229, 154, 60, ${(0.34 * strandAlpha).toFixed(3)})`;
            ctx.lineWidth = 1.15;
          } else {
            ctx.strokeStyle = `rgba(229, 154, 60, ${(0.16 * strandAlpha).toFixed(3)})`;
            ctx.lineWidth = 0.95;
          }
          ctx.stroke();

          // Ambrel ragged particle wall beads during Phase 1 -> 2
          const beadAlpha = (1 - pCone) * strandAlpha * 0.75;
          if (foundWall && beadAlpha > 0.05 && s.rand > 0.28) {
            const radius = 1.6 + s.rand2 * 2.6;
            ctx.fillStyle = `rgba(247, 230, 196, ${beadAlpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(wallDotX, wallDotY, radius, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // HUD readout overlay in top corners (real mathematical phase indicator)
      ctx.globalCompositeOperation = "source-over";
      const phase = PHASE_LABELS.find((p) => prog <= p.threshold) ?? PHASE_LABELS[3];
      ctx.fillStyle = "rgba(241, 237, 228, 0.72)";
      ctx.font = "11px 'JetBrains Mono', monospace";
      ctx.fillText(phase.label, 18, 26);

      ctx.fillStyle = "rgba(152, 164, 179, 0.78)";
      ctx.fillText(phase.sub, 18, 43);

      const pctText = `SCROLL ${(prog * 100).toFixed(0).padStart(2, "0")}%`;
      const tw = ctx.measureText(pctText).width;
      ctx.fillStyle = "#e59a3c";
      ctx.fillText(pctText, W - tw - 18, 26);
    };

    const unsubScroll = onScroll((s) => {
      targetProg = s.progress;
      if (reduced) draw(0, targetProg);
    });

    draw(0, targetProg);

    if (reduced) {
      return () => {
        unsubScroll();
      };
    }

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? false;
      },
      { threshold: 0.02 },
    );
    io.observe(host);

    const onTick = (_: number, deltaTime: number) => {
      if (!visible) return;
      const dt = Math.min(deltaTime / 1000, 0.05);
      time += dt * 1.15;
      smoothProg += (targetProg - smoothProg) * Math.min(1, dt * 7);
      draw(time, smoothProg);
    };

    gsap.ticker.add(onTick);
    return () => {
      gsap.ticker.remove(onTick);
      io.disconnect();
      unsubScroll();
    };
  }, [mode, height]);

  return (
    <div ref={hostRef} className={`relative overflow-hidden ${className}`}>
      <canvas
        ref={canvasRef}
        style={{ height: `${height}px` }}
        className="block w-full"
        role="img"
        aria-label={
          mode === "cinematic"
            ? "Scroll-driven procedural copper light-fibre visualization morphing from closed-bar tape wall to OLS trend, GBM dispersion cone, and synthesis iris"
            : "Ambient quantitative tape fibre horizon"
        }
      />
    </div>
  );
}
