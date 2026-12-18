"use client";

import { useSyncExternalStore } from "react";

import type { Dictionary } from "@/lib/i18n";
import { fill } from "@/lib/format";

const noChanges = () => () => {};

function partOfDay() {
  const hour = new Date().getHours();
  return hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 17 ? "afternoon" : "evening";
}

/**
 * "Good morning, Rana", by the clock on this device (the built page doesn't know the time, so it says Hello).
 * Just "Good morning" for someone who hasn't set their name yet.
 */
export function Greeting({ name, strings }: { name: string | null; strings: Dictionary["dashboard"]["greeting"] }) {
  const part = useSyncExternalStore(noChanges, partOfDay, () => "hello" as const);
  return <p className="text-lg font-medium text-primary">{name ? fill(strings[part], { name }) : strings.plain[part]}</p>;
}
