"use client";

import { useEffect, useRef } from "react";

/** The longest a page turn waits for the next page before showing whatever is there. */
const TURN_TIMEOUT_MS = 1500;

/**
 * Turning the page of a list (Previous / Next) with a slide: the page on screen slides out the
 * way you're reading and the next one slides in from the other side (reversed for Previous, and
 * mirrored in Arabic). A View Transition, like the theme toggle's: the browser keeps a picture of
 * the old list, the list changes page, and once `shownPage` says the new page is on screen it
 * animates between the two (globals.css, "Turning a list's page"). Only the element with the
 * `page-list` class moves; the rest of the page simply updates.
 *
 * `shownPage` is the page the list shows now (after it has loaded). Returns `turnTo(next, show)`:
 * `show` changes the page, e.g. setPage. Browsers without View Transitions, and people who asked
 * their device for reduced motion, just get the new page.
 */
export function usePageTurn(shownPage: number) {
  const waiting = useRef<{ page: number; done: () => void } | null>(null);
  // Counts turns, so a finished one doesn't clear the direction of a newer one still running.
  const turns = useRef(0);

  // The list has drawn the page that was asked for: let the animation start.
  useEffect(() => {
    if (waiting.current?.page === shownPage) {
      waiting.current.done();
      waiting.current = null;
    }
  }, [shownPage]);

  return function turnTo(next: number, show: (page: number) => void) {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (next === shownPage || !document.startViewTransition || reduceMotion) {
      show(next);
      return;
    }

    const html = document.documentElement;
    const turn = ++turns.current;
    html.dataset.pageTurn = next > shownPage ? "forward" : "back";
    const nextPageShown = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, TURN_TIMEOUT_MS); // never leave the list frozen
      waiting.current = {
        page: next,
        done: () => {
          clearTimeout(timer);
          resolve();
        },
      };
    });
    const transition = document.startViewTransition(() => {
      show(next);
      return nextPageShown;
    });
    const cleanUp = () => {
      if (turn === turns.current) delete html.dataset.pageTurn;
    };
    transition.finished.then(cleanUp, cleanUp);
  };
}
