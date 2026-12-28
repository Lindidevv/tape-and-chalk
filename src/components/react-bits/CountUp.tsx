"use client";

import { gsap } from "gsap";
import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/engine/env";

interface CountUpProps {
  value: number;
  format: (n: number) => string;
  className?: string;
  duration?: number;
}

/**
 * React Bits-inspired tabular numeric counter driven by GSAP's single clock.
 * Renders final value immediately on SSR/first paint and eases smoothly on value transitions.
 */
export function CountUp({ value, format, className, duration = 0.55 }: CountUpProps) {
  const [display, setDisplay] = useState(() => format(value));
  const currentRef = useRef({ v: value });
  const mountedRef = useRef(false);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      currentRef.current.v = value;
      setDisplay(format(value));
      return;
    }

    if (prefersReducedMotion() || !Number.isFinite(value)) {
      currentRef.current.v = value;
      setDisplay(format(value));
      return;
    }

    const tween = gsap.to(currentRef.current, {
      v: value,
      duration,
      ease: "expo.out",
      onUpdate: () => setDisplay(format(currentRef.current.v)),
      onComplete: () => {
        currentRef.current.v = value;
        setDisplay(format(value));
      },
    });

    return () => {
      tween.kill();
    };
  }, [value, format, duration]);

  return <span className={className}>{display}</span>;
}
