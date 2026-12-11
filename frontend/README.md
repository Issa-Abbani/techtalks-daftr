# Daftr frontend

The Daftr homepage, in English and Arabic, with light and dark themes.

Built with Next.js (App Router), Tailwind CSS v4 and shadcn/ui. Icons come from lucide-react.

## Getting started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). You're sent to `/en` or `/ar` depending on your browser's language.

Set `NEXT_PUBLIC_API_URL` in `frontend/.env.local` to the Express API base URL, for example:

```env
NEXT_PUBLIC_API_URL=http://localhost:5000
```

## How the page is put together

```
app/
  [lang]/layout.tsx    <html> and <body>: fonts, language, text direction
  [lang]/page.tsx      the homepage: lists the sections from top to bottom
  [lang]/error.tsx     "Something went wrong" when a page crashes ([lang]/(app)/error.tsx inside the app)
  global-not-found.tsx the 404 page for any address with no page, in both languages
  global-error.tsx     last resort if the root layout itself fails
  globals.css          colours, fonts and animations (read the comments at the top)
proxy.ts               sends "/" to "/en" or "/ar"
locales/
  en.json, ar.json     every word on the site
lib/
  i18n-config.ts       supported languages, right-to-left helper
  i18n.ts              loads the words for a language ("the dictionary")
  motion.ts            helpers for the fade-in animations
  routes.ts            page addresses (log in, sign up), always with the language
  products.ts          products: fields and limits matching the database, status, search, reading typed numbers, form checks
  products-api.ts      how the Products screen gets and saves data, 10 products per page
  barcode.ts           EAN-13 barcodes: check digits, the shop's own codes, the stripes to print
  sample-products.ts   the Products screen's sample shop (the dashboard's, plus more products)
components/
  home/                one file per part of the homepage (navbar.tsx, hero.tsx, ...)
  app/                 shared parts of the signed-in app: card, status badge, modal, pagination, barcode scanner, select field, ...
  products/            the Products screen (paged list, search, category filter, add/edit/delete modals, barcode labels)
                       and the Categories page (counts per category, 10 to a page, add/rename modal, delete one or several)
  ui/                  shadcn/ui building blocks (Button, Input, Sheet, ...)
  boot-script.tsx      sets the theme before the page is drawn
ledger/                the Ledger Clean design system the colours come from
tests/                 unit tests and browser tests (see "Tests" below)
```

`page.tsx` loads the dictionary for the current language and passes it to each section as `dict`. Each section reads its own part, for example `dict.pricing.title`.

### Languages

The language is the first part of the URL (`/en`, `/ar`), which is why the app lives in a folder called `[lang]`. Arabic is written right to left: the layout sets `dir="rtl"` on `<html>`, and the page mirrors automatically as long as components use **start/end** classes instead of left/right:

| Use | Not |
| --- | --- |
| `ms-4`, `me-4`, `ps-4`, `pe-4` | `ml-4`, `mr-4`, `pl-4`, `pr-4` |
| `start-0`, `end-0` | `left-0`, `right-0` |
| `text-start`, `text-end` | `text-left`, `text-right` |

Icons that point somewhere (arrows) need `rtl:-scale-x-100` so they flip. `ForwardArrow` already does this.

Fonts: English uses Geist. Anything in Arabic uses IBM Plex Sans Arabic, chosen in `globals.css` with `:lang(ar)`. See the comment there for why the order matters.

### Colours and dark mode

Colours come from the Ledger design system (`ledger/tokens.css`) and are set up in `app/globals.css`. Use the colour classes, never raw colours:

- Good: `bg-primary`, `text-muted-foreground`, `bg-surface`, `text-warning`
- Not allowed: `#0b6b63`, `bg-[#...]`, `bg-white`, `text-teal-700`

Dark mode works by adding the `dark` class to `<html>`. Every colour has a light and a dark value, so components don't need `dark:` classes for colour. The theme toggle saves the choice, and `boot-script.tsx` applies it before the page is drawn so it doesn't flash.

### Animations

Anything with a `data-reveal` attribute fades in when it's scrolled into view. `components/home/scroll-reveal.tsx` watches for that, and the animation itself is in `globals.css` under "Motion". To make items in a list appear one after another, add a delay:

```tsx
<li data-reveal style={revealDelay(index * 100)}>
```

People who turned on "reduce motion" on their device, or who have JavaScript off, see everything straight away.

## How to...

**Change some text.** Edit it in `locales/en.json` and `locales/ar.json`.

**Add new text.** Add the same key to both locale files, then read it in the component, e.g. `dict.hero.badge`. If the Arabic file is missing the key, the build fails and tells you.

**Add a section.**
1. Create `components/home/my-section.tsx` that takes `{ dict }`. Copy `features.tsx` as a starting point.
2. Add its text under a new key in both locale files.
3. Render it in `app/[lang]/page.tsx`.
4. To link to it from the navbar, give the `<section>` an `id` and add it to `components/home/section-links.ts` (with labels in both locale files).

**Change a colour.** Change it in `ledger/tokens.css` and the same value in `app/globals.css` (section 2). A unit test checks the two match.

## Rules

