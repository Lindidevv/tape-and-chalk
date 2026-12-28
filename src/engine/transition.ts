import { gsap } from "gsap";
import { ease, prefersReducedMotion } from "./env";

export type Transition = {
  leave: (curtain: HTMLElement) => Promise<unknown> | gsap.core.Animation;
  enter: (curtain: HTMLElement) => Promise<unknown> | gsap.core.Animation;
};

let current: Transition = {
  leave: (c) =>
    gsap
      .timeline()
      .set(c, { autoAlpha: 1 })
      .fromTo(
        c.querySelector(".curtain__panel"),
        { yPercent: 100 },
        { yPercent: 0, duration: 0.48, ease: ease.inOut },
      ),
  enter: (c) =>
    gsap
      .timeline()
      .to(c.querySelector(".curtain__panel"), {
        yPercent: -100,
        duration: 0.56,
        ease: ease.inOut,
      })
      .set(c, { autoAlpha: 0 }),
};

const reduced: Transition = {
  leave: (c) =>
    gsap.timeline().set(c, { autoAlpha: 1 }).fromTo(c, { opacity: 0 }, { opacity: 1, duration: 0.14 }),
  enter: (c) => gsap.to(c, { autoAlpha: 0, duration: 0.14 }),
};

export const setTransition = (t: Transition) => {
  current = t;
};

const pick = () => (prefersReducedMotion() ? reduced : current);
const getCurtain = () => document.getElementById("curtain");

export async function playLeave() {
  const c = getCurtain();
  if (!c) return;
  await Promise.resolve(pick().leave(c));
}

export async function playEnter() {
  const c = getCurtain();
  if (!c) return;
  await Promise.resolve(pick().enter(c));
}
