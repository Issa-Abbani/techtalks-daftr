"use client"; // Error pages must be client components: they catch errors while the page runs.

import { ErrorView } from "@/components/app/error-views";

/**
 * Shown when an app page (dashboard, products, settings, ...) crashes. It replaces only the
 * page, so the navbar stays and the owner can go somewhere else.
 */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorView error={error} retry={retry} inApp />;
}
