# Backend tests

End-to-end tests for the backend, run against the real Supabase project.

| File | What it is |
|---|---|
| [`team.e2e.ts`](team.e2e.ts) | Businesses, roles, members and invitations: 57 checks |
| [`inventory.e2e.ts`](inventory.e2e.ts) | Products, categories, stock, barcodes, and cost prices being the owner's alone: 38 checks |
| [`sales.e2e.ts`](sales.e2e.ts) | Sales: record, list, search, edit, cancel, permissions: 43 checks |
| [`subscriptions.e2e.ts`](subscriptions.e2e.ts) | Plans and manual payments: record, pay early, void, expiry back to Starter, the owner's payment list |
| [`assistant.e2e.ts`](assistant.e2e.ts) | The AI assistant with a **scripted fake model** (no Anthropic calls, nothing billed): availability, tools per role, refused tools, proposals and Confirm, limits, the log |
| [`admin.e2e.ts`](admin.e2e.ts) | Business approval and the God dashboard: applying, decline, re-apply, approve, plan, suspend, un-suspend, creating a business |
| [`harness.ts`](harness.ts) | Shared by the suites: the step runner, HTTP helpers, test users, cleanup |
| [`tsconfig.json`](tsconfig.json) | Lets `tsc` type-check the tests with the code they import, without putting tests in `dist/` |

## Quick start

From `backend/`:

```bash
npm install
npm test                 # type-check, then every suite
npm run test:team        # only businesses, roles, members and invitations
npm run test:inventory   # only products, categories, stock and barcodes
npm run test:sales       # only sales
npm run test:admin       # only business approval and the God dashboard
npm run test:subscriptions  # only plans and payments
npm run test:assistant      # only the AI assistant (fake model)
npm run test:typecheck
```

Each passing suite ends with `All <n> checks passed.` and exit code 0. A failing run prints which check failed and the response it got, then exits with code 1.

## Before you run it

1. **`backend/.env` is filled in.** Copy `backend/.env.example` and set:
   - `SUPABASE_URL`
   - `SUPABASE_KEY`: the secret key, `sb_secret_...`
   - `SUPABASE_PUBLISHABLE_KEY`: `sb_publishable_...`
   - `FRONTEND_URL`
2. **The database is up to date.** Each suite checks this first and stops, without creating anything, if a migration is missing. To apply migrations, run this from the repo root:
   ```bash
   npx supabase db push --remote
   ```
3. You don't need to start the backend. Each suite starts the Express app itself on a random free port, so it won't clash with `npm run dev` on port 5000.

## What happens when it runs

```
tests/team.e2e.ts, inventory.e2e.ts, sales.e2e.ts, admin.e2e.ts, subscriptions.e2e.ts, assistant.e2e.ts   (using tests/harness.ts)
  ├─ starts src/app.ts on a random port
  ├─ sends HTTP requests to it, like the frontend does
  │     └─ backend → Supabase (auth, RLS policies, database functions)
  └─ deletes everything it created
```

The test runs against the **real Supabase project** in `.env`, not a mock, so it also checks the database's access rules (RLS policies), triggers and functions.

**Test data.** Every user it creates has an email like `e2e-<run id>-owner@example.com`. Every business is named `E2E ...`.

**Cleanup.** When the run ends, it deletes the businesses it created, which also deletes their roles, invitations, members, products and sales, and then deletes the test logins. This happens whether the run passed, failed or was stopped with Ctrl+C. If a run is killed hard, for example by closing the terminal, you can delete leftovers in the Supabase dashboard:
- **Authentication → Users:** search for `e2e-`.
- **Table editor → organization:** names starting with `E2E`.

**Order.** The steps run in order and the run stops at the first failure, because later steps use what earlier ones created: the owner's token, the role id, the invite link.

**Approval.** A new business starts as `applying` and can't use the app until a platform admin approves it. The other suites aren't about that, so `createUser` approves each owner's business straight after sign-up (`createUser(email, metadata, { approve: false })` leaves it waiting). The admin suite adds its own platform admin to `platform_admin` and removes it at the end, and it runs with `ADMIN_OPEN_FOR_TESTING=false` whatever `.env` says.

