"use client";

import { useCallback, useRef } from "react";
import type { ReactNode } from "react";

interface SpotlightSurfaceProps {
  children: ReactNode;
  className?: string;
}

/**
 * React Bits-inspired subtle pointer-tracked copper-chalk radial sheen on dark cards.
 * Pure CSS custom properties, disabled automatically on coarse touch pointers and reduced motion.
 */
export function SpotlightSurface({ children, className = "" }: SpotlightSurfaceProps) {
  const ref = useRef<HTMLDivElement>(null);

  const handleMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || e.pointerType === "touch") return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--spot-x", `${e.clientX - rect.left}px`);
    el.style.setProperty("--spot-y", `${e.clientY - rect.top}px`);
  }, []);

  return (
    <div
      ref={ref}
      onPointerMove={handleMove}
      className={`spotlight-surface ${className}`}
    >
      {children}
    </div>
  );
}
