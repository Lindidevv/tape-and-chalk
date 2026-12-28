"use client";

interface ShinyTextProps {
  text: string;
  className?: string;
}

/**
 * React Bits-style metallic light sweep over live badge or accent text.
 * Automatically disables sweep under prefers-reduced-motion via globals.css.
 */
export function ShinyText({ text, className = "" }: ShinyTextProps) {
  return <span className={`shiny-text ${className}`}>{text}</span>;
}
