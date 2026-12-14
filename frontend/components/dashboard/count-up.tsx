"use client";

import { useEffect, useRef, useState } from "react";

import { formatMoney } from "@/lib/format";

type CountUpProps = {
  value: number;
  /** "money" shows "$1,284"; "number" a plain count. */
  format: "money" | "number";
  className?: string;
};

const DURATION_MS = 900;

/** Eases out: quick at first, settling gently on the final number. */
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * A dashboard headline number that counts up from 0 when the page opens. The server sends the
 * final number, so it's right without JavaScript; globals.css hides it until counting starts, so
 * the final number doesn't flash first. With reduced motion it simply shows the number.
 */
export function CountUp({ value, format, className }: CountUpProps) {
  const text = (n: number) => (format === "money" ? formatMoney(n) : String(Math.round(n)));
  const [shown, setShown] = useState(value);
  const [counting, setCounting] = useState(false);
  const frame = useRef(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / DURATION_MS);
      setShown(value * easeOut(progress));
      if (progress < 1) frame.current = requestAnimationFrame(step);
    };
    // Start from 0 on the next frame (an animation-frame callback, not the effect itself).
    frame.current = requestAnimationFrame((now) => {
      setCounting(true);
      step(now);
    });
    return () => cancelAnimationFrame(frame.current);
  }, [value]);

  return (
    <span data-count-up="" data-counting={counting ? "" : undefined} className={className}>
      {text(shown)}
    </span>
  );
}
