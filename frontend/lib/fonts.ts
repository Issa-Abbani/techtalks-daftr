import { Geist, Geist_Mono, IBM_Plex_Sans_Arabic } from "next/font/google";

/*
 * Fonts are downloaded at build time and served from our own site.
 *
 * English text uses Geist. Arabic text (anything inside lang="ar") uses
 * IBM Plex Sans Arabic, including the Latin bits on the Arabic page like prices
 * and emails, which is why it loads the "latin" subset too. globals.css picks
 * the right one with `:lang(ar)` (see "Fonts" there).
 *
 * Shared by the root layout and the 404 page (app/global-not-found.tsx), which has its own <html>.
 */
const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

// Not preloaded: English visitors mostly never need it, and the browser fetches it as soon as Arabic text appears.
const plexArabic = IBM_Plex_Sans_Arabic({
  variable: "--font-plex-arabic",
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
  preload: false,
});

/** The classes that make the fonts available, for the <html> element of every document. */
export const fontVariables = `${geist.variable} ${geistMono.variable} ${plexArabic.variable}`;