- **No text in components.** All words come from the locale files.
- **No raw colours.** Use the colour classes above.
- **Right-to-left safe.** Use start/end classes; flip arrows.
- **Touch friendly.** Anything you can tap is at least 44px; form fields use 16px text (smaller makes iPhones zoom in).

The tests check all four.

## Tests

```bash
npm test             # unit tests, no browser needed
npm run build        # the browser tests run against the production build
npm run test:e2e     # browser tests (uses your installed Google Chrome)
```

| Test file | What it checks |
| --- | --- |
| `tests/unit/translations.test.mts` | Both locale files have the same keys; Arabic is really Arabic; no text typed into components |
| `tests/unit/ledger-colors.test.mts` | No raw colours in components; `globals.css` matches `ledger/tokens.css` |
| `tests/e2e/i18n.spec.ts` | Every string shows up on its page; no mixed languages; redirects and the language switcher |
| `tests/e2e/arabic.spec.ts` | Arabic looks like English, mirrored: same colours and type, right fonts, readable contrast, correct sides |
| `tests/e2e/auth-links.spec.ts` | Sign in and sign up buttons go to the right page in the same language; auth pages are fully translated |
| `tests/e2e/errors.spec.ts` | The 404 page: real 404 status, right language and theme from the server, works without JavaScript, links and language switcher; a crashing page shows the error page (inside the app, with the navbar) and Try again recovers |
| `tests/e2e/products.spec.ts` | Products: number reading (Arabic digits too), form checks matching the database's limits, expiry status, the API (10 per page, duplicate names and barcodes, categories and their counts), barcodes typed by a USB scanner or read by a simulated camera, generated barcodes and printed labels (which scan back to their product), pagination, search and category filter, the category list in the form, the Categories page (the navbar tab above Products, counts, pages, opening a category's products, adding with a duplicate-name warning, renaming, deleting one or several into No category), add/edit/delete modals with validation and focus, deleting several products at once, the compact phone form, no English on the Arabic page |
| `tests/e2e/app-responsive.spec.ts` | Every app and auth page at 14 screen sizes in both languages (and dark mode): nothing overflows, text fits, 44px tap targets; the language switcher keeps the page; the light/dark button; product modals on small and landscape phones |
| `tests/e2e/theme.spec.ts` | Light and dark mode, and the theme toggle |
| `tests/e2e/motion.spec.ts` | Fade-in animations, reduced motion, no JavaScript |
| `tests/e2e/responsive.spec.ts` | 14 screen sizes in both languages, 6 devices, rotation and 200% text: nothing overflows, text fits, tap targets are big enough |

Failures name the element and what's wrong with it. Screenshots for checking by eye are saved to `test-results/`.

## Notes

- `components/ui/` is generated by shadcn/ui. It's kept close to the original so updates are easy; the only changes are Ledger colours (button hovers, field backgrounds) and right-to-left and touch fixes (start/end padding on buttons and badges, a bigger close button on the menu).
- Login and sign-up forms send authentication requests to the Express API. Returned sessions are not persisted in the frontend yet, so protected API requests need a future session-persistence mechanism. The contact form isn't connected yet either.
- Prices, contact details and the dashboard numbers are placeholders.
- The Products screen gets its data through `lib/products-api.ts`, one page of 10 at a time. Until the backend has a products API it uses an in-memory stand-in with sample products, so adding, editing and deleting work but a reload goes back to the sample list. To connect the real API, write a version of `ProductsApi` that calls it; the screen doesn't need to change.
- Categories belong to each shop, as in the database: there's no fixed list. They're added, renamed and deleted on the Categories page (`/[lang]/categories`, the navbar tab above Products), which shows how many products each has, 10 to a page; a category opens the Products page filtered to it (`?category=<id>`). The product form picks from them. A name another category already has (ignoring case, accents and spaces) is refused with a warning. Deleting a category keeps its products, under "No category".
- Products and categories can be ticked and deleted several at once, after one question. On Products the ticks cover the page on screen and clear when the page, search or filter changes.
- The product form has the database's fields and limits (`supabase/migrations`): name (unique per shop, ignoring case and spaces), barcode or SKU (optional, unique per shop), category, stock and reorder level (up to 3 decimals; the reorder level is optional), expiry date (optional), and cost and price (cents). `lib/products-api.ts` says which table, column or function each call maps to.
- Barcodes can be typed, entered with a USB or Bluetooth scanner (it types the code; its Enter doesn't submit the form), or scanned with the camera, in the form and in search. The camera scanner uses the browser's built-in BarcodeDetector where there is one (Chrome on Android) and otherwise loads ZXing (`@zxing/browser`) the first time it's opened. Browsers only allow the camera on https pages and localhost, so the Scan button is hidden elsewhere.
- Products without a barcode (things the shop makes or repacks) can get one with the wand button in the barcode field. These are EAN-13 codes starting with 2, which GS1 keeps for use inside one shop, so they never clash with a supplier's barcode. The products API hands out the numbers (`newBarcode`); the real backend needs a per-shop counter for it.
- Any product with an EAN-13 (or UPC-A) barcode has a Label button that prints labels with its name, barcode and price through the browser's print dialog: 40×30 mm for a label printer, or an A4 sheet of 24 stickers. While the dialog is open, printing prints only the labels (`globals.css`, section 8).
