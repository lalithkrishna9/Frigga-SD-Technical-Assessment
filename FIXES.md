# What changed (maps to the bug report)

Verified with: 26 API tests against a real MongoDB, 11 client tests (unit + component), and a production client build.

## Security and bugs
| # | Issue | Fix |
|---|---|---|
| 1 | Default JWT secret in production | `config.js` throws at startup in production unless `JWT_SECRET` (32+ chars) and `MONGODB_URI` are set |
| 2 | 32-bit invite codes, no join rate limit | 10-char codes (about 50 bits, no ambiguous characters); failed joins limited to 10 per 15 min per IP; legacy 8-char codes still work |
| 3 | In-memory rate limiter on serverless | MongoDB-backed store (TTL index), fails open; plus per-account+IP login limiter (failures only), reset-request limiter, and a cheap in-memory coarse limiter |
| 4 | Malformed/oversized JSON gave 500 | Error handler honours 4xx statuses: 400 "Malformed JSON body", 413 |
| 5 | Login timing / enumeration | bcrypt always runs (dummy hash for unknown emails); password reset returns the same answer for any email. Registration still reports duplicates (needs email verification to fix) |
| 6 | Tokens unrevocable, user not checked | `requireAuth` loads the user and checks a `tokenVersion`; password change/reset and "Log out everywhere" revoke sessions; sliding daily refresh; HS256 pinned |
| 7 | Contribution gaming | Per-group `approvalsRequired` (1-3 distinct reviewers), owner role, creator/owner-only edit and delete, edits to tasks under review reset votes, full audit trail in history |
| 8 | Misleading 403 on unclaimed proof | Returns 409 "Claim the task before submitting proof" |
| 9 | Password limit in characters | Enforced in bytes (72) |
| 10 | DB before limiter/health | `/api/health` is DB-independent; `/api/health/ready` reports DB state |
| 11 | No DB timeout | `serverSelectionTimeoutMS: 5000`, `bufferCommands: false` |
| 12 | No security headers | `helmet()` |
| 13 | Inert `required` on members | Removed, members indexed |

## Client
1. No more "Loading..." flash: first load only; later refreshes are silent and keep the board mounted.
2. 401 mid-session returns to the login screen with "Your session expired".
3. `VITE_API_URL` is honoured in production builds.
4. Busy state is tracked per task (and per action), no more early re-enabling.
5. Friendly status labels everywhere.
6. Rejected submissions (link and note) are shown in task history.
7. Board polls every 20s and on tab focus; "Needs my review" badge and filter.

## Tests and hygiene
- Tests use a dedicated DB (`taskmaster_test`) and refuse to run if the name lacks "test".
- New tests cover every item above and every new feature, including concurrent approvals.
- Client: vitest + Testing Library tests (session expiry, no-flash refresh, settings).
- GitHub Actions CI (server tests with Mongo service, client tests, client build).
- README updated (features, API table, config, security notes, honest limitations). Screenshot/demo placeholders are left for you to fill in.
- `vite.config.js` reformatted. `.code0/` left in place (your call).

## New features
Release (unclaim) tasks; edit and delete tasks; description and due date (with overdue flag); leave group, remove member, transfer ownership, regenerate invite, delete group; activity feed; per-member task counts and share of points; CSV export (formula-injection safe); filters, pagination; change password, forgot/reset password by email (SMTP optional), log out everywhere.

## Not done (needs external services or is a product decision)
Email verification, email/push notifications, points-over-time chart, websockets, optimistic UI, and the README screenshots/demo link.
