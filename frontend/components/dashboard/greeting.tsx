"use client";

import { useSyncExternalStore } from "react";

import type { Dictionary } from "@/lib/i18n";
import { fill } from "@/lib/format";

const noChanges = () => () => {};

function partOfDay() {
  const hour = new Date().getHours();
  return hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 17 ? "afternoon" : "evening";
}

/** "Good morning, Rana", by the clock on this device (the built page doesn't know the time, so it says Hello). */
export function Greeting({ name, strings }: { name: string; strings: Dictionary["dashboard"]["greeting"] }) {
  const part = useSyncExternalStore(noChanges, partOfDay, () => "hello" as const);
  return <p className="text-lg font-medium text-primary">{fill(strings[part], { name })}</p>;
}
