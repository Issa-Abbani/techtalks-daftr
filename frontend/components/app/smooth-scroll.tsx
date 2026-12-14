"use client";

import { useEffect } from "react";
import Lenis from "lenis";

/**
 * Smooth, gliding scrolling for the signed-in app (Lenis): the mouse wheel and trackpad ease the
 * page to a stop instead of jumping line by line. Phones keep their own touch scrolling, which
 * already glides. Off for people who asked their device for reduced motion.
 *
 * Lists and dialogs that scroll inside the page scroll natively (allowNestedScroll). While a
 * dialog or dropdown list is open, Radix locks the page (data-scroll-locked on <body>), so the
 * wheel is left alone and the page behind doesn't move.
 */
export function SmoothScroll() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const lenis = new Lenis({
      autoRaf: true,
      lerp: 0.09,
      anchors: true,
      allowNestedScroll: true,
      stopInertiaOnNavigate: true,
      virtualScroll: () => !document.body.hasAttribute("data-scroll-locked"),
    });
    return () => lenis.destroy();
  }, []);
  return null;
}
