"use client";

import { useEffect, useState } from "react";

import { api } from "@/lib/api";
import type { BusinessStatus } from "@/lib/applications-api";
import { onSessionChange } from "@/lib/session";

/*
 * Who is signed in, their business and what they may do: GET /api/organizations/me.
 * Fetched once per session and shared by every screen that asks.
 */

export type Me = {
  organization: {
    id: string;
    name: string;
    slug: string;
    currency: "USD" | "LBP";
    /** Today's plan: the paid plan, or Starter once its paid-until date has passed. */
    plan: "starter" | "business" | "plus";
    /** The plan last paid for, and its last paid day (null: no end date). */
    paidPlan: "starter" | "business" | "plus";
    paidUntil: string | null;
    createdAt: string;
    /** Only an approved business can use the app; the others are sent to /apply. */
    status: BusinessStatus;
    suspendedReason: string | null;
    /** What the business says about itself, or null. */
    description: string | null;
    /** Its brand colour as hex ("#0b6b63"), or null for the default. */
    brandColor: string | null;
  };
  profile: {
    id: string;
    email: string;
    /** The name they go by, or null until they set one in Settings > Your profile. */
    name: string | null;
    role: "owner" | "member";
    roleId: string | null;
    roleName: string | null;
  };
  permissions: string[];
};

let cached: Promise<Me> | null = null;
// Screens showing the answer, told to load it again after a change (a new business name).
const listeners = new Set<() => void>();

// A new log in may be someone else.
if (typeof window !== "undefined") {
  onSessionChange(() => {
    cached = null;
  });
}

export function getMe(): Promise<Me> {
  cached ??= api<Me>("/api/organizations/me").catch((error) => {
    cached = null;
    throw error;
  });
  return cached;
}

/** Forgets the cached answer, e.g. after the business is renamed, and has the screens showing it load it again. */
export function forgetMe() {
  cached = null;
  listeners.forEach((listener) => listener());
}

/** Only the owner sees and sets what products cost the shop. */
export function canSeeCosts(me: Me) {
  return me.profile.role === "owner";
}

/** Whether they may invite people, change roles and remove people (the owner has every permission). */
export function canManageTeam(me: Me) {
  return me.permissions.includes("members.manage");
}

/** The signed-in user's details, or null until they've loaded (or when `enabled` is false). Kept up to date after forgetMe. */
export function useMe(enabled = true): Me | null {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let stale = false;
    const load = () => {
      getMe()
        .then((result) => {
          if (!stale) setMe(result);
        })
        .catch(() => {});
    };
    load();
    listeners.add(load);
    return () => {
      stale = true;
      listeners.delete(load);
    };
  }, [enabled]);
  return me;
}
