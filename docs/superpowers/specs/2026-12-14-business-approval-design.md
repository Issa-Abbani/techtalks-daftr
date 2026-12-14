# Business approval and the God dashboard (Part 1)

Status: design approved in conversation on 2026-12-14. Part 2 (subscriptions and manual payments) gets its own spec.

## Goal

A business owner who signs up can't use Daftr until the platform owner approves them. After signing up (and confirming their email), the owner fills an application form. The platform owner reviews applications on a private "God dashboard" and approves or declines them, can later suspend or un-suspend a business, and can change its plan.

## The owner's journey

1. Sign up (email, password, business name), then confirm the email with the 6-digit code.
2. Land on `/[lang]/apply`, not the app. Every app page sends them there until the business is approved.
3. Fill the application form and submit it:
   - Owner's full name (required, 1–120 characters)
   - Phone number with country code (required, `+` then 6–15 digits, e.g. `+96170123456`)
   - Business type (required): café, grocery or mini-market, pharmacy, bakery, clothing, other
   - City or address (required, 1–200 characters)
   - Number of employees (optional): just me, 2–5, 6–20, more than 20
   - Anything else we should know? (optional, up to 1000 characters)
4. `/apply` then shows "Your application is being reviewed". Logging out and in again shows the same screen.
5. Approved: the next visit opens the dashboard as usual.
6. Declined: `/apply` shows "Your application was declined", the reason if one was given, and the form filled in with the last answers to edit and send again. There is no limit on re-applying.
7. Suspended: the owner and their staff see "This business is suspended. Contact us." with no form. Data is kept.

Staff invited by an approved business never see the form. Inviting already needs the business to work normally, so a business that isn't approved can't invite anyone.

No emails are sent about decisions in Part 1: people see the result when they next open the app.

## Business status

A new column `organization.status`, an enum `business_status`:

| Status | Meaning | Who sets it |
|---|---|---|
| `applying` | Signed up, no application sent yet | Sign-up (new businesses start here) |
| `pending` | Application sent, waiting | The owner, by submitting |
| `approved` | Can use Daftr | The platform admin |
| `declined` | Refused; the owner may re-apply (back to `pending`) | The platform admin |
| `suspended` | Turned off by the platform admin | The platform admin (un-suspend returns it to `approved`) |

The migration sets every existing business to `approved`, so the demo data and current users keep working. Sign-up through an invitation joins an existing business and doesn't change its status.

Allowed changes: `applying → pending`, `declined → pending` (owner); `pending → approved | declined`, `approved → suspended`, `suspended → approved` (admin). Anything else is refused with 409 `status_conflict`.

## Data

**`business_application`**: one row per submission, so earlier attempts and their reasons stay visible.

