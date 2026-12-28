"use client";

import { gsap } from "gsap";
import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/engine/env";

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789·/%";

interface DecryptedTextProps {
  text: string;
  className?: string;
  durationMs?: number;
}

/**
 * React Bits-inspired character resolve animation driven on GSAP's single ticker.
 * Resolves left-to-right cleanly on text updates; instant final state under prefers-reduced-motion.
 */
export function DecryptedText({
  text,
  className,
  durationMs = 380,
}: DecryptedTextProps) {
  const [rendered, setRendered] = useState(text);
  const prevText = useRef(text);

  useEffect(() => {
    if (prevText.current === text) return;
    prevText.current = text;

    if (prefersReducedMotion()) {
      setRendered(text);
      return;
    }

    const start = performance.now();
    const target = text;

    const tick = () => {
      const elapsed = performance.now() - start;
      const progress = Math.min(1, elapsed / durationMs);
      if (progress >= 1) {
        setRendered(target);
        gsap.ticker.remove(tick);
        return;
      }

      const settledCount = Math.floor(progress * target.length);
      let out = "";
      for (let i = 0; i < target.length; i++) {
        const ch = target[i];
        if (i < settledCount || ch === " " || ch === "/" || ch === "-") {
          out += ch;
        } else {
          const idx = Math.floor((elapsed * 0.04 + i * 7) % GLYPHS.length);
          out += GLYPHS[idx];
        }
      }
      setRendered(out);
    };

    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
    };
  }, [text, durationMs]);

  return (
    <span className={className} aria-label={text}>
      {rendered}
    </span>
  );
}
