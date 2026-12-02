/*
 * Brand colour checks (`npm test`).
 *
 * A business can pick its brand colour in Settings > Your business, from the presets in
 * lib/brand-colours.json. Ledger's rule: never let a business pick a colour that hides its
 * own buttons. So every preset must reach 4.5:1, in light and dark, for:
 * - button text (`onPrimary`) on the colour, and
 * - the colour on the page (`canvas`) and on cards (`surface`), since links use it as text.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import presets from "../../lib/brand-colours.json" with { type: "json" };

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Relative luminance of a "#rrggbb" colour (WCAG 2). */
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours, from 1 to 21. */
function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

// The page and card colours of each theme, read from app/globals.css.
const css = readFileSync(join(ROOT, "app/globals.css"), "utf8");
function themeColour(selector: RegExp, name: string) {
  const block = css.slice(css.search(selector)).split("}")[0];
  const value = block.match(new RegExp(`--l-${name}:\\s*(#[0-9a-f]{6})`, "i"))?.[1];
  assert.ok(value, `could not read --l-${name} from app/globals.css`);
  return value;
}
const themes = {
  light: { canvas: themeColour(/:root \{\s*color-scheme: light;/, "canvas"), surface: themeColour(/:root \{\s*color-scheme: light;/, "surface") },
  dark: { canvas: themeColour(/\.dark \{/, "canvas"), surface: themeColour(/\.dark \{/, "surface") },
};

describe("brand colour presets", () => {
  it("has teal, Ledger's own colour, first as the default", () => {
    assert.equal(presets[0].id, "teal");
    assert.equal(presets[0].light.primary, themeColour(/:root \{\s*color-scheme: light;/, "primary"));
    assert.equal(presets[0].dark.primary, themeColour(/\.dark \{/, "primary"));
  });

  it("every preset is readable in both themes", () => {
    const failures: string[] = [];
    for (const preset of presets) {
      for (const theme of ["light", "dark"] as const) {
        const { primary, onPrimary } = preset[theme];
        const pairs: [string, number][] = [
          ["button text on the colour", contrast(onPrimary, primary)],
          ["the colour on the page", contrast(primary, themes[theme].canvas)],
          ["the colour on cards", contrast(primary, themes[theme].surface)],
        ];
        for (const [pair, ratio] of pairs) {
          if (ratio < 4.5) failures.push(`${preset.id} (${theme}): ${pair} is ${ratio.toFixed(2)}:1`);
        }
      }
    }
    assert.deepEqual(failures, [], "these need 4.5:1 or more");
  });
});
