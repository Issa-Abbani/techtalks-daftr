"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";

import { mainButtonClass } from "@/components/app/button-styles";
import { Button } from "@/components/ui/button";
import { logOut } from "@/lib/api";
import type { Locale } from "@/lib/i18n-config";
import { loginPath } from "@/lib/routes";
import { cn } from "@/lib/utils";

/** Ends the session (on the backend and in this browser) and opens the log in page. */
export function LogOutButton({ lang, label }: { lang: Locale; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function handleClick() {
    setBusy(true);
    await logOut();
    router.replace(loginPath(lang));
  }

  return (
    <Button type="button" variant="outline" onClick={handleClick} disabled={busy} className={cn(mainButtonClass, "self-start")}>
      <LogOut className="size-5" aria-hidden />
      {label}
    </Button>
  );
}
