"use client";

import type { MouseEvent } from "react";
import { Moon, Sun } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * The sun/moon button that switches between light and dark mode.
 *
 * Clicking it adds or removes the `dark` class on <html> (that's what switches
 * the colours in globals.css) and remembers the choice in localStorage, so it
 * sticks on the next visit. BootScript reads that saved choice when the page loads.
 *
 * The new theme spreads out in a circle from the button (a View Transition: the
 * browser shows the old page and reveals the new one over it). Browsers without
 * View Transitions, and people who asked their device for reduced motion, get
 * the instant switch.
 */
export function ThemeToggle({ label }: { label: string }) {
  function switchTheme() {
    const isDarkNow = document.documentElement.classList.toggle("dark");

    try {
      localStorage.setItem("theme", isDarkNow ? "dark" : "light");
    } catch {
      // Storage can be blocked (some private-browsing modes). The theme still
      // changes for this visit, it just won't be remembered.
    }
  }

  function toggleTheme(event: MouseEvent<HTMLButtonElement>) {
    const html = document.documentElement;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduceMotion) return switchTheme();

    // The circle starts at the middle of the button and grows until it covers the farthest corner.
    const button = event.currentTarget.getBoundingClientRect();
    const x = button.left + button.width / 2;
    const y = button.top + button.height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

    // The class turns off the browser's default cross-fade for this transition only (globals.css).
    html.classList.add("theme-switching");
    const transition = document.startViewTransition(switchTheme);
    transition.ready
      .then(() => {
        html.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
          { duration: 550, easing: "cubic-bezier(0.16, 1, 0.3, 1)", pseudoElement: "::view-transition-new(root)" }
        );
      })
      .catch(() => {
        // The browser skipped the animation (e.g. another one started): the theme still switched.
      });
    const cleanUp = () => html.classList.remove("theme-switching");
    transition.finished.then(cleanUp, cleanUp);
  }

  return (
    <Button
      variant="ghost"
      size="icon-lg"
      className="size-11"
      aria-label={label}
      title={label}
      onClick={toggleTheme}
      data-testid="theme-toggle"
    >
      {/*
        Both icons are always rendered and CSS decides which one shows (moon in
        light mode, sun in dark mode). Doing it in CSS means the server and the
        browser render the same HTML, whatever theme the visitor uses.
      */}
      {/* The icon that appears spins in (display: none to shown restarts its animation). */}
      <Moon className="dark:hidden motion-safe:animate-in motion-safe:spin-in-90 motion-safe:zoom-in-50 motion-safe:duration-500" />
      <Sun className="hidden dark:block motion-safe:animate-in motion-safe:spin-in-90 motion-safe:zoom-in-50 motion-safe:duration-500" />
    </Button>
  );
}
