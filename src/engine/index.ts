import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { prefersReducedMotion } from "./env";
import { initMagnetic } from "./interactions";
import { initReveals } from "./reveal";
import { initScroll, resetScroll, startScroll, stopScroll } from "./scroll";
import { playEnter, playLeave } from "./transition";

export { onScroll, scrollState, scrollToTarget, stopScroll, startScroll } from "./scroll";
export { setTransition } from "./transition";
export { ease, isTouch, isMobile, prefersReducedMotion } from "./env";

export type PageFn = (page: { intro: gsap.core.Timeline; path: string }) => void | (() => void);

const pageFns = new Set<PageFn>();
const cleanups: (() => void)[] = [];
let ctx: gsap.Context | null = null;
let intro: gsap.core.Timeline | null = null;
let ready = false;
let booted = false;

export function onPage(fn: PageFn) {
  pageFns.add(fn);
  if (ready && intro) runPageFn(fn);
  return () => {
    pageFns.delete(fn);
  };
}

function runPageFn(fn: PageFn) {
  if (!ctx || !intro) return;
  ctx.add(() => {
    const c = fn({ intro: intro!, path: window.location.pathname });
    if (typeof c === "function") cleanups.push(c);
  });
}

export function syncFlags() {
  const h = document.documentElement.classList;
  h.add("js", "is-booted", "is-loaded");
  h.toggle("motion", !prefersReducedMotion());
}

function initPage() {
  syncFlags();
  ctx = gsap.context(() => {
    intro = initReveals(document);
    const magCleanups = initMagnetic(document);
    cleanups.push(...magCleanups);
  });
  ready = true;
  pageFns.forEach(runPageFn);
  gsap.delayedCall(0.05, () => ScrollTrigger.refresh());
}

export async function boot(setup?: () => void) {
  if (booted || typeof window === "undefined") return;
  booted = true;
  syncFlags();
  initScroll();
  setup?.();
  initPage();
  intro?.play();
}

export async function leave() {
  stopScroll();
  await playLeave();
}

export function cleanup() {
  if (!ready) return;
  ready = false;
  cleanups.splice(0).forEach((c) => c());
  ctx?.revert();
  ctx = null;
}

export async function enter({ transition = true, scrollTop = true } = {}) {
  if (!booted) return;
  cleanup();
  if (scrollTop) resetScroll();
  initPage();
  if (transition) await playEnter();
  startScroll();
  intro?.play();
}
