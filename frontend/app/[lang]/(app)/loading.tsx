import { PageSkeleton } from "@/components/app/page-skeleton";

/**
 * What a signed-in page shows while it's still coming from the server (Next.js shows this
 * straight away when a page isn't ready yet): the shape of a page, grey and gently shimmering.
 * The page itself replaces it as soon as it arrives. Built for every language at once, so the
 * words come from no dictionary: the shapes speak for themselves, and the loading bar is on top.
 */
export default function AppLoading() {
  return <PageSkeleton />;
}
