# Daftr frontend

The Daftr homepage, in English, Arabic and French, with light and dark themes.

Built with Next.js (App Router), Tailwind CSS v4 and shadcn/ui. Icons come from lucide-react.

## Getting started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). You're sent to `/en`, `/ar` or `/fr` depending on your browser's language.

Set `NEXT_PUBLIC_API_URL` in `frontend/.env.local` to the Express API base URL, for example:

```env
NEXT_PUBLIC_API_URL=http://localhost:5000
```

The app's pages (the dashboard, Products, Categories, Stock changes, Sales, New sale, and every Settings page) use the backend as the signed-in user, so start it too (`cd ../backend && npm run dev`) and log in. Its `FRONTEND_URL` must be this site's address (`http://localhost:3000`), or the browser blocks the requests.

Signing in is Supabase Auth, through the backend's `/api/auth` (the frontend has no Supabase client): log in, sign up, the link that confirms a new account's email (and a new link), forgot password (a link, then a new password), staying signed in (refresh) and Log out (Settings). There are no codes to type, and Supabase's built-in emails work as they are (both link with `{{ .ConfirmationURL }}`):

- The sign-up email's link confirms the email and sends the visitor to `<FRONTEND_URL>/login` with the session after the "#", which `components/auth/email-link-handler.tsx` signs in.
- The reset email's link sends them to `<FRONTEND_URL>/reset-password` with a short-lived session after the "#" (`type=recovery`). The Choose a new password page sends it with the new password, and the backend only accepts a session that started after a reset email in the last hour, then ends it. Opening the link uses it up, so an email app that opens links first can spoil it: ask for a new one.
- In the Supabase dashboard (Authentication > URL Configuration), the Site URL is the site's address and `<FRONTEND_URL>/**` is in the Redirect URLs. Otherwise Supabase sends people to the Site URL, where the email-link handler still signs in sign-ups and passes reset links on to the reset page.
- Supabase's built-in email service only sends to the project team's addresses, a few emails an hour. Real customers need a custom SMTP server (Authentication > Emails > SMTP Settings).

**Test login.** `cd ../backend && npm run seed:test-account` makes a ready-to-use owner login on the demo Supabase project (email already confirmed, business on the plus plan) and saves it to `backend/.env` as `TEST_ACCOUNT_EMAIL` and `TEST_ACCOUNT_PASSWORD`. Running it again resets that login's password to the one in `.env`. Once the God dashboard exists, the same script makes this login a platform admin. Demo project only.

**Passwords.** Sign up, Join and Reset password need 10 to 72 characters with a lowercase letter, a capital, a number and a symbol, no spaces, and not the part of the email before the @. A checklist under the field ticks each rule off while typing. The rules live in `components/auth/validation.ts`, and the backend checks the same ones in `backend/src/lib/password.ts`: change both together. Log in only checks that a password was typed, so older accounts can still sign in.

To try the screens without the backend, build with the in-memory sample shop instead: `NEXT_PUBLIC_DATA_SOURCE=sample` (see `lib/data-source.ts`). No log in is needed then.

## How the page is put together

```
app/
  [lang]/layout.tsx    <html> and <body>: fonts, language, text direction
  [lang]/page.tsx      the homepage: lists the sections from top to bottom
  [lang]/error.tsx     "Something went wrong" when a page crashes ([lang]/(app)/error.tsx inside the app)
  global-not-found.tsx the 404 page for any address with no page, in every language
  global-error.tsx     last resort if the root layout itself fails
  globals.css          colours, fonts and animations (read the comments at the top)
proxy.ts               sends "/" to "/en", "/ar" or "/fr", and invite links (/signup?invite=) to the Join page
locales/
  en.json, ar.json, fr.json   every word on the site
lib/
  i18n-config.ts       supported languages, right-to-left helper
  i18n.ts              loads the words for a language ("the dictionary")
  motion.ts            helpers for the fade-in animations
  routes.ts            page addresses (log in, sign up), always with the language
  session.ts           the signed-in session (tokens from log in), kept in localStorage; the email waiting for its code
  api.ts               calls the backend with the session's token; refreshes it, or sends you to log in; log out
  me.ts                who is signed in, their name, their business and permissions (GET /api/organizations/me)
  settings-api.ts      saves Settings > Your business and Your profile (PATCH /api/organizations/me and /me/profile)
  dashboard.ts, dashboard-data.ts   the dashboard's numbers, and loading what it needs (kept for the visit)
  data-source.ts       the backend, or the sample shop in a NEXT_PUBLIC_DATA_SOURCE=sample build
  products.ts          products: fields and limits matching the database, status, search, reading typed numbers, form checks
  products-api.ts      how the Products, Categories and Stock pages get and save data, 10 per page: the backend or the sample shop
  sales-api.ts         the same for the Sales and New sale screens
  stock.ts             stock changes (deliveries, waste, corrections): form checks matching adjust_stock()
  team.ts, team-api.ts the Team and Invitations pages: permissions, role and invite checks, and the backend's /api/members, /api/invitations, /api/roles (or the sample team)
  barcode.ts           EAN-13 barcodes: check digits, the shop's own codes, the stripes to print
  sample-products.ts   the Products screen's sample shop (the dashboard's, plus more products)
  sample-stock.ts, sample-team.ts   sample stock history and a sample team
components/
  home/                one file per part of the homepage (navbar.tsx, hero.tsx, ...)
  app/                 shared parts of the signed-in app: card, status badge, modal, pagination, barcode scanner, select field, ...
  products/            the Products screen (paged list, search, category filter, add/edit/delete modals, barcode labels)
                       and the Categories page (counts per category, 10 to a page, add/rename modal, delete one or several)
  stock/               the Stock changes page (history, and the "Record a change" form)
  team/                Settings > Team (people, roles and their permissions) and Settings > Invitations
                       (invite people, send their link by WhatsApp, email or copy, new links, cancel)
  flags/               the flags in the language menu (the US for English, Lebanon for Arabic, France for French)
  ui/                  shadcn/ui building blocks (Button, Input, Sheet, ...)
  boot-script.tsx      sets the theme before the page is drawn
ledger/                the Ledger Clean design system the colours come from
tests/                 unit tests and browser tests (see "Tests" below)
```

