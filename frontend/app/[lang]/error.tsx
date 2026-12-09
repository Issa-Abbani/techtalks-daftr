"use client"; // Error pages must be client components: they catch errors while the page runs.

import { ErrorView } from "@/components/app/error-views";

/**
 * Shown when a page outside the app (the homepage, log in, sign up, ...) crashes, in place of
 * that page. Errors in the root layout itself go to app/global-error.tsx instead.
 */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorView error={error} retry={retry} />;
}
