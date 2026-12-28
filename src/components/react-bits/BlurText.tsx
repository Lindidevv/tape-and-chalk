"use client";

import { gsap } from "gsap";
import { useEffect, useRef } from "react";
import { ease, prefersReducedMotion } from "@/engine/env";

interface BlurTextProps {
  text: string;
  className?: string;
  delay?: number;
}

/**
 * React Bits-style word-by-word masked blur-to-sharp H1 reveal driven on GSAP's clock.
 * Keeps real accessible HTML text; renders immediately sharp under SSR and prefers-reduced-motion.
 */
export function BlurText({
  text,
  className = "",
  delay = 0.06,
}: BlurTextProps) {
  const hostRef = useRef<HTMLHeadingElement>(null);
  const words = text.split(" ");

  useEffect(() => {
    const el = hostRef.current;
    if (!el || prefersReducedMotion()) return;
    const targets = el.querySelectorAll<HTMLElement>("[data-blur-word]");
    if (!targets.length) return;

    const tween = gsap.fromTo(
      targets,
      {
        opacity: 0,
        y: 22,
        filter: "blur(10px)",
      },
      {
        opacity: 1,
        y: 0,
        filter: "blur(0px)",
        duration: 0.78,
        stagger: 0.048,
        delay,
        ease: ease.out,
        clearProps: "filter,transform",
      },
    );

    return () => {
      tween.kill();
    };
  }, [text, delay]);

  return (
    <h1 ref={hostRef} className={className} aria-label={text}>
      {words.map((word, idx) => (
        <span key={`${word}-${idx}`} aria-hidden="true">
          <span data-blur-word="" className="inline-block will-change-transform">
            {word}
          </span>
          {idx < words.length - 1 ? " " : ""}
        </span>
      ))}
    </h1>
  );
}
