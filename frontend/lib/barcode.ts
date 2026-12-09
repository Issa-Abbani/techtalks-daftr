/*
 * EAN-13 barcodes: the 13-digit codes printed on most products, which every scanner reads.
 *
 * Products the shop makes or repacks itself (bread, nuts weighed into bags) have no barcode,
 * so Daftr gives them one. GS1, which hands out barcodes, keeps codes starting with 2 for use
 * inside a single shop: no product from a supplier has one, so the shop's own codes can't
 * clash with what it buys in. Daftr's are 2, then 11 digits, then the check digit.
 */

/** The 13th digit of an EAN-13, worked out from the first 12, so a misread code is caught. */
export function checkDigit(first12: string) {
  const sum = [...first12].reduce((total, digit, i) => total + Number(digit) * (i % 2 === 0 ? 1 : 3), 0);
  return String((10 - (sum % 10)) % 10);
}

/**
 * The code as an EAN-13 if it can be printed as one, else null. A 12-digit UPC-A code
 * (American products) is the same barcode with a 0 in front.
 */
export function asEan13(code: string): string | null {
  const ean = /^\d{12}$/.test(code) ? `0${code}` : code;
  return /^\d{13}$/.test(ean) && checkDigit(ean.slice(0, 12)) === ean[12] ? ean : null;
}

// The shop's own codes: 2, then an 11-digit number, then the check digit.
const IN_STORE_PREFIX = "2";
const IN_STORE_DIGITS = 11;

/** The shop's own barcode for the nth product that needs one: inStoreBarcode(42) -> "2000000000428". */
export function inStoreBarcode(n: number) {
  const first12 = IN_STORE_PREFIX + String(n).padStart(IN_STORE_DIGITS, "0");
  return first12 + checkDigit(first12);
}

/** The number inside one of the shop's own barcodes, or null for any other code. */
export function inStoreNumber(code: string): number | null {
  return code.startsWith(IN_STORE_PREFIX) && asEan13(code) === code ? Number(code.slice(1, 12)) : null;
}

// How each digit is drawn, as 7 thin stripes (1 = black). The left half uses L or G for each
// digit, in a pattern that encodes the first digit; the right half uses R.
const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const R = L.map((bits) => bits.replace(/./g, (bit) => (bit === "1" ? "0" : "1")));
const G = R.map((bits) => [...bits].reverse().join(""));
const FIRST_DIGIT_PATTERN = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

/**
 * The 95 stripes of an EAN-13 barcode, left to right, 1 for black: start marker, six digits,
 * middle marker, six digits, end marker.
 */
export function ean13Stripes(ean: string) {
  const digits = [...ean].map(Number);
  const pattern = FIRST_DIGIT_PATTERN[digits[0]];
  const left = digits
    .slice(1, 7)
    .map((digit, i) => (pattern[i] === "L" ? L : G)[digit])
    .join("");
  const right = digits
    .slice(7)
    .map((digit) => R[digit])
    .join("");
  return `101${left}01010${right}101`;
}
