/*
 * Translation checks that run without a browser (`npm test`):
 * - en.json, ar.json and fr.json have exactly the same keys, and nothing is empty
 * - Arabic values are really Arabic, English and French values contain no Arabic, French keeps
 *   every {placeholder} the English has
 * - no component has text typed directly into it instead of coming from the locale files
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

import en from "../../locales/en.json" with { type: "json" };
import ar from "../../locales/ar.json" with { type: "json" };
import fr from "../../locales/fr.json" with { type: "json" };

type Leaf = { path: string; value: unknown };

/** Every value in a locale file, with its path, e.g. { path: "nav.signIn", value: "Sign in" }. */
function flattenStrings(node: unknown, path = ""): Leaf[] {
  if (Array.isArray(node)) return node.flatMap((v, i) => flattenStrings(v, `${path}[${i}]`));
  if (node && typeof node === "object") {
    return Object.entries(node).flatMap(([k, v]) => flattenStrings(v, path ? `${path}.${k}` : k));
  }
  return [{ path, value: node }];
}

const enLeaves = flattenStrings(en);
const arLeaves = flattenStrings(ar);
const frLeaves = flattenStrings(fr);
const enMap = new Map(enLeaves.map((l) => [l.path, l.value]));
const arMap = new Map(arLeaves.map((l) => [l.path, l.value]));
const frMap = new Map(frLeaves.map((l) => [l.path, l.value]));

const ARABIC = /[؀-ۿ]/;
const LATIN = /[A-Za-z]/;
// Brand names that stay in Latin letters inside Arabic sentences.
const BRAND_NAMES = /\b(OMT|Whish)\b/g;

// Values that are legitimately the same in every language (addresses, prices, numbers).
const LANGUAGE_NEUTRAL = new Set([
  // Lebanese money-transfer services: their names are written in Latin letters in Arabic too.
  "billing.methods.omt",
  "billing.methods.whish",
  "adminBilling.methods.omt",
  "adminBilling.methods.whish",
  "hero.preview.url",
  "hero.preview.stockValueAmount",
  "contact.details.email.value",
  "contact.details.phone.value",
  "contact.form.emailPlaceholder",
  "auth.fields.emailPlaceholder",
  "settings.profile.sampleEmail",
  "team.inviteForm.emailPlaceholder",
  "sales.item", // "{product} ({quantity})": only placeholders and brackets
  "search.shortcut", // the keys on the keyboard
  "stock.added", // "+{quantity}" and "−{quantity}": a sign and a placeholder
  "stock.removed",
  "team.roles.summary", // "{permissions} · {people}"
  "pricing.plans[0].price",
  "pricing.plans[1].price",
  "pricing.plans[2].price",
]);

// Arabic values that show Latin on purpose: passwords need a-z and A-Z, so those rules show them, and the
// testing warning names a setting (ADMIN_OPEN_FOR_TESTING).
// They must still contain Arabic text.
const LATIN_EXAMPLES = new Set(["auth.passwordRules.lower", "auth.passwordRules.upper", "admin.openForTesting"]);

