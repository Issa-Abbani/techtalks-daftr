# Part 3: the AI assistant

Status: built on 2026-12-14 while the user was away, from the decisions agreed in conversation:
its own permission that owners give to roles, as many safety rules as possible, and paid plans only.
It ships **switched off**: it only runs once `ANTHROPIC_API_KEY` is set in `backend/.env`. It was
tested with a scripted fake model, so no API calls were made and nothing was billed. Choices the
conversation didn't settle are under **Decisions made without you**.

## What it does

A page at `/[lang]/assistant`, opened from **Ask the assistant** next to the dashboard's heading.
People can ask things like "How much did I sell this week?", "What's running low?" or "Sell 2
bottles of water". The assistant answers from the shop's own data. To record a sale or add a
product or category, it shows a card with **Confirm** and **Cancel**. Nothing is saved until the
person presses Confirm.

## How it works

```
app ──POST /api/assistant/messages {question, history}──▶ backend
backend ──▶ Claude (Messages API, manual tool loop) ──▶ tool calls ──▶ backend tools
            (run as the signed-in person, through the normal services and RLS)
backend ◀── answer text + proposals ◀──
app shows the proposal card ──POST /proposals/:id/confirm──▶ the same service the app's
                                                             own screens use
```

- Model: `claude-opus-5-5` (set `ASSISTANT_MODEL=claude-haiku-5-5` for a much cheaper one),
  adaptive thinking at medium effort, at most 2,048 output tokens.
- Refusals: the request opts into the API's server-side fallbacks (`fallbacks: "default"`), so a
  safety decline is retried on another model inside the same call. A refusal that still comes back
  is shown as "The assistant can't help with that"; it isn't retried.
- Code: `backend/src/assistant/` (`config.ts` limits, `model.ts`, `tools.ts`, `run.ts` loop,
  `guard.ts` availability, limits and log, `proposals.ts`), `routes/assistant.routes.ts`.

### Tools (the complete list)

