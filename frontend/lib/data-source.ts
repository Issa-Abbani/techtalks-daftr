/*
 * Where the app's screens get their data.
 *
 * Normally from the backend (NEXT_PUBLIC_API_URL), as the signed-in user. A build with
 * NEXT_PUBLIC_DATA_SOURCE=sample uses the in-memory sample shop instead, with no log in needed:
 * the browser tests (tests/e2e) are written against those sample products and sales.
 *   NEXT_PUBLIC_DATA_SOURCE=sample npm run build && npm run test:e2e
 */
export const USE_SAMPLE_DATA = process.env.NEXT_PUBLIC_DATA_SOURCE === "sample";
