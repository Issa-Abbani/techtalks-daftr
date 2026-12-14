"use client";

import { useEffect, useState, type ReactNode } from "react";

/** Scrolling less than this many pixels changes nothing, so a resting thumb doesn't make it flicker. */
const MIN_SCROLL = 8;

/**
 * The phone's top bar: slides away while you read down the page, and comes back as soon as you
 * scroll up, reach the top, or move into it with the keyboard. (From 1024px the side rail is
 * there instead, so this hides itself.)
 */
export function HidingHeader({ className, children }: { className: string; children: ReactNode }) {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let last = window.scrollY;
    function handleScroll() {
      const now = Math.max(0, window.scrollY); // iPhones bounce above the top
      if (Math.abs(now - last) < MIN_SCROLL && now > 0) return;
      setHidden(now > last && now > 56);
      last = now;
    }
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <header
      data-hidden={hidden ? "" : undefined}
      onFocus={() => setHidden(false)}
      className={`sticky top-0 z-20 motion-safe:transition-transform motion-safe:duration-200 data-hidden:-translate-y-full lg:hidden ${className}`}
    >
      {children}
    </header>
  );
}
