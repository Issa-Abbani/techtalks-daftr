/**
 * Prepares search text the same way as normalizeForSearch() in
 * frontend/lib/products.ts and private.search_text() in the database: no accents
 * or Arabic short vowels, no tatweel, one kind of alef, lower case, single spaces.
 * So "ارز" finds "أرز", and "cafe" finds "Café".
 */
export function normalizeForSearch(text: string) {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ـ/g, "")
    .replace(/[أإآ]/g, "ا")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Escapes LIKE's wildcards, so a search for "50%" means the text "50%". */
export function escapeLike(text: string) {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}