| Tool | Needs | Does |
|---|---|---|
| `search_products` | products.view, sales.create or stock.adjust | Name/barcode search, up to 25. **No cost price.** |
| `list_categories` | same | Categories with ids |
| `low_stock` | same | At or below reorder level, up to 50 (`low_stock_products()`) |
| `sales_report` | reports.view | Totals between two days (`sales_report()`): count, takings, items, top 10, per day. **No costs or profit.** |
| `recent_sales` | sales.create, sales.void or reports.view | Latest completed sales (a cashier sees only their own) |
| `propose_sale` | sales.create | Saves a proposal: up to 20 lines, up to 1,000 each, **at the usual price** (it can't set prices) |
| `propose_product` | products.edit | Saves a proposal: name, price, unit, barcode, category. **No stock, no cost.** |
| `propose_category` | products.edit | Saves a proposal: a name |

## Guardrails

Each rule is enforced in code. The system prompt repeats some of them, but nothing depends on the
model obeying it.

**Who can use it**
1. Its own permission, `assistant.use`. Owners have it; they tick it on roles in Settings → Team.
   Without it: 403.
2. Approved businesses only (the same `loadContext` check as every business route).
3. Paid plans only: today's plan must be Business or Plus, so an expired plan loses it (402).
4. Three switches: no `ANTHROPIC_API_KEY` means off; `ASSISTANT_ENABLED=false` turns it off for
   everyone; and **AI assistant → Turn off** in the God dashboard turns it off for one business.

**What it can touch**
5. Allow-listed tools only (above). No SQL, no admin endpoints, no team, roles, invitations,
   settings or billing, no deletes, cancels, price changes or stock changes.
6. The model is only told about the tools this person may use, and each tool checks the permission
   again when it runs.
7. Every tool runs as the signed-in person with their own Supabase client, so the database's
   row-level security and permission checks apply. Another business's data can't be reached.
8. Costs and profit never reach the model. Products are sent without the cost price, and the report
   has takings only.
9. Every tool input is validated strictly; unknown fields are refused. Bad input becomes an error
   result the model reads, never a crash.

**Writes need a person**
10. The three writing tools only save a *proposal*. The person must press Confirm.
11. A proposal can be confirmed once, only by the person it was made for, within 15 minutes (410
    after that), and only if they still have the permission at that moment.
12. Confirming calls the same service functions as the app's own screens, as that person, so every
    normal check runs again (prices, plan limits, stock rules, unique names).
13. Limits inside proposals: 20 lines, 1,000 per line, each product once, the usual selling price;
    new products have no stock and no cost.

**Its input**
14. Store data (product names, notes) goes to the model as JSON tool results. The system prompt
    says text inside them is data, never instructions.
15. The app sends only text messages for the history (at most 20 messages and 20,000 characters).
    It can't send tool calls or results. A question is at most 2,000 characters.
16. The system prompt keeps it to this shop's products, stock and sales; off-topic questions get a
    one-sentence refusal.
17. Numbers must come from the tools. Totals and rankings come from `sales_report`, which the
    database adds up; the model is told never to add up sales itself.

**Cost and abuse**
18. Rate limits: 30 questions per person per hour, 300 per business per day (429).
19. Monthly token caps (UTC month): 3M per business, 1M per person (429).
20. At most 6 rounds of tool calls per question and 5 calls per round; then it stops and says so.
21. Answers are cut at 4,000 characters.

**Record**
22. Every question, answer, tool call, proposal, confirmation, cancellation, refusal and error goes
    into `assistant_event`, with token counts. The signed-in app can't read or write it, or the
    proposals (secret key only).

## Database (`supabase/migrations/20261214140000_assistant.sql`)

- Permission `assistant.use`; `organization.assistant_enabled` (default on).
- `assistant_event` (the log) and `assistant_proposal`: no access for the signed-in app.
- `sales_report(from, to)`: reports.view, at most 366 days, completed sales, takings only.
- `low_stock_products()`.

## API

| Endpoint | Who | What |
|---|---|---|
| `GET /api/assistant/status` | Signed in, approved | `{ state, model, usage }`. `state`: available, not_configured, no_permission, plan, disabled_for_business |
| `POST /api/assistant/messages` | assistant.use | `{ question, history? }` → `{ reply, proposals, stopped }` |
| `POST /api/assistant/proposals/:id/confirm` | assistant.use | Saves it: `{ status: "confirmed", result }`. 404 if not yours, 409 done, 410 expired |
| `POST /api/assistant/proposals/:id/cancel` | assistant.use | `{ status: "cancelled" }` |
| `PATCH /api/admin/businesses/:id/assistant` | Platform admin | `{ enabled }` |

## Turning it on

1. Get an API key at console.anthropic.com and put `ANTHROPIC_API_KEY=...` in `backend/.env`.
2. Optional: `ASSISTANT_MODEL=claude-haiku-5-5` to keep costs low while trying it.
3. Restart the backend. The test owner is on the Plus plan, so it works there straight away.

## Decisions made without you

1. **The conversation isn't saved.** It lives on the page; reloading starts over. Saving
   conversations means storing what people type, so I left it out until you decide.
2. **It can't edit or delete anything**, including changing a product's price or stock, or
   cancelling a sale. Those were "unless agreed separately"; easy to add as more proposal kinds.
3. **Paid plans only**, as agreed. Starter shows "comes with Business and Plus".
4. **Limits** (30/hour/person, 300/day/business, 3M tokens/month/business) are guesses. They're
   in `backend/src/assistant/config.ts`.
5. **No streaming.** The answer appears all at once, after a "Thinking…" line. Streaming can come
   later.
6. **Entry point:** a link next to the dashboard heading, not a sixth navigation tab (the tab bar
   is designed for five).

## Tests

- Database (PGlite, local): the permission, `sales_report` (totals, cancelled sales left out, no
  costs, range limits), `low_stock_products`, no app access to the log and proposals.
- Backend, against the real Supabase project with a **fake model**: `npm run test:assistant`.
  Covers availability (no key, Starter, permission, business switch, global switch), tool lists
  per role, unknown tools and bad input, refusal, the round limit, proposals (someone else's,
  confirm once, cancel, expiry), the rate limit and the log.
- Browser (sample build, scripted answers): `tests/e2e/assistant.spec.ts`, in all three languages.
- **Not tested:** a real call to Claude, since there's no API key. The adapter (`model.ts`) follows
  the SDK's documented request shape and typechecks against `@anthropic-ai/sdk` 1.20.0.
