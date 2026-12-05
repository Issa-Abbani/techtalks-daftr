# Backend tests

These tests cover creating a business, roles and permissions, inviting employees, and managing members.

| File | What it is |
|---|---|
| [`e2e.ts`](e2e.ts) | End-to-end test: 57 checks run against the real Supabase project |
| [`tsconfig.json`](tsconfig.json) | Lets `tsc` type-check the tests with the code they import, without putting tests in `dist/` |

## Quick start

From `backend/`:

```bash
npm install
npm test             # type-check, then run the end-to-end test
npm run test:e2e     # only the end-to-end test
npm run test:typecheck
```

A passing run ends with `All 57 checks passed.` and exit code 0. A failing run prints which check failed and the response it got, then exits with code 1.

## Before you run it

1. **`backend/.env` is filled in.** Copy `backend/.env.example` and set:
   - `SUPABASE_URL`
   - `SUPABASE_KEY`: the secret key, `sb_secret_...`
   - `SUPABASE_PUBLISHABLE_KEY`: `sb_publishable_...`
   - `FRONTEND_URL`
2. **The database is up to date.** The test checks this first and stops, without creating anything, if a migration is missing. To apply migrations, run this from the repo root:
   ```bash
   npx supabase db push --remote
   ```
3. You don't need to start the backend. The test starts the Express app itself on a random free port, so it won't clash with `npm run dev` on port 5000.

## What happens when it runs

```
tests/e2e.ts
  ├─ starts src/app.ts on a random port
  ├─ sends HTTP requests to it, like the frontend does
  │     └─ backend → Supabase (auth, RLS policies, database functions)
  └─ deletes everything it created
```

The test runs against the **real Supabase project** in `.env`, not a mock, so it also checks the database's access rules (RLS policies), triggers and functions.

**Test data.** Every user it creates has an email like `e2e-<run id>-owner@example.com`. Every business is named `E2E ...`.

**Cleanup.** When the run ends, it deletes the businesses it created, which also deletes their roles, invitations and members, and then deletes the test logins. This happens whether the run passed, failed or was stopped with Ctrl+C. If a run is killed hard, for example by closing the terminal, you can delete leftovers in the Supabase dashboard:
- **Authentication → Users:** search for `e2e-`.
- **Table editor → organization:** names starting with `E2E`.

**Order.** The steps run in order and the run stops at the first failure, because later steps use what earlier ones created: the owner's token, the role id, the invite link.

## How test users are created

| Mode | How | When to use |
|---|---|---|
| default | Supabase admin API, already confirmed | Always works. No emails are sent. |
| `E2E_SIGNUP_VIA_API=1` | `POST /api/auth/signup`, like a real visitor | Only when **Confirm email** is off in Supabase (Authentication → Providers → Email) |

Both modes run the same database trigger with the same sign-up data. In the default mode, the backend's sign-up checks (validation, invite token, email match) are still tested by sending bad sign-ups, which are rejected before an account is made.

```bash
# PowerShell
$env:E2E_SIGNUP_VIA_API="1"; npm run test:e2e
# Git Bash
E2E_SIGNUP_VIA_API=1 npm run test:e2e
```

## What is tested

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
| Sign-up with a bad email and a short password | 400 `validation_error`, listing both fields |
| Sign-up with neither a business name nor an invite token | 400 `validation_error` |
| `POST /api/invitations/lookup` with an unknown token | 404 `invitation_invalid` |
| Sign-up with an unknown invite token | 404 `invitation_invalid`, no account made |
| Login with a wrong password | 401 |

### The owner creates a business
| Check | Expected |
|---|---|
| Sign up with `organizationName`, then log in | Business created, access token returned |
| `GET /api/organizations/me` | Business name, `starter` plan, `role: "owner"`, all 9 permissions |
| `PATCH /api/organizations/me` `{name, currency: "LBP"}` | 200, both changed |
| `PATCH /api/organizations/me` `{}` | 400 |
| `PATCH /api/organizations/me` `{currency: "EUR"}` | 400 |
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

Every error has this shape:

```json
{ "message": "Text you can show the user", "code": "machine_readable_code", "details": [] }
```

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `my_context() is missing` | Migration not applied | `npx supabase db push --remote` |
| `Missing Supabase environment variables` | `.env` incomplete | Fill in `backend/.env` |
| `sign-up returned no session` | `E2E_SIGNUP_VIA_API=1` with **Confirm email** on | Unset the variable, or turn off **Confirm email** |
| `over_email_send_rate_limit` | Same as above: Supabase tried to send confirmation emails | Same fix |
| A 500 with `signup_failed` | The database trigger rejected the sign-up | Check Dashboard → Logs → Postgres |
| A check expected 403 and got 200 | A permission check is missing | Check the route's `requirePermission(...)` in `src/routes/` and the RLS policy |

## Adding a check

In `e2e.ts`, add a `step()` inside `run()`, in the section where it belongs:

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
| `createUser(email, metadata)` / `login(email)` | Make a test user, or get a token. Users are deleted automatically |
| `email("who")` | A unique test email for this run |
| `admin` | The Supabase admin client, for setup only (e.g. changing a plan). Don't use it for the thing being tested |

If a step creates a business some other way, add its id to `createdOrgIds` so the cleanup deletes it.