`page.tsx` loads the dictionary for the current language and passes it to each section as `dict`. Each section reads its own part, for example `dict.pricing.title`.

### Languages

The language is the first part of the URL (`/en`, `/ar`, `/fr`), which is why the app lives in a folder called `[lang]`. The language menu (`components/home/language-switcher.tsx`) lists every language with its flag; choosing one opens the same page in that language with a short fade (a View Transition), or instantly for people who asked their device for reduced motion. Arabic is written right to left: the layout sets `dir="rtl"` on `<html>`, and the page mirrors automatically as long as components use **start/end** classes instead of left/right:

| Use | Not |
| --- | --- |
| `ms-4`, `me-4`, `ps-4`, `pe-4` | `ml-4`, `mr-4`, `pl-4`, `pr-4` |
| `start-0`, `end-0` | `left-0`, `right-0` |
| `text-start`, `text-end` | `text-left`, `text-right` |

Icons that point somewhere (arrows) need `rtl:-scale-x-100` so they flip. `ForwardArrow` already does this.

Fonts: English and French use Geist. Anything in Arabic uses IBM Plex Sans Arabic, chosen in `globals.css` with `:lang(ar)`. See the comment there for why the order matters. Dialogs, menus and dropdown lists float on a soft shadow (`surface-float`); cards stay flat.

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

In the signed-in app (`globals.css`, "Motion in the signed-in app"):

