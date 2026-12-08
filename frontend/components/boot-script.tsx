"use client";

import { useServerInsertedHTML } from "next/navigation";
import { useRef } from "react";

import { BOOT_SCRIPT } from "@/lib/boot-script";

/**
 * Puts the boot script (lib/boot-script.ts) into the server-rendered HTML, so the browser runs it
 * straight away, before anything is painted.
 *
 * Why not a plain <script> tag? React warns about <script> tags rendered by
 * components, and `next/script` runs too late to prevent the flash.
 * `useServerInsertedHTML` is the approach the Next.js docs recommend
 * (guide: "Preventing flash before hydration").
 */
export function BootScript() {
  // Next.js can call the callback more than once while rendering; only insert the script the first time.
  const alreadyInserted = useRef(false);

  useServerInsertedHTML(() => {
    if (alreadyInserted.current) return null;
    alreadyInserted.current = true;
    return <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />;
  });

  return null;
}
