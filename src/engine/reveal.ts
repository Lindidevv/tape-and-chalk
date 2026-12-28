import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ease, prefersReducedMotion } from "./env";

gsap.registerPlugin(ScrollTrigger);

function blockTween(el: HTMLElement, isIntro: boolean) {
  const kind = el.dataset.reveal || "up";
  const delay = parseFloat(el.dataset.delay || "0");
  const from: gsap.TweenVars =
    kind === "fade"
      ? { autoAlpha: 0 }
      : kind === "clip"
        ? { clipPath: "inset(0% 0% 100% 0%)", autoAlpha: 1 }
        : kind === "scale"
          ? { scale: 0.97, autoAlpha: 0 }
          : { y: 24, autoAlpha: 0 };

  const to: gsap.TweenVars =
    kind === "clip"
      ? { clipPath: "inset(0% 0% 0% 0%)" }
      : kind === "scale"
        ? { scale: 1 }
        : { y: 0 };

  gsap.set(el, { visibility: "visible" });
  return gsap.fromTo(el, from, {
    ...to,
    autoAlpha: 1,
    duration: kind === "fade" ? 0.65 : 0.85,
    ease: ease.out,
    delay,
    paused: isIntro,
    clearProps: kind === "up" || kind === "scale" ? "transform" : undefined,
    scrollTrigger: isIntro
      ? undefined
      : { trigger: el, start: "top 97%", once: true },
  });
}

export function initReveals(root: ParentNode = document) {
  const intro = gsap.timeline({ paused: true });
  if (prefersReducedMotion()) {
    root.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el) => {
      el.style.visibility = "visible";
    });
    return intro;
  }

  root.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el) => {
    const isIntro = el.hasAttribute("data-intro");
    const tween = blockTween(el, isIntro);
    if (isIntro) intro.add(() => { tween.play(); }, 0);
  });

  return intro;
}
