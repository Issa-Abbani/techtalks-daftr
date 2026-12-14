"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/** How far a card must be dragged to run its action when let go. */
const TRIGGER_PX = 88;
/** Movement before a drag counts as a swipe, so taps and scrolling are left alone. */
const START_PX = 12;

type SwipeAction = { label: string; icon: ReactNode; className: string; onAction: () => void };

type SwipeCardProps = {
  /** Swiping toward the end of the line (right in English, left in Arabic). */
  toEnd: SwipeAction;
  /** Swiping toward the start of the line (left in English, right in Arabic). */
  toStart: SwipeAction;
  className?: string;
  children: ReactNode;
};

/**
 * A list card that can be swiped sideways on touch screens, like in phone mail apps: the card
 * follows the finger, the action behind it shows through, and letting go past the mark runs it
 * (with a tiny buzz where phones support it). Letting go sooner slides the card back. Up and down
 * still scrolls, and a swipe never counts as a tap on the card.
 *
 * It's a shortcut only: the same actions are buttons on the card, for everyone and everything else.
 */
export function SwipeCard({ toEnd, toStart, className, children }: SwipeCardProps) {
  const start = useRef<{ x: number; y: number; swiping: boolean } | null>(null);
  const swiped = useRef(false);
  // Where the finger is now and which way counts as "toward the end", for when it lifts: state
  // may not have caught up with the last move yet.
  const moved = useRef({ dx: 0, direction: 1 });
  const card = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  // 1 when moving right goes toward the end of the line (English, French), -1 in Arabic. Read as a swipe starts.
  const [direction, setDirection] = useState(1);

  // Once a drag is a swipe, keep it: without this the browser claims the gesture for itself and
  // cancels ours. A listener that isn't "passive", because only those may say so (React's are).
  useEffect(() => {
    const element = card.current;
    if (!element) return;
    const keepSwipe = (event: TouchEvent) => {
      if (start.current?.swiping && event.cancelable) event.preventDefault();
    };
    element.addEventListener("touchmove", keepSwipe, { passive: false });
    return () => element.removeEventListener("touchmove", keepSwipe);
  }, []);

  function handleMove(event: React.PointerEvent) {
    if (!start.current || event.pointerType !== "touch") return;
    const dx = event.clientX - start.current.x;
    const dy = event.clientY - start.current.y;
    if (!start.current.swiping) {
      if (Math.abs(dy) > START_PX) return (start.current = null); // scrolling
      if (Math.abs(dx) < START_PX) return;
      start.current.swiping = true;
      moved.current.direction = getComputedStyle(event.currentTarget).direction === "rtl" ? -1 : 1;
      setDirection(moved.current.direction);
      setDragging(true);
      card.current?.setPointerCapture(event.pointerId);
    }
    const past = Math.abs(dx) >= TRIGGER_PX;
    if (past !== Math.abs(moved.current.dx) >= TRIGGER_PX) navigator.vibrate?.(10);
    moved.current.dx = dx;
    setOffset(dx);
  }

  function handleEnd() {
    if (start.current?.swiping) {
      swiped.current = true;
      const toward = moved.current.dx * moved.current.direction;
      if (toward >= TRIGGER_PX) toEnd.onAction();
      else if (toward <= -TRIGGER_PX) toStart.onAction();
      // The tap that ends a swipe isn't a tap on the card.
      setTimeout(() => (swiped.current = false), 50);
    }
    start.current = null;
    moved.current.dx = 0;
    setDragging(false);
    setOffset(0);
  }

  const action = offset * direction > 0 ? toEnd : toStart;
  return (
    <div className={cn("relative overflow-hidden", className)}>
      {/* What the swipe does, showing through behind the card as it moves. */}
      <div
        aria-hidden
        className={cn(
          "absolute inset-0 flex items-center px-6 text-base font-semibold",
          offset === 0 && "invisible",
          offset > 0 ? "justify-start" : "justify-end",
          action.className
        )}
      >
        <span className="inline-flex items-center gap-2">
          {action.icon}
          {action.label}
        </span>
      </div>
      <div
        ref={card}
        onPointerDown={(event) => {
          if (event.pointerType === "touch") start.current = { x: event.clientX, y: event.clientY, swiping: false };
        }}
        onPointerMove={handleMove}
        onPointerUp={handleEnd}
        onPointerCancel={handleEnd}
        onClickCapture={(event) => {
          if (!swiped.current) return;
          event.preventDefault();
          event.stopPropagation();
        }}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined, touchAction: "pan-y" }}
        className={cn("relative bg-surface", !dragging && "transition-transform duration-200 ease-out")}
      >
        {children}
      </div>
    </div>
  );
}
