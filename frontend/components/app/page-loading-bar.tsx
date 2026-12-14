"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

/** If a page never arrives (a link that didn't navigate after all), the bar gives up after this long. */
const GIVE_UP_MS = 10_000;

type Phase = "idle" | "loading" | "done";

/**
 * The thin bar across the top of the screen while the next page loads, on every page of the site.
 * It starts when a link to another page is clicked, creeps along while waiting, and fills up and
 * fades once the new address is showing (globals.css, "Loading"). Links that open a new tab, a
 * download, or a spot on the same page don't start it. Decorative: screen readers announce the
 * new page themselves.
 */
export function PageLoadingBar() {
  const pathname = usePathname();
  const [phase, setPhase] = useState<Phase>("idle");
  // Bumped on every start, so a restarted bar plays its animation from the beginning.
  const [run, setRun] = useState(0);

  // The page changed: finish the bar. (Adjusting state while rendering, React's pattern for
  // "when a value changes", rather than an effect.)
  const [shownPath, setShownPath] = useState(pathname);
  if (pathname !== shownPath) {
    setShownPath(pathname);
    if (phase === "loading") setPhase("done");
  }

  useEffect(() => {
    // Listens before the link's own handler (capture), so links that navigate in code, like the
    // language menu's, start it too.
    function start(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download")) return;
      const to = new URL(link.href, window.location.href);
      if (to.origin !== window.location.origin || to.pathname === window.location.pathname) return;
      setRun((current) => current + 1);
      setPhase("loading");
    }
    document.addEventListener("click", start, true);
    return () => document.removeEventListener("click", start, true);
  }, []);

  useEffect(() => {
    if (phase !== "loading") return;
    const timer = setTimeout(() => setPhase("idle"), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [phase, run]);

  if (phase === "idle") return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5">
      <div
        key={run}
        data-testid="page-loading-bar"
        data-done={phase === "done" ? "" : undefined}
        onTransitionEnd={() => setPhase((current) => (current === "done" ? "idle" : current))}
        className="page-loading-bar h-full w-full bg-primary"
      />
    </div>
  );
}
