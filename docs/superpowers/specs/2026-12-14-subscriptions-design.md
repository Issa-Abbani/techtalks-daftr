# Part 2: subscriptions with manual payments

Status: built on 2026-12-14 while the user was away, following the decisions agreed in conversation
(manual payments recorded by an admin: cash, OMT, Whish; a paid-until date; back to Starter when it
ends). The choices the conversation didn't settle are listed under **Decisions made without you**.
Change any of them and I'll adjust the code.

## What it does

Businesses pay outside the app: cash, OMT, Whish or a bank transfer. A platform admin records each
payment in the God dashboard, with the plan, the number of months, the amount and how it was paid.
That sets the business's plan and the date it's paid until.

| Who | Sees |
|---|---|
| Platform admin | Business details → **Subscription**: today's plan, paid until, **Record payment**, the payments, **Void** on the latest one. A **Renewals** tab lists paid plans ending within 7 days or that ended in the last 30, soonest first. |
| Owner | Settings → **Plan and payments**: plan, paid-until date, every payment (without the admin's note). A banner on every page from 7 days before the plan ends, and for 30 days after it ended. |
| Staff | Nothing new. The plan page tells them only the owner can see it. |

## Rules

- **Paid until** is the last day a payment covers. Paying for 1 month on 14 Dec covers 14 Dec to 13 Jan.
- **Paying early for the same plan** adds the months after the current end date, so nobody loses
  days by paying early.
- **A different plan, or a plan that already ended,** starts today.
- **When the date passes, the business is on Starter again.** This is worked out whenever it's needed
  (`private.effective_plan`), not by a scheduled job, so it can't be late. The paid plan is
  remembered (`paidPlan`) so the app can say "your Business plan ended".
- **Nothing is deleted on a downgrade.** A business over Starter's limits keeps its products and
  people. It can't add more until it pays again (the existing plan-limit trigger, now using today's plan).
- **Voiding** is for a payment recorded by mistake. Only the latest payment that still counts can be
  voided. The plan and paid-until date go back to what the payment before it gave, or to Starter.
  Voided payments stay in the history, struck through.
- **Setting the plan by hand** (the plan dropdown) gives that plan with no end date. Use it for a
  free pilot or to fix a mistake. The next payment sets a date again.
- Payments can be recorded for **approved or suspended** businesses only (409 otherwise). A
  suspended business that pays isn't un-suspended automatically; that stays a separate decision.
- Amount > 0 with at most 2 decimals; USD or LBP; 1 to 24 months; the payment date can't be in the
  future; reference up to 100 characters; note up to 500.

## Database (`supabase/migrations/20261214130000_subscriptions.sql`)

- `organization.paid_until date` (null: no end date).
- `subscription_payment`: plan, months, amount, currency, method, reference, note, paid_on,
  period_start, period_end, recorded_by, voided_at / voided_by / void_reason. RLS on, and no access
  for the signed-in app: the backend's secret key only.
- `private.effective_plan(plan, paid_until)`; `enforce_plan_limit()` and `my_context()` use it.
  `my_context()` adds `paidPlan` and `paidUntil`.
- Service-role functions: `admin_record_payment`, `admin_void_payment`, `admin_set_plan`,
  `admin_expiring(days)`. `admin_business` adds `payments`.
- `my_payments()` for the owner (403 `owner_only` for staff).

## API

| Endpoint | Who | What |
|---|---|---|
| `POST /api/admin/businesses/:id/payments` | Platform admin | `{ plan, months, amount, currency, method, reference?, note?, paidOn? }` → 201, the business with its payments |
| `POST /api/admin/businesses/:id/payments/:paymentId/void` | Platform admin | `{ reason? }`. 409 if it isn't the latest; 404 `payment_not_found` |
| `GET /api/admin/expiring?days=7` | Platform admin | `{ items }`, soonest first |
| `PATCH /api/admin/businesses/:id/plan` | Platform admin | Now also clears the paid-until date |
| `GET /api/organizations/me/payments` | Owner | `{ items }`, newest first |
| `GET /api/organizations/me` | Everyone | `organization.plan` is today's plan; adds `paidPlan`, `paidUntil` |

## Decisions made without you

1. **No scheduled job.** Expiry is computed live. This is simpler, and there's nothing to set up
   in Supabase (no pg_cron). The stored `plan` keeps saying what was paid for.
2. **The reminder is a banner, not an email or WhatsApp message.** There's no email sending in the
   backend yet. The God dashboard's Renewals tab is the admin's list of people to call.
3. **Changing plan mid-period starts the new plan today.** The days left on the old plan aren't
   credited. The admin can adjust the amount by hand.
4. **Prices aren't stored.** The admin types the amount. Add a price list later if you want
   suggested amounts.
5. **Months offered in the form:** 1, 2, 3, 6, 12 or 24. The API takes any number from 1 to 24.
6. **Paying doesn't un-suspend.** If you suspend for non-payment, un-suspend after recording it.

## Tests

- Database (PGlite, local): every rule above, including expiry, limits after expiry, voiding and
  the access checks.
- Backend, against the real Supabase project: `npm run test:subscriptions`.
- Browser (sample data): `tests/e2e/approval.spec.ts`, the "plan and payments" and "God dashboard
  payments" groups, in all three languages.
- Unit: `tests/unit/billing.test.mts` (when the reminder shows, amount format).
