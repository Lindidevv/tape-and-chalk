"use client";

import { gsap } from "gsap";
import { useEffect, useRef } from "react";
import { ease, prefersReducedMotion } from "@/engine/env";

interface BlurTextProps {
  text: string;
  className?: string;
  delay?: number;
  as?: "h1" | "h2" | "h3" | "p" | "span";
}

/**
 * React Bits-style word-by-word masked blur-to-sharp entrance driven on GSAP's clock.
 * Keeps real accessible HTML text; renders immediately sharp under SSR and prefers-reduced-motion.
 */
export function BlurText({
  text,
  className = "",
  delay = 0.06,
  as: Tag = "h1",
}: BlurTextProps) {
  const hostRef = useRef<HTMLElement>(null);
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
    <Tag ref={hostRef as never} className={className} aria-label={text}>
      {words.map((word, idx) => (
        <span
          key={`${word}-${idx}`}
          data-blur-word=""
          className="inline-block will-change-transform"
          aria-hidden="true"
        >
          {word}
          {idx < words.length - 1 ? "\u00A0" : ""}
        </span>
      ))}
    </Tag>
  );
}
