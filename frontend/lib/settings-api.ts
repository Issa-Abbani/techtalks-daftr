import { api } from "@/lib/api";
import brandColours from "@/lib/brand-colours.json";
import { forgetMe } from "@/lib/me";

/*
 * Settings > Your business and Settings > Your profile, saved to the backend:
 * PATCH /api/organizations/me (settings.manage) and PATCH /api/organizations/me/profile (anyone, their own name).
 * The backend keeps a brand colour as its light-mode hex; the screens use the preset's id.
 */

/** The limits the backend checks. */
export const BUSINESS_NAME_MAX = 120;
export const BUSINESS_DESCRIPTION_MAX = 300;
export const PERSON_NAME_MAX = 80;

/** The preset id for a saved colour ("#0b6b63" -> "teal"); the first preset when none is saved. */
export function colourIdOf(hex: string | null) {
  const wanted = hex?.toLowerCase();
  return (brandColours.find((colour) => colour.light.primary === wanted) ?? brandColours[0]).id;
}

/** The hex the backend keeps for a preset id ("teal" -> "#0b6b63"). */
export function hexOfColour(id: string) {
  return (brandColours.find((colour) => colour.id === id) ?? brandColours[0]).light.primary;
}

export async function saveBusiness(details: { name: string; description: string; colour: string }) {
  await api("/api/organizations/me", {
    method: "PATCH",
    body: { name: details.name, description: details.description, brandColor: hexOfColour(details.colour) },
  });
  // The navbar and the other screens show the business name from the cached answer.
  forgetMe();
}

export async function saveMyName(name: string) {
  await api("/api/organizations/me/profile", { method: "PATCH", body: { name } });
  forgetMe();
}
