import { gsap } from "gsap";
import { ease, setTransition } from "@/engine";

export function setupMotion() {
  // Signature Tape-Shutter page transition:
  // Obsidian panel with a 1px copper chalk rule sweeps vertically with an expo tick-and-settle curve.
  setTransition({
    leave: (curtain) => {
      const panel = curtain.querySelector<HTMLElement>(".curtain__panel");
      const rule = curtain.querySelector<HTMLElement>(".curtain__rule");
      const tl = gsap.timeline();
      tl.set(curtain, { autoAlpha: 1 });
      if (panel) {
        tl.fromTo(
          panel,
          { yPercent: 100 },
          { yPercent: 0, duration: 0.42, ease: ease.inOut },
          0,
        );
      }
      if (rule) {
        tl.fromTo(
          rule,
          { scaleX: 0, opacity: 1 },
          { scaleX: 1, duration: 0.34, ease: ease.out },
          0.1,
        );
      }
      return tl;
    },
    enter: (curtain) => {
      const panel = curtain.querySelector<HTMLElement>(".curtain__panel");
      const rule = curtain.querySelector<HTMLElement>(".curtain__rule");
      const tl = gsap.timeline();
      if (rule) {
        tl.to(rule, { opacity: 0, duration: 0.18, ease: ease.soft }, 0);
      }
      if (panel) {
        tl.to(
          panel,
          { yPercent: -100, duration: 0.48, ease: ease.inOut },
          0.04,
        );
      }
      tl.set(curtain, { autoAlpha: 0 });
      return tl;
    },
  });
}