- Each page's sections rise in one after another, from the app layout's `app-main` class.
- Give a list `data-stagger` and its rows arrive in a short cascade whenever they appear (the next page, a new search).
- Loading: a thin bar runs across the top while the next page loads (`components/app/page-loading-bar.tsx`), a signed-in page that isn't ready yet shows its skeleton (`app/[lang]/(app)/loading.tsx`), and lists show skeleton rows when their data takes more than 200ms (`SkeletonRows` with `useSlowLoading`, in `components/app/`).
- Lists with pages (Products, Sales, Stock changes, Categories) slide to the next page and back (`components/app/use-page-turn.ts`, a View Transition): give the list the `page-list` class and change pages with `turnTo(next, setPage)`.
- Dashboard numbers count up (`components/dashboard/count-up.tsx`) and chart bars grow in (`bar-in` with `animationOrder()`).
- On phones and tablets the top bar slides away while you scroll down and back when you scroll up (`components/app/hiding-header.tsx`).
- The mouse wheel glides (`components/app/smooth-scroll.tsx`, with [Lenis](https://github.com/darkroomengineering/lenis)). Lists and dialogs that scroll inside the page scroll on their own, and the page stays put while a dialog is open.

These only fade things and move them up or down, never resize them, so the layout tests measure the same mid-animation. "Reduce motion" turns all of it off, Lenis included.

## How to...

**Change some text.** Edit it in `locales/en.json`, `locales/ar.json` and `locales/fr.json`.

**Add new text.** Add the same key to every locale file, then read it in the component, e.g. `dict.hero.badge`. If the Arabic or French file is missing the key, the build fails and tells you.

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
NEXT_PUBLIC_DATA_SOURCE=sample npm run build   # the browser tests run against a production build of the sample shop
npm run test:e2e     # browser tests (uses your installed Google Chrome)
```

| Test file | What it checks |
| --- | --- |
| `tests/unit/translations.test.mts` | Every locale file has the same keys; Arabic is really Arabic; French keeps every placeholder; no text typed into components |
| `tests/unit/ledger-colors.test.mts` | No raw colours in components; `globals.css` matches `ledger/tokens.css` |
| `tests/e2e/i18n.spec.ts` | Every string shows up on its page; no mixed languages; redirects (French browsers get /fr); the language menu with its flags; the fade between languages (and none with reduced motion); dark mode kept when changing language |
| `tests/e2e/arabic.spec.ts` | Arabic looks like English, mirrored: same colours and type, right fonts, readable contrast, correct sides |
| `tests/e2e/auth-links.spec.ts` | Sign in and sign up buttons go to the right page in the same language; auth pages are fully translated |
| `tests/e2e/errors.spec.ts` | The 404 page: real 404 status, right language and theme from the server, works without JavaScript, links and language switcher; a crashing page shows the error page (inside the app, with the navbar) and Try again recovers |
| `tests/e2e/products.spec.ts` | Products: number reading (Arabic digits too), form checks matching the database's limits, expiry status, the API (10 per page, duplicate names and barcodes, categories and their counts), barcodes typed by a USB scanner or read by a simulated camera, generated barcodes and printed labels (which scan back to their product), pagination, search and category filter, the category list in the form, the Categories page (the navbar tab above Products, counts, pages, opening a category's products, adding with a duplicate-name warning, renaming, deleting one or several into No category), add/edit/delete modals with validation and focus, deleting several products at once, the compact phone form, no English on the Arabic page |
| `tests/e2e/app-shell.spec.ts` | The search for everything, the phone's hiding top bar, the number of products that need attention, the dashboard's greeting and checklist, empty lists |
| `tests/e2e/stock.spec.ts` | Stock changes: form checks (whole units, decimals, a correction that changes nothing), the API (stock moves, history newest first, filters, deleted products), the page from Products, search, type filter and pages, recording a delivery and a correction with the preview, Products showing the new stock, phones, no English on the Arabic page |
| `tests/e2e/team.spec.ts` | Team: role and invite checks, the API (role counts, roles in use, the owner protected), the page from Settings, changing roles and removing people, the open-invitations count, adding, editing and deleting roles, phones, no English on the Arabic page |
| `tests/e2e/invitations.spec.ts` | Invitations: the list and expiry, inviting with the link shown once (Copy, WhatsApp, email), new links, cancelling; joining from an invite link (lookup, the business, role and email, the password, unknown, missing and failed links); phones; in every language |
| `tests/e2e/loading.spec.ts` | The loading bar during a slow page change (and not for links within the page); the Join page's skeleton while it checks an invitation |
| `tests/e2e/app-responsive.spec.ts` | Every app and auth page at 14 screen sizes in every language (and dark mode): nothing overflows, text fits, 44px tap targets; the language switcher keeps the page; the light/dark button; product modals on small and landscape phones |
| `tests/e2e/theme.spec.ts` | Light and dark mode, and the theme toggle |
| `tests/e2e/motion.spec.ts` | Fade-in animations, reduced motion, no JavaScript |
| `tests/e2e/responsive.spec.ts` | 14 screen sizes in every language, 6 devices, rotation and 200% text: nothing overflows, text fits, tap targets are big enough |

Failures name the element and what's wrong with it. Screenshots for checking by eye are saved to `test-results/`.

## Notes

- `components/ui/` is generated by shadcn/ui. It's kept close to the original so updates are easy; the only changes are Ledger colours (button hovers, field backgrounds) and right-to-left and touch fixes (start/end padding on buttons and badges, a bigger close button on the menu).
- The contact form isn't connected yet.
- Prices and contact details on the homepage are placeholders, and so is its dashboard preview.
- The Products screen gets its data through `lib/products-api.ts`, one page of 10 at a time: from the backend, or in a sample build from an in-memory stand-in with sample products (adding, editing and deleting work, but a reload goes back to the sample list).
- Categories belong to each shop, as in the database: there's no fixed list. They're added, renamed and deleted on the Categories page (`/[lang]/categories`, the navbar tab above Products), which shows how many products each has, 10 to a page; a category opens the Products page filtered to it (`?category=<id>`). The product form picks from them. A name another category already has (ignoring case, accents and spaces) is refused with a warning. Deleting a category keeps its products, under "No category".
- Stock changes (Products > Stock changes, `/[lang]/products/stock`) records deliveries, waste and shelf-count corrections, each changing the product's stock, and lists them newest first. It goes through the same products API, as `adjustStock` (the backend's `POST /api/inventory/stock-adjustments`) and `listStockChanges`. The history is `GET /api/inventory/stock-adjustments`.
- Team (Settings > Team, `/[lang]/settings/team`) lists the people in the business and the roles, with how many invitations are open. Invitations (Settings > Invitations, `/[lang]/settings/invitations`) is where people are invited with a role: the owner gets a link to send them by WhatsApp, email or copy, shown once (the database keeps only a hash of it), and can make a new link or cancel an invitation. Roles are named sets of the database's 9 permissions. Only people with `members.manage` (the owner, or a role with it) get the buttons that change the team. A business on the starter plan has room for its owner only, so inviting says to upgrade.
- Invite links (`/signup?invite=<token>`, made by the backend) open the Join page (`/[lang]/join`, via `proxy.ts`). It checks the link with `POST /api/invitations/lookup`, shows the business, role and email, and joins with `POST /api/auth/signup { email, password, inviteToken }` (`lib/invitations-api.ts`). Without `NEXT_PUBLIC_API_URL` these calls go to this site's own `/api`. Joining then confirms the email with its link, like signing up.
- On the Products page, clicking a product anywhere (row or card) opens its edit form. − and + change its stock by one, its price can be changed right in the table, and on a phone a card swipes to the product's page or away. Deleting asks first. In a sample build one product or category goes at once, with Undo (`components/app/toaster.tsx`): the backend can't undo a delete yet (`undoDelete` in `lib/products-api.ts`). The bar above the list changes the category or prices of the ticked products, and prints their labels.
- Every product has its own page (`/[lang]/products/<id>`, opened by its Sales button): its sales over the last 7 days, details and latest stock changes (`components/products/product-page-view.tsx`).
- Lists keep their search, filters and page in the address (`components/app/use-address.ts`), so a reload, Back or a shared link shows the same view. The dashboard links into them: a day's sales, a category's products, a product's page. `?product=` fills in the New sale page or the stock form, and `?new=1` opens the add form.
- The number on Products in the navbar counts what needs attention: low, out of stock, expired or expiring within 7 days (`needsAttention()` in `lib/products.ts`). In the side rail it opens just those products (`?show=attention`); the button above the list does the same.
- The New sale page offers the 8 best sellers as buttons and works out the change. A recorded sale can be undone, or sent as a receipt on WhatsApp.
- Kept on the device (`lib/on-device.ts`): unfinished forms and sales (offered back as "Continue where you left off?"), the last product's category and unit, and whether the checklist is hidden. Logging out forgets them (`forgetDrafts()`).
- The search (Ctrl+K, or the button in the top bar and side rail) finds products, barcodes, categories, pages and actions (`components/app/search-everywhere.tsx`). Add new pages and actions to its lists in `app/[lang]/(app)/layout.tsx`.
- The dashboard's numbers are the shop's own: its products, and its sales of the last 14 days (this week, and the week before to compare). People see only what their role allows: stock value and profit need costs (the owner), sales need a sales permission (a cashier sees only their own), stock needs a products one. The first-run checklist is the owner's, and shows until every step is done; "Make it yours" is done once the business has a description or a brand colour.
- The backend still needs endpoints for: undoing a delete of products and of categories, changing several products at once, one product's sales and stock changes, best sellers, and the products that need attention. Until then `lib/products-api.ts` and `lib/sales-api.ts` work them out from the lists it has (except undo), which is slower in a big shop.
- Products and categories can be ticked and deleted several at once, after one question. On Products the ticks cover the page on screen and clear when the page, search or filter changes.
- The product form has the database's fields and limits (`supabase/migrations`): name (unique per shop, ignoring case and spaces), barcode or SKU (optional, unique per shop), category, stock and reorder level (up to 3 decimals; the reorder level is optional), expiry date (optional), and cost and price (cents). `lib/products-api.ts` says which table, column or function each call maps to.
- Barcodes can be typed, entered with a USB or Bluetooth scanner (it types the code; its Enter doesn't submit the form), or scanned with the camera, in the form and in search. The camera scanner uses the browser's built-in BarcodeDetector where there is one (Chrome on Android) and otherwise loads ZXing (`@zxing/browser`) the first time it's opened. Browsers only allow the camera on https pages and localhost, so the Scan button is hidden elsewhere.
- Products without a barcode (things the shop makes or repacks) can get one with the wand button in the barcode field. These are EAN-13 codes starting with 2, which GS1 keeps for use inside one shop, so they never clash with a supplier's barcode. The products API hands out the numbers (`newBarcode`); the real backend needs a per-shop counter for it.
- Any product with an EAN-13 (or UPC-A) barcode has a Label button that prints labels with its name, barcode and price through the browser's print dialog: 40×30 mm for a label printer, or an A4 sheet of 24 stickers. While the dialog is open, printing prints only the labels (`globals.css`, section 8).