## How test users are created

| Mode | How | When to use |
|---|---|---|
| default | Supabase admin API, already confirmed | Always works. No emails are sent. |
| `E2E_SIGNUP_VIA_API=1` | `POST /api/auth/signup`, like a real visitor | Only when **Confirm email** is off in Supabase (Authentication → Providers → Email) |

Both modes run the same database trigger with the same sign-up data. In the default mode, the backend's sign-up checks (validation, invite token, email match) are still tested by sending bad sign-ups, which are rejected before an account is made.

```bash
# PowerShell
$env:E2E_SIGNUP_VIA_API="1"; npm test
# Git Bash
E2E_SIGNUP_VIA_API=1 npm test
```

## What is tested: team suite (`team.e2e.ts`)

### Setup
| Check | Expected |
|---|---|
| The `roles_and_context` migration is applied | `my_context()` exists |

### Requests that need no account
| Check | Expected |
|---|---|
| Unknown route | 404 `not_found` |
| Protected route, no token | 401 |
| Protected route, bad token | 401 |
| Body that isn't valid JSON | 400 `invalid_json` |
| Sign-up with a bad email and a weak password | 400 `validation_error`, listing both fields (the password once per rule it breaks; see `src/lib/password.ts`) |
| Sign-up with neither a business name nor an invite token | 400 `validation_error` |
| `POST /api/invitations/lookup` with an unknown token | 404 `invitation_invalid` |
| Sign-up with an unknown invite token | 404 `invitation_invalid`, no account made |
| Login with a wrong password | 401 |

