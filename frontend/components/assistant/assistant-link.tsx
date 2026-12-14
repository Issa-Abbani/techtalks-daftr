"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";

import { rememberedAssistantStatus } from "@/lib/assistant-api";
import { USE_SAMPLE_DATA } from "@/lib/data-source";
import { useMe } from "@/lib/me";

/**
 * "Ask the assistant", next to the dashboard's heading, for people whose role includes it.
 * Hidden when the assistant isn't available to them (no API key, plan, switched off).
 */
export function AssistantLink({ href, label }: { href: string; label: string }) {
  const me = useMe(!USE_SAMPLE_DATA);
  const [available, setAvailable] = useState(USE_SAMPLE_DATA);
  const allowed = USE_SAMPLE_DATA || Boolean(me?.permissions.includes("assistant.use"));

  useEffect(() => {
    if (USE_SAMPLE_DATA || !allowed) return;
    let stale = false;
    rememberedAssistantStatus()
      .then((status) => {
        if (!stale) setAvailable(status.state === "available");
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [allowed]);

  if (!allowed || !available) return null;
  return (
    <Link
      href={href}
      className="inline-flex min-h-11 items-center gap-2 self-start rounded-[8px] border border-primary px-4 text-sm font-semibold text-primary hover:bg-primary-soft"
    >
      <Sparkles className="size-4" aria-hidden />
      {label}
    </Link>
  );
}