- `id`, `org_id` (references `organization`, on delete cascade), `submitted_by` (the owner's user id), `submitted_at`
- `owner_name`, `phone`, `business_type` (enum `business_type`: `cafe`, `grocery`, `pharmacy`, `bakery`, `clothing`, `other`), `city`, `employees` (nullable, enum `employee_range`: `1`, `2-5`, `6-20`, `20+`), `notes` (nullable)
- `decision` (nullable: `approved` or `declined`), `decision_reason` (nullable, up to 500 characters), `decided_by`, `decided_at`
- At most one undecided application per business (a partial unique index on `org_id` where `decision is null`).

**`organization`** also gains `suspended_reason` (nullable, up to 500 characters), `suspended_at` and `suspended_by`, set on suspend and cleared on un-suspend.

**`platform_admin`**: `user_id` (primary key, references `auth.users`, on delete cascade) and `created_at`. Row level security is on with no policies, so only the backend's secret key can read or write it. Adding an admin is one SQL insert.

## Who is the platform admin

The backend checks every `/api/admin` request: the signed-in user must be in `platform_admin`.

While the site is being built, a backend setting opens it to everyone for testing: `ADMIN_OPEN_FOR_TESTING=true` in `backend/.env`. With it on, any signed-in user counts as a platform admin. It is off unless set. The backend prints a warning at start-up while it's on, and the README says to turn it off, and to add the real admin to `platform_admin`, before real businesses sign up. With it on, anyone with an account can see every applicant's phone number and approve or suspend any business: acceptable for demo data only.

Anyone who isn't an admin gets 404 from every `/api/admin` endpoint, so the dashboard's existence isn't revealed.

## Enforcement

The database is the final guard, so a direct API call can't get around the screens:

- `private.has_permission()`, which every business table's row level security policy uses, returns false when the user's business isn't `approved`. So a business that isn't approved can't read or change products, stock, sales, categories, team, roles or invitations. During implementation, every policy is checked to make sure none bypasses `has_permission()`. The owner can still read their own `organization` row, which shows the status.
- `my_context()` (behind `GET /api/organizations/me`) also returns `organization.status`, `suspendedReason`, and whether the user is a platform admin.
- The backend's `loadContext` answers 403 `business_not_approved` (with `details.status`) for business routes when the business isn't approved, so the frontend gets a clear error instead of empty lists. `/api/auth`, `/api/organizations/me` and `/api/applications` stay open.
- Admin endpoints use the secret-key client after the admin check, because they act across businesses.

## API

Owner (signed in, the business owner):

- `GET /api/applications/mine` returns `{ status, suspendedReason, application }`, where `application` is the latest one (with its decision and reason) or null.
- `POST /api/applications` takes the form fields and records a new application. The business must be `applying` or `declined`, and becomes `pending`. Members who aren't the owner get 403.

Admin (signed in, a platform admin):

- `GET /api/admin/me` returns 200 for an admin, 404 for anyone else. The frontend uses it to show the God dashboard link.
- `GET /api/admin/businesses?status=pending&search=&page=1` returns one page of businesses (20 per page) with each business's latest application, owner email and status, plus `counts` per status. Pending is oldest first; the other tabs are newest first. The search matches the business name, owner name, phone or email.
- `GET /api/admin/businesses/:id` returns the business (name, plan, status, created at, member count), the owner's email and sign-up date, and every application, newest first.
- `POST /api/admin/businesses/:id/approve`, `POST .../decline { reason? }`, `POST .../suspend { reason? }`, `POST .../unsuspend`
- `PATCH /api/admin/businesses/:id/plan { plan }` sets `starter`, `business` or `plus`. A business already over the new plan's limits keeps what it has; the limits stop it adding more, as today.

Errors use the API's usual shape `{ message, code, details }`: 400 `validation_error`, 404 `business_not_found`, 409 `status_conflict`.

## Screens

All new text is in English, Arabic and French, and pages follow the app's existing patterns (Ledger design, phone-first, 44px tap targets, right-to-left for Arabic).

**`/[lang]/apply`** (owner): the form, "being reviewed", "declined" with the pre-filled form, or "suspended". Staff of a business that isn't approved see a short message to ask the owner, with no form. It has a Log out button.

**The gate**: the app layout's session check (`SessionGate`) also reads `me.organization.status`. If it isn't `approved`, every app page sends the person to `/apply`. An approved business that opens `/apply` is sent to the dashboard.

**`/[lang]/admin`** (God dashboard): a "God dashboard" link in the account menu, shown only when `GET /api/admin/me` says so.

- Tabs: Pending, Approved, Declined, Suspended, each with its count, plus search.
- Rows: business name, owner's name, phone, business type, city, date applied.
- Opening a business shows every field, the owner's email and sign-up date, earlier attempts with their reasons, a tap-to-call phone link, a WhatsApp button (`https://wa.me/<digits>`), the plan dropdown, and the actions for its status:
  - Pending: Approve; Decline (optional reason)
  - Approved: Suspend (optional reason)
  - Suspended: Un-suspend
  - Declined: none (it's waiting for the owner)

The new screens get backend API modules (`lib/applications-api.ts`, `lib/admin-api.ts`) and, like the existing screens, in-memory sample versions for sample builds (`NEXT_PUBLIC_DATA_SOURCE=sample`) and the browser tests. In a sample build the gate is off, as now.

## Testing

- Backend e2e (`backend/tests/admin.e2e.ts`, using the existing harness):
  - a new sign-up starts `applying` and is refused business data with 403 `business_not_approved`
  - submitting moves it to `pending`, and form validation errors are 400
  - a non-admin gets 404 on every admin endpoint; an admin (added to `platform_admin` by the test) can list, search, approve, decline with a reason, suspend and un-suspend, and change the plan
  - a declined owner sees the reason, re-applies, and both applications are listed
  - a suspended business is refused its data again, and staff of a suspended business are refused too
  - existing approved businesses keep working: the current team, inventory and sales suites still pass
  - status changes that aren't allowed answer 409
- Frontend: unit tests for the form's checks; Playwright tests on the sample build for `/apply` (each state) and `/admin` (tabs, search, approve, decline, suspend, plan); i18n coverage for the new strings.
- A browser run against the real backend: sign up, apply, approve as admin, and the owner reaching the dashboard.

## Out of scope (Part 2 or later)

- Subscriptions, payments, paid-until dates, trials, reminders and automatic downgrades: Part 2.
- Emails to owners about decisions.
- More than one level of admin, or an audit log beyond the decision fields.