### The owner creates a business
| Check | Expected |
|---|---|
| Sign up with `organizationName`, then log in | Business created, access token returned |
| `POST /api/auth/refresh` `{refreshToken}` | A new session whose token works; a bad token 401 `session_expired`; none 400 |
| `POST /api/auth/logout` | 204; that session's refresh token then gets 401 `session_expired`; other sessions carry on; no token 401 |
| `POST /api/auth/verify-email` `{email, code}` | A wrong code 400 `code_invalid`; a code that isn't 6 digits 400 `validation_error` (a right code needs a real email, so it's tried by hand) |
| `PATCH /api/auth/reset-password` `{email, code, newPassword}` | A wrong code 400 `reset_invalid` and the password stays; no code 400; a weak new password 400 `validation_error` |
| `POST /api/auth/resend-verification` | A bad email 400 (not sent for real: the project's email sending is rate-limited) |
| `GET /api/organizations/me` | Business name, `starter` plan, `role: "owner"`, all 9 permissions |
| `PATCH /api/organizations/me` `{name, currency: "LBP"}` | 200, both changed |
| `PATCH /api/organizations/me` `{}` | 400 |
| `PATCH /api/organizations/me` `{currency: "EUR"}` | 400 |
| `PATCH /api/organizations/me` `{description, brandColor: "#1d4ed8"}` | 200, the description trimmed; `GET /api/organizations/me` shows both |
| `PATCH /api/organizations/me` `{description: "", brandColor: null}` | 200, both cleared (`null`) |
| `PATCH /api/organizations/me` `{brandColor: "teal"}` | 400 (a hex colour only) |
| `PATCH /api/organizations/me/profile` `{name}` | 200, the name trimmed; `GET /api/organizations/me` shows it as `profile.name` (`null` before) |
| `PATCH /api/organizations/me/profile` `{name: " "}` | 400 |
| `GET /api/permissions` | The 9 permissions |

### Roles
| Check | Expected |
|---|---|
| `POST /api/roles` Cashier, with 2 permissions | 201, sorted permissions, `memberCount: 0` |
| The same name again | 409 `already_exists` |
| Unknown permission key | 400 |
| Blank name | 400 |
| `PUT /api/roles/:id` with a new permission list | 200, list replaced |
| `GET /api/roles` and `GET /api/roles/:id` | The role is returned |
| `GET /api/roles/not-a-uuid` | 400 |
| `GET /api/roles/<unknown uuid>` | 404 `role_not_found` |

### Invitations and plan limits
| Check | Expected |
|---|---|
| Invite on the **starter** plan | 402: the owner already fills the 1 seat |
| *(setup)* Move the business to the **business** plan, 3 seats | done with the admin key, since plans change through billing |
| Invite with a malformed email | 400 |
| `POST /api/invitations` with an upper-case email | 201, email stored in lower case, link `/signup?invite=<token>` |
| `GET /api/invitations` | Lists it |
| `POST /api/invitations/lookup` `{token}` | Email, business name, role name |
| Sign up with the token but a different email | 400 `invitation_email_mismatch` |

### The employee joins
| Check | Expected |
|---|---|
| Sign up with `inviteToken`, then log in | Account in the same business |
| `GET /api/organizations/me` | `role: "member"`, `roleName: "Cashier"`, only `["sales.create"]` |
| Look up the same token again | 404: a link works once |
| `GET /api/invitations` | The accepted invitation is gone |
| `GET /api/members` | Owner first, then the employee with their role |
| The employee calls `GET /api/members` and `GET /api/roles` | 200 |

### What the employee can't do (no `members.manage` or `settings.manage`)
| Check | Expected |
|---|---|
| Create a role | 403 `forbidden` |
| Change their own role | 403 `forbidden` |
| List or send invitations | 403 `forbidden` |
| Change the business settings | 403 `forbidden` |
| Change their own name (`PATCH /api/organizations/me/profile`) | 200, and the owner's name stays as it was |

### Another business can't see or touch this one
| Check | Expected |
|---|---|
| A second owner signs up | Gets their own, separate business |
| Their `GET /api/members` | Only themselves |
| `GET` the first business's role | 404 |
| `PATCH` or `DELETE` the first business's employee | 404 |
| The first owner assigns the second business's role to their employee | Refused (404/409) |

### The owner manages the team
| Check | Expected |
|---|---|
| Delete a role that still has members | 409 `in_use` |
| Give the owner a role | 403 `member_is_owner` |
| The owner removes themselves | 400 `cannot_remove_self` |
| `PATCH /api/members/:id` `{roleId: null}` | 200, and the employee now has no permissions |
| `PATCH /api/members/:id` `{roleId}` | 200, role given back |
| `DELETE /api/invitations/:id` | 204, then the link is invalid, and deleting again is 404 |
| `DELETE /api/members/:id` | 204, and their login is deleted |
| The removed employee's old token | 401/403 |
| Delete the role once it has no members | 204, then 404 |

## What is tested: inventory suite (`inventory.e2e.ts`)

### Bad requests (standard error format)
| Check | Expected |
|---|---|
| No token | 401 |
| Missing fields | 400 `validation_error`, with `details` for `name`, `category`, `unit`, `unitPrice` |
| Unknown unit; 2.5 `pcs`; a price with 3 decimals | 400 `validation_error` |
| A category id that doesn't exist | 400 `category_not_found` |

### Create: `POST /api/inventory`
| Check | Expected |
|---|---|
| A product with `category: {newName}`, quantity, cost | 201 `{product, newCategory}`, product in the frontend's shape |
| `newName` of an existing category (other case) | Reuses it: `newCategory` is `null` |
| No `quantity` | Quantity 0, no stock movement |
| The same name (other case and spacing) | 409 `name_taken` |
| A barcode already on a product | 409 `sku_taken` |

### Read
| Check | Expected |
|---|---|
| `GET /api/inventory` | `{items, total, page, pageCount}`, sorted by name |
| A page past the end | The last page |
| `?search=` | Ignores hamza, accents and case; matches barcodes; `%` is not a wildcard |
| `?categoryId=<id>` / `all` / `none` / not an id | Filtered / everything / no category / 400 |
| `GET /api/inventory/:id` | The product; unknown 404; malformed 400 |
| `GET /api/inventory/:id/page` | The page it's on, or `null` |
| `GET /api/categories` | `[{id, name}]`, by name |

### Update: `PUT /api/inventory/:id`
| Check | Expected |
|---|---|
| Empty body | 400, and nothing changes (it used to reset the prices) |
| Rename without `unitCost` | Cost, price and unit kept (they used to reset to 0 and `pcs`) |
| A new `quantity` | Recorded as an `adjustment` stock movement |
| A product that doesn't exist | 404 |

### Stock and barcodes
| Check | Expected |
|---|---|
| `POST /api/inventory/stock-adjustments` without `locationId` | Uses the only location (it used to be required, with no way to get one) |
| Positive waste; unknown product | 400 |
| `GET /api/inventory/stock-adjustments` | `{items, total, page, pageCount}`, newest first: only `initial`, `restock`, `adjustment`, `waste` (no sales), as `{id, productId, type, quantityDelta, reason, at}` |
| `?type=restock&search=ارز` | Just that product's restocks (search ignores case, accents and hamza); no match is an empty page; `?type=sale` 400 |
| `?pageSize=1&page=999` | The last page |
| `POST /api/inventory/barcodes` twice | `2000000000022`, `2000000000039`: in order, valid EAN-13, skipping `2000000000015` already on a product |

### Delete: `DELETE /api/inventory/:id`
| Check | Expected |
|---|---|
| Archive | 204; gone from the list and the stock history; GET and a second DELETE are 404 |
| Its name and barcode | Free to use again |

### Categories: `/api/categories`
| Check | Expected |
|---|---|
| `GET /api/categories/counts` | `{[categoryId]: n}`; products without a category under `none` |
| `POST` `{name}` | 201 `{id, name}`, name trimmed |
| A taken name (any case) | 409 `category_taken`, `details.existing` is the category that has it |
| Blank or over 60 characters | 400 |
| `PUT /api/categories/:id` `{name}` | Renamed; a taken name 409; unknown id 404 `category_not_found` |
| `DELETE /api/categories` `{ids}` | `{deleted: n}` (unknown ids not counted); their products stay with `categoryId: null`; no ids 400 |
| `?categoryId=none` and `/:id/page?categoryId=none` | Just the products without a category, and their page |

### Cost prices are the owner's alone
| Check | Expected |
|---|---|
| Owner | Sees `unitCost` |
| Manager (`products.view`, `products.edit`) and cashier (`sales.create`) | `unitCost: null` everywhere |
| Manager sends `unitCost` | 403 `cost_owner_only` |
| Manager saves without it | Works; the owner's cost is kept |
| Manager changes the quantity without `stock.adjust` | 403 |
| Manager archives without `products.delete` | 403 |
| Cashier adds, changes stock or archives | 403; can still list categories; sees no stock history |
| Cashier adds, renames or deletes categories | 403; can still read the counts |

### Another business
| Check | Expected |
|---|---|
| Lists, reads, edits or archives these products | Empty list, 404 |
| Uses this business's category | 400 `category_not_found` |
| Renames, deletes or counts this business's categories | 404, `{deleted: 0}`, `{}` |
| Reads this business's stock history | Empty |

### Several locations
| Check | Expected |
|---|---|
| A quantity or stock change without `locationId` | 400 `location_required` |
| With `locationId` | Stock goes there; `quantity` is all locations together |

## What is tested: sales suite (`sales.e2e.ts`)

The suite adds its two products through `POST /api/inventory`: `أرز بسمتي` (kg, costs 1, sells for 2) and `Café Noir` (pcs, costs 0.50, sells for 1.25).

### Setup
| Check | Expected |
|---|---|
| The `sales_api` migration is applied | `sale_days()` exists |
| *(setup)* An owner on the business plan, and the two products | |

### Bad requests
| Check | Expected |
|---|---|
| No token | 401 |
| No items; quantity 0; a price with 3 decimals; a time that isn't ISO | 400 `validation_error` |
| A product that doesn't exist | 400 `product_not_found` |
| A time in the future | 400 `sold_at_future` |
| After all of the above | No sale recorded, stock unchanged |

### Create: `POST /api/sales`
| Check | Expected |
|---|---|
| 2 kg rice at its own price + 3 café at 1 (a discount) | 201, total 7, seller, location, each line's price, cost and line total |
| Stock | Rice −2, café −3 |
| A sale with `soldAt` in the past | 201, at that time |

### Read: `GET /api/sales`
| Check | Expected |
|---|---|
| List | Newest first, with `total`, `page`, `pageCount` |
| `?pageSize=1&page=9` | The last page (page 2), not an empty one |
| `?search=ارز` / `?search=CAFE` / `?search=zzz` | Finds `أرز` / finds `Café` / nothing |
| `?day=2026-12-04` | Finds the sale made at 23:30 UTC on Dec 3, which is Dec 4 in Beirut |
| Bad `day`, `status` or `pageSize` | 400 |
| `GET /api/sales/days` | The days with sales, newest first |
| `GET /api/sales/:id` | The sale; an unknown id is 404; a malformed id is 400 |
| `GET /api/sales/:id/page` | The list page the sale is on, or `null` if the filters leave it out |

### Update: `PUT /api/sales/:id`
| Check | Expected |
|---|---|
| New items for a sale | 200: a corrected sale with a new id and `replacesSaleId` |
| The original | Kept, cancelled, with the reason and `replacedBySaleId` |
| Stock | Only the corrected sale counts |
| Time | The corrected sale keeps the original's `soldAt` |
| Edit a cancelled sale | 400 `sale_already_void` |

### Delete: `DELETE /api/sales/:id`
| Check | Expected |
|---|---|
| Cancel with `{reason}` | 200: the sale, `status: "void"`, reason, who cancelled it and when |
| Stock | Products back in stock |
| Cancel with no body | 200 |
| Cancel twice | 400 `sale_already_void` |
| `?status=void` / `?status=completed` | Cancelled sales are still listed and can be filtered |

### Permissions
| Check | Expected |
|---|---|
| A cashier (`sales.create` only) records a sale | 201, credited to them |
| Cost on the cashier's sale | `unitCost` is `null` for the cashier, `0.5` for the owner |
| The cashier's list | Only their own sales; the owner's sale is 404 to them |
| The owner's list | Includes the cashier's sale |
| The cashier edits or cancels | 403 |
| A member with no role lists or records sales | 403 |
| Another business sees, edits or cancels these sales | Empty list, 404 |

### Several locations
| Check | Expected |
|---|---|
| *(setup)* Plus plan and a second location | |
| A sale without `locationId` | 400 `location_required` |
| With `locationId` | 201 at that location |
| An unknown `locationId` | 400 `location_not_found` |

## Testing by hand

Use Postman, Thunder Client, the VS Code REST Client, or `curl` in Git Bash.

1. Start the backend:
   ```bash
   npm run dev
   ```
   It runs at `http://localhost:5000`.
2. Send the requests below. For every row except 1, 5 and 6, send the header `Authorization: Bearer <token>` with the right person's token.

| # | Request | Body | Notes |
|---|---|---|---|
| 1 | `POST /api/auth/signup` | `{"email":"owner@test.com","password":"password123","organizationName":"Test Shop"}` | If `session` is `null`, confirm the user in Dashboard → Authentication → Users, or turn off **Confirm email** |
| 2 | `POST /api/auth/login` | same email and password | Copy `session.access_token`. This is the owner's token |
| 3 | `GET /api/organizations/me` | | Your business and permissions |
| 4 | `POST /api/roles` | `{"name":"Cashier","permissions":["sales.create"]}` | Copy the role's `id` |
| 5 | `POST /api/invitations` | `{"email":"emp@test.com","roleId":"<role id>"}` | Send the owner's token. Copy the token from `inviteUrl` (`?invite=...`). On the starter plan this returns 402: in the Table editor, set the business's `plan` to `business` first |
| 6 | `POST /api/auth/signup` | `{"email":"emp@test.com","password":"password123","inviteToken":"<token>"}` | The employee joins. Then log them in as in step 2 |
| 7 | `POST /api/roles` with the **employee's** token | anything | 403 |
| 8 | `GET /api/members` | | Both people |
| 9 | `PATCH /api/members/<employee id>` | `{"roleId":null}` | Takes their role away |
| 10 | `DELETE /api/members/<employee id>` | | Removes them and deletes their login |

### Products by hand

Use the owner's token.

| # | Request | Body | Notes |
|---|---|---|---|
| 1 | `POST /api/inventory` | `{"name":"Rice","sku":null,"category":{"newName":"Grains"},"unit":"kg","quantity":10,"reorderLevel":2,"unitCost":1,"unitPrice":2,"expiresOn":null}` | Copy `product.id` and `newCategory.id` |
| 2 | `GET /api/inventory` | | Add `?search=`, `?categoryId=`, `?page=`, `?pageSize=` |
| 3 | `PUT /api/inventory/<id>` | the same body, changed | Send the whole product. Leave out `unitCost` to keep the cost, `quantity` to keep the stock |
| 4 | `POST /api/inventory/stock-adjustments` | `{"productId":"<id>","type":"restock","quantityDelta":5}` | Types: `initial`, `restock`, `adjustment`, `waste` (negative) |
| 5 | `GET /api/inventory/stock-adjustments` | | The stock history. Add `?search=`, `?type=`, `?page=`, `?pageSize=` |
| 6 | `POST /api/inventory/barcodes` | | A new code for a product with none |
| 7 | `DELETE /api/inventory/<id>` | | Archives it |

Only the owner may send `unitCost`, and only the owner gets a number back; everyone else gets `null`.

### Sales by hand

Use the owner's token, and a product id from the steps above.

| # | Request | Body | Notes |
|---|---|---|---|
| 1 | `POST /api/sales` | `{"items":[{"productId":"<product id>","quantity":2}]}` | Uses the product's price. Add `"unitPrice": 1.5` to a line to sell at another price, `"soldAt"` for a past time |
| 2 | `GET /api/sales` | | Add `?search=`, `?day=YYYY-MM-DD`, `?status=void`, `?page=`, `?pageSize=` |
| 3 | `GET /api/sales/days` | | The days for the day filter |
| 4 | `PUT /api/sales/<sale id>` | `{"items":[{"productId":"<product id>","quantity":3}],"reason":"Typo"}` | Returns the corrected sale, with a new id |
| 5 | `DELETE /api/sales/<new sale id>` | `{"reason":"Returned"}` | Cancels it; it stays in the list as `void` |

Every error has this shape:

```json
{ "message": "Text you can show the user", "code": "machine_readable_code", "details": [] }
```

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `my_context()`, `next_barcode()` or `sale_days()` is missing | Migration not applied | `npx supabase db push --remote` |
| `Missing Supabase environment variables` | `.env` incomplete | Fill in `backend/.env` |
| `sign-up returned no session` | `E2E_SIGNUP_VIA_API=1` with **Confirm email** on | Unset the variable, or turn off **Confirm email** |
| `over_email_send_rate_limit` | Same as above: Supabase tried to send confirmation emails | Same fix |
| A 500 with `signup_failed` | The database trigger rejected the sign-up | Check Dashboard → Logs → Postgres |
| `location_required` when recording a sale or changing stock | The business has more than one location | Send `locationId` |
| A check expected 403 and got 200 | A permission check is missing | Check the route's `requirePermission(...)` in `src/routes/` and the RLS policy |

## Adding a check

In `team.e2e.ts`, `inventory.e2e.ts` or `sales.e2e.ts`, add a `step()` inside `run()`, in the section where it belongs. For a new area, copy one of the suites: a suite is a `run()` function passed to `runSuite(title, { fn: "<a database function it needs>" }, run)`, and gets its own `test:` script in `package.json`.

```ts
await step("what should happen, in plain words", async () => {
  const res = await api("POST", "/api/roles", { token: ownerToken, body: { name: "Stock", permissions: [] } });
  expectStatus(res, 201);              // status, and optionally the error code
  equal(res.body.name, "Stock", "name");
});
```

| Helper | What it does |
|---|---|
| `api(method, path, { token?, body? })` | Sends a request to the backend; returns `{ status, body }` |
| `expectStatus(res, status, code?)` | Fails with the full response body if the status or code is wrong |
| `equal(actual, expected, label)` / `check(condition, message)` | Assertions |
| `createOwner("who", "Business name")` | Signs up an owner with their own business and logs in; returns `{ id, email, token, orgId }` |
| `createUser(email, metadata)` / `login(email)` | Make a test user, or get a token. Users are deleted automatically |
| `email("who")` | A unique test email for this run |
| `admin` | The Supabase admin client, for setup only (e.g. changing a plan). Don't use it for the thing being tested |

All helpers come from `harness.ts`. If a step creates a business some other way, pass its id to `trackOrg(id)` so the cleanup deletes it.

## What is tested: admin suite (`admin.e2e.ts`)

| Check | Expected |
|---|---|
| A new sign-up | Status `applying`, no permissions |
| Business routes before approval | 403 `business_not_approved`, with `details.status`; the database refuses too when the API is skipped |
| `GET /api/applications/mine` | Status, whether you're the owner, and (owner only) the latest application |
| `POST /api/applications` with bad fields | 400 `validation_error`, every field listed |
| Sending the application | Status `pending`; the phone is stored without spaces or dashes. Sending again while pending: 409 `status_conflict` |
| Every `/api/admin` endpoint, as someone who isn't a platform admin | 404, as if it didn't exist |
| The signed-in app reading `platform_admin` or `business_application` directly | Nothing comes back |
| The pending list, search by phone digits and by owner email | The business with its application, owner email and counts per status |
| Bad list queries and ids | 400; an unknown business 404 |
| Suspending or un-suspending a pending business | 409 `status_conflict` |
| Decline with a reason, then the owner re-applies | The owner sees the reason; both applications are kept, newest first |
| Approve | The owner can use the app |
| Change the plan | Saved; a bad plan is 400 |
| Staff of the business | See the status, not the application; can't send one |
| Suspend with a reason | Owner and staff are refused and see why |
| Un-suspend | Approved again, reason cleared, data intact |
| `POST /api/admin/businesses` | A business, approved, with its owner; the owner logs in without confirming the email. Bad fields 400 `validation_error`; an email that has an account 409 `already_exists` |

## What is tested: subscriptions suite (`subscriptions.e2e.ts`)

| Check | Expected |
|---|---|
| Payment endpoints, as someone who isn't a platform admin | 404 |
| A new business | Starter, no end date |
| A bad payment (plan, months, amount, currency, method, date) | 400 `validation_error` listing each field; 3 decimals 400 |
| A payment date in the future; an unknown business | 400 `invalid_date`; 404 `business_not_found` |
| 3 months of Business | Plan and paid-until set from today; the owner sees them |
| Paying early for the same plan | The month is added after the current end |
| `GET /api/organizations/me/payments` | The owner gets them without the admin's note; staff get 403 `owner_only` |
| Reading `subscription_payment` or calling `admin_set_plan` from the signed-in app | Refused |
| Voiding | Only the latest (409 otherwise, 404 unknown); the date goes back |
| The date passes | Starter again (paid plan remembered), members kept, listed in `/api/admin/expiring` |
| Paying after it ended | Starts today |
| Setting the plan by hand | No end date; a bad plan is 400 |

## What is tested: assistant suite (`assistant.e2e.ts`)

The model is replaced with `setAssistantModel()` and a script of answers, so the suite needs no API key and costs nothing. It checks: no key gives 503 and Starter gives 402; numbers come from `sales_report` with no costs; the owner is offered every tool and a helper only theirs; unknown tools and bad input are refused back to the model; a refusal and the round limit stop the loop; proposals save nothing until Confirm, can be confirmed once, only by their person, within 15 minutes; cancel; the God dashboard switch and `ASSISTANT_ENABLED=false`; the hourly limit (429); every kind of event is logged and the app can't read the log. Full design: `docs/superpowers/specs/2026-12-14-ai-assistant-design.md`.
