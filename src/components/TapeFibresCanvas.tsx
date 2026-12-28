"use client";

import { gsap } from "gsap";
import { useEffect, useRef } from "react";
import { onScroll, prefersReducedMotion, scrollState } from "@/engine";

interface TapeFibresCanvasProps {
  mode?: "hero" | "cinematic" | "ambient";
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
 * Ambrel-inspired procedural luminous emerald & ice-cyan light-fibre canvas.
 * Runs exclusively on GSAP's single ticker + Lenis onScroll feed (zero rogue rAF loops).
 * Pauses off-screen and renders a crisp static poster frame under prefers-reduced-motion.
 */
export function TapeFibresCanvas({
  mode = "hero",
  height = 560,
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

    const strandCount = mode === "hero" ? 58 : mode === "cinematic" ? 44 : 18;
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
        freq: 1.7 + rand * 2.1,
        speed: 0.65 + rand2 * 0.85,
        phase: rand * Math.PI * 2,
        wallOffset: (rand2 - 0.5) * 0.08,
      };
    });

    const bokeh = Array.from({ length: mode === "hero" ? 18 : 0 }, (_, i) => {
      const h1 = Math.sin(i * 78.233 + 19.1) * 43758.5453;
      const r1 = h1 - Math.floor(h1);
      const h2 = Math.sin(i * 45.164 + 91.7) * 43758.5453;
      const r2 = h2 - Math.floor(h2);
      return {
        x: 0.35 + r1 * 0.65,
        y: 0.12 + r2 * 0.76,
        radius: 18 + r1 * r1 * 72,
        speed: 0.12 + r2 * 0.25,
        cyan: i % 2 === 0,
      };
    });

    const draw = (t: number, prog: number) => {
      const rect = host.getBoundingClientRect();
      const W = Math.max(300, Math.floor(rect.width));
      const H = mode === "hero" ? Math.max(420, Math.floor(rect.height)) : height;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.6);

      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = mode === "hero" ? "#05070b" : "#030509";
      ctx.fillRect(0, 0, W, H);

      if (mode === "hero") {
        // Subtle radial prism depth at right-center origin (where light fan emerges)
        const glow = ctx.createRadialGradient(
          W * 0.82,
          H * 0.46,
          10,
          W * 0.78,
          H * 0.46,
          Math.max(W, H) * 0.62,
        );
        glow.addColorStop(0, "rgba(52, 211, 153, 0.14)");
        glow.addColorStop(0.42, "rgba(56, 189, 248, 0.07)");
        glow.addColorStop(1, "rgba(5, 7, 11, 0)");
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, W, H);

        // Soft drifting bokeh discs (Ambrel depth layer)
        ctx.globalCompositeOperation = "lighter";
        const heroProg = Math.min(1, prog * 3.4);
        for (const b of bokeh) {
          const bx = ((b.x - t * 0.008 * b.speed) % 1 + 1) * W;
          const by = (b.y + Math.sin(t * b.speed + b.radius) * 0.03 - heroProg * 0.08) * H;
          const g = ctx.createRadialGradient(bx, by, 0, bx, by, b.radius);
          const col = b.cyan ? "56, 189, 248" : "52, 211, 153";
          g.addColorStop(0, `rgba(${col}, ${(0.075 * (1 - heroProg * 0.65)).toFixed(3)})`);
          g.addColorStop(1, `rgba(${col}, 0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(bx, by, b.radius, 0, Math.PI * 2);
          ctx.fill();
        }

        // 58 luminous emerald -> ice-cyan strands sweeping through 3 scroll beats:
        // Beat 1: Raw Noise Fan -> Beat 2: Signal Separation -> Beat 3: Risk Horizon Cone
        const pSignal = smoothstep(0.06, 0.34, heroProg);
        const pHorizon = smoothstep(0.36, 0.72, heroProg);
        const midY = H * (W < 640 ? 0.34 : 0.48);
        const wallX = lerp(0.58, 0.46, pSignal);

        for (const s of seeds) {
          const absN = Math.abs(s.norm);
          const isSpine = absN < 0.06;
          const isCyan = s.norm > 0;
          ctx.beginPath();

          const steps = 46;
          let dotX = 0;
          let dotY = 0;
          let hitWall = false;
          const myWall = wallX + s.wallOffset;

          for (let k = 0; k <= steps; k++) {
            const u = k / steps; // 0 left .. 1 right
            const x = u * W;
            const fromRight = 1 - u;

            // Beat 1: Raw Noise trumpet fan sweeping left from right origin
            const fanSpread = Math.pow(fromRight, 0.92) * s.norm * (H * (W < 640 ? 0.32 : 0.46));
            const droop = Math.pow(fromRight, 2.2) * (H * 0.08);
            const wave =
              Math.sin(u * s.freq * 2.8 - t * s.speed + s.phase) *
              (15 * (1 - absN * 0.35)) *
              (1 - pSignal * 0.5);
            const yFan = midY + fanSpread + droop + wave;

            // Beat 2: Signal Separation (tight linear trend spine)
            const ySignal =
              midY +
              (0.48 - u) * (H * 0.22) +
              s.norm * (H * 0.075) +
              Math.sin(u * 5.2 - t * 0.9 + s.phase) * 3.5;

            // Beat 3: Risk Horizon (sqrt(t) dispersion cone opening rightward)
            const coneU = Math.max(0, (u - 0.14) / 0.86);
            const yHorizon =
              midY -
              coneU * (H * 0.12) +
              Math.sqrt(coneU) * s.norm * (H * 0.36) +
              Math.sin(u * 6.0 - t * 0.75 + s.phase) * 2.5;

            let y = lerp(yFan, ySignal, pSignal);
            y = lerp(y, yHorizon, pHorizon);
            if (k === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);

            if (!hitWall && u >= myWall) {
              dotX = x;
              dotY = y;
              hitWall = true;
            }
          }

          if (isSpine) {
            ctx.strokeStyle = "rgba(226, 251, 244, 0.78)";
            ctx.lineWidth = 1.9;
          } else if (isCyan) {
            ctx.strokeStyle =
              absN > 0.72 ? "rgba(56, 189, 248, 0.24)" : "rgba(56, 189, 248, 0.14)";
            ctx.lineWidth = absN > 0.72 ? 1.15 : 0.9;
          } else {
            ctx.strokeStyle =
              absN > 0.72 ? "rgba(52, 211, 153, 0.28)" : "rgba(52, 211, 153, 0.15)";
            ctx.lineWidth = absN > 0.72 ? 1.15 : 0.9;
          }
          ctx.stroke();

          // Ragged glowing bead wall where strands cross the boundary
          if (hitWall && s.rand > 0.32) {
            const r = 1.4 + s.rand2 * 2.8;
            ctx.fillStyle = isCyan
              ? "rgba(186, 230, 253, 0.72)"
              : "rgba(226, 251, 244, 0.78)";
            ctx.beginPath();
            ctx.arc(dotX, dotY, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Left-side reading scrim so hero headline has effortless contrast
        ctx.globalCompositeOperation = "source-over";
        const scrim = ctx.createLinearGradient(0, 0, W * 0.75, 0);
        scrim.addColorStop(0, "rgba(5, 7, 11, 0.86)");
        scrim.addColorStop(0.55, "rgba(5, 7, 11, 0.42)");
        scrim.addColorStop(1, "rgba(5, 7, 11, 0)");
        ctx.fillStyle = scrim;
        ctx.fillRect(0, 0, W, H);
        return;
      }

      // Subtle coordinate hairlines for cinematic / ambient modes
      ctx.strokeStyle = "rgba(226, 240, 255, 0.045)";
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
              Math.sin(u * s.freq * 2.4 - t * s.speed + s.phase) *
                (5 + 6 * envelope) *
                (1 - absN * 0.4);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          const isSpine = absN < 0.08;
          ctx.strokeStyle = isSpine
            ? "rgba(226, 251, 244, 0.52)"
            : s.norm > 0
              ? "rgba(56, 189, 248, 0.18)"
              : "rgba(52, 211, 153, 0.18)";
          ctx.lineWidth = isSpine ? 1.5 : 0.9;
          ctx.stroke();
        }
        ctx.globalCompositeOperation = "source-over";
        return;
      }

      // Cinematic 4-phase morphing for /method
      const pLinear = smoothstep(0.18, 0.48, prog);
      const pCone = smoothstep(0.5, 0.76, prog);
      const pIris = smoothstep(0.78, 0.98, prog);

      const midY = H * 0.54;
      const wallX = lerp(0.56, 0.44, pLinear);

      ctx.globalCompositeOperation = "lighter";
      for (const s of seeds) {
        const absN = Math.abs(s.norm);
        const isSpine = absN < 0.05;
        const isCyan = s.norm > 0;

        if (pIris > 0.05) {
          const cx = W * 0.5;
          const cy = H * 0.52;
          const angle = s.norm * Math.PI + t * 0.14 * (s.rand > 0.5 ? 1 : -1);
          const rInner = lerp(10, 26, pIris);
          const rOuter = lerp(40, Math.min(W, H) * 0.42, pIris) * (0.82 + s.rand * 0.3);
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(angle) * rInner, cy + Math.sin(angle) * rInner);
          ctx.lineTo(cx + Math.cos(angle) * rOuter, cy + Math.sin(angle) * rOuter);
          ctx.strokeStyle = isCyan
            ? `rgba(56, 189, 248, ${(0.24 * pIris).toFixed(3)})`
            : `rgba(52, 211, 153, ${(0.26 * pIris).toFixed(3)})`;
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
            const fanSpread = Math.pow(1 - u, 0.85) * s.norm * (H * 0.42);
            const wave =
              Math.sin(u * s.freq * 3.1 - t * s.speed + s.phase) *
              (12 * (1 - absN * 0.35)) *
              (1 - pLinear * 0.55);
            const yFan = midY + fanSpread + wave;

            const trendY = midY + (0.5 - u) * (H * 0.28);
            const yLinear =
              trendY + s.norm * (H * 0.075) + Math.sin(u * 5.2 - t * 0.9 + s.phase) * 3.5;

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
            ctx.strokeStyle = `rgba(226, 251, 244, ${(0.88 * strandAlpha).toFixed(3)})`;
            ctx.lineWidth = 2;
          } else if (isCyan) {
            ctx.strokeStyle = `rgba(56, 189, 248, ${(0.24 * strandAlpha).toFixed(3)})`;
            ctx.lineWidth = 1.05;
          } else {
            ctx.strokeStyle = `rgba(52, 211, 153, ${(0.24 * strandAlpha).toFixed(3)})`;
            ctx.lineWidth = 1.05;
          }
          ctx.stroke();

          const beadAlpha = (1 - pCone) * strandAlpha * 0.78;
          if (foundWall && beadAlpha > 0.05 && s.rand > 0.28) {
            const radius = 1.6 + s.rand2 * 2.6;
            ctx.fillStyle = `rgba(226, 251, 244, ${beadAlpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(wallDotX, wallDotY, radius, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      ctx.globalCompositeOperation = "source-over";
      const phase = PHASE_LABELS.find((p) => prog <= p.threshold) ?? PHASE_LABELS[3];
      ctx.fillStyle = "rgba(243, 247, 251, 0.85)";
      ctx.font = "11px 'JetBrains Mono', monospace";
      ctx.fillText(phase.label, 18, 26);

      ctx.fillStyle = "rgba(148, 163, 184, 0.85)";
      ctx.fillText(phase.sub, 18, 43);

      const pctText = `SCROLL ${(prog * 100).toFixed(0).padStart(2, "0")}%`;
      const tw = ctx.measureText(pctText).width;
      ctx.fillStyle = "#34d399";
      ctx.fillText(pctText, W - tw - 18, 26);
    };

    if (reduced) {
      // Static poster frame under prefers-reduced-motion (never morphs on scroll)
      draw(0, 0);
      return;
    }

    const unsubScroll = onScroll((s) => {
      targetProg = s.progress;
    });

    draw(0, targetProg);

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
        style={mode === "hero" ? { height: "100%", width: "100%" } : { height: `${height}px` }}
        className="block w-full"
        role="img"
        aria-label={
          mode === "hero"
            ? "Luminous emerald and cyan light-fibre market wave morphing smoothly into a clean signal trajectory on scroll"
            : mode === "cinematic"
              ? "Scroll-driven procedural emerald and cyan light-fibre visualization morphing through four quantitative stages"
              : "Ambient quantitative tape fibre horizon"
        }
      />
    </div>
  );
}