describe("locale files", () => {
  it("English and Arabic have exactly the same keys and array lengths", () => {
    const missingInAr = enLeaves.filter((l) => !arMap.has(l.path)).map((l) => l.path);
    const extraInAr = arLeaves.filter((l) => !enMap.has(l.path)).map((l) => l.path);
    assert.deepEqual(missingInAr, [], "keys missing from ar.json");
    assert.deepEqual(extraInAr, [], "keys in ar.json that are not in en.json");
  });

  it("English and French have exactly the same keys and array lengths", () => {
    assert.deepEqual(enLeaves.filter((l) => !frMap.has(l.path)).map((l) => l.path), [], "keys missing from fr.json");
    assert.deepEqual(frLeaves.filter((l) => !enMap.has(l.path)).map((l) => l.path), [], "keys in fr.json that are not in en.json");
  });

  it("French keeps every placeholder and has no Arabic", () => {
    const placeholders = (value: unknown) => [...String(value).matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join(" ");
    const changed = frLeaves.filter((l) => placeholders(l.value) !== placeholders(enMap.get(l.path))).map((l) => l.path);
    assert.deepEqual(changed, [], "French values whose {placeholders} differ from English");
    assert.deepEqual(frLeaves.filter((l) => ARABIC.test(String(l.value))).map((l) => l.path), [], "French values containing Arabic");
  });

  it("every value is a non-empty string", () => {
    const bad = [
      ...enLeaves.map((l) => ({ ...l, file: "en" })),
      ...arLeaves.map((l) => ({ ...l, file: "ar" })),
      ...frLeaves.map((l) => ({ ...l, file: "fr" })),
    ]
      .filter((l) => typeof l.value !== "string" || l.value.trim() === "")
      .map((l) => `${l.file}:${l.path}`);
    assert.deepEqual(bad, [], "empty or non-string values");
  });

  it("every Arabic value is actually translated", () => {
    const untranslated = arLeaves
      .filter((l) => !LANGUAGE_NEUTRAL.has(l.path))
      .filter((l) => {
        const v = String(l.value);
        // Placeholders like {time} are filled in by the code, so their Latin names don't count as English.
        const latin = !LATIN_EXAMPLES.has(l.path) && LATIN.test(v.replace(/\{\w+\}/g, "").replace(BRAND_NAMES, ""));
        return !ARABIC.test(v) || latin || v === enMap.get(l.path);
      })
      .map((l) => `${l.path}: "${l.value}"`);
    assert.deepEqual(untranslated, [], "Arabic values that are missing Arabic text or still contain English");
  });

  it("no English value contains Arabic text", () => {
    const mixed = enLeaves.filter((l) => ARABIC.test(String(l.value))).map((l) => l.path);
    assert.deepEqual(mixed, [], "English values containing Arabic");
  });

  it("language-neutral values are identical in every file", () => {
    for (const path of LANGUAGE_NEUTRAL) {
      assert.equal(arMap.get(path), enMap.get(path), path);
      assert.equal(frMap.get(path), enMap.get(path), path);
    }
  });
});

// Source scan: any user-visible text written directly in JSX bypasses the locale files.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCANNED_DIRS = [
  "app",
  "components/home",
  "components/auth",
  "components/app",
  "components/settings",
  "components/dashboard",
  "components/products",
  "components/sales",
  "components/stock",
  "components/team",
  "components/flags",
];
const TRANSLATABLE_ATTRS = new Set(["aria-label", "placeholder", "title", "alt"]);

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return tsxFiles(full);
    return entry.name.endsWith(".tsx") ? [full] : [];
  });
}

function hardcodedStrings(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const where = (node: ts.Node) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart());
    return `${relative(ROOT, file)}:${line + 1}`;
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const text = node.getText().trim();
      if (/\p{L}/u.test(text)) found.push(`${where(node)} text "${text}"`);
    }
    if (ts.isJsxAttribute(node) && TRANSLATABLE_ATTRS.has(node.name.getText())) {
      const init = node.initializer;
      if (init && ts.isStringLiteral(init) && /\p{L}/u.test(init.text)) {
        found.push(`${where(node)} ${node.name.getText()}="${init.text}"`);
      }
    }
    // String literals rendered as JSX children, e.g. {"Sign in"}.
    if (ts.isJsxExpression(node) && node.expression && ts.isStringLiteral(node.expression)) {
      if (ts.isJsxElement(node.parent) && /\p{L}/u.test(node.expression.text)) {
        found.push(`${where(node)} literal "${node.expression.text}"`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("components", () => {
  it("contain no hardcoded user-visible text", () => {
    const files = SCANNED_DIRS.flatMap((d) => tsxFiles(join(ROOT, d)));
    assert.ok(files.length > 0, "no component files found to scan");
    assert.deepEqual(files.flatMap(hardcodedStrings), [], "hardcoded strings found");
  });
});
