# Receipts

Receipts helps student project teams make contributions visible. Teammates create and claim tasks, submit proof of their work, and review one another's submissions. Approved work contributes to each member's score.

## Features

- Register, log in, restore a cookie-backed session, and log out (this device or everywhere).
- Change password, and reset a forgotten password by email link.
- Create groups and invite teammates with a 10-character code. Owners can regenerate the code, rename the group, transfer ownership, remove members, or delete the group; members can leave.
- Create weighted tasks (with optional description and due date), claim them, release them, edit and delete them (creator or owner only, never once approved).
- Submit a link or note as proof and request peer review. Owners choose how many distinct teammates must approve (1 to 3) before a task counts; the claimant can never review their own work.
- Review approved points per member (with task counts and share of the total), a per-task history that includes rejected submissions, and a group activity feed.
- Filter tasks by status or assignee, jump to "Needs my review", and page through long boards. The board refreshes itself so teammates' changes appear without a reload.
- Export scores or tasks as CSV for instructors.

## Architecture

The app has a React single-page client and an Express 5 JSON API backed by MongoDB. The client calls API routes under `/api`; the API uses Mongoose models for users, groups, and tasks. Authentication uses bcryptjs password hashes and a JWT stored in an HTTP-only cookie. Zod validates request data, and Express middleware handles authentication and errors.

```text
Browser (React + Vite)
        | JSON requests and HTTP-only session cookie
        v
Express API (/api) ---- Mongoose ---- MongoDB
```

## Screenshots and demo

Screenshots will be added here when available:

- `docs/screenshots/sign-in.png` — sign-in and registration
- `docs/screenshots/group-dashboard.png` — group tasks, scores, and history
- `docs/screenshots/task-review.png` — proof review

**Demo video:** [Watch the Receipts demo](#demo-video-link-todo) (link to be added).

## Requirements

- Node.js and npm
- MongoDB running locally, or a MongoDB connection URI

By default, the API connects to `mongodb://127.0.0.1:27017/receipts`.

## Configuration

The API loads environment variables from `server/.env` when present. These settings are supported:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | API server port |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/receipts` | MongoDB connection string |
| `JWT_SECRET` | development-only placeholder | Secret used to sign session tokens. **Required in production** (at least 32 random characters); the API refuses to start without it |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Allowed browser client origin |
| `NODE_ENV` | `development` | `production` enables secure cookies and strict startup checks (`JWT_SECRET` and `MONGODB_URI` required) |
| `SMTP_URL` | _(empty)_ | Optional SMTP connection URL (for example `smtp://user:pass@host:587`) used for password-reset emails. Without it, reset links are printed to the server console in development and nothing is sent in production |
| `MAIL_FROM` | `Receipts <no-reply@receipts.local>` | From address for emails |
| `TEST_MONGODB_URI` | `mongodb://127.0.0.1:27017/receipts_test` | Database used by `npm --prefix server test`. The name must contain `test` |
| `VITE_API_URL` | `http://localhost:4000/api` in dev, `/api` in production builds | Client API base URL. When set it is used in every build, which allows hosting the client and API on different origins |

## Install and run locally

1. Start MongoDB and create `server/.env` if you need to override the defaults. For example:

   ```env
   MONGODB_URI=mongodb://127.0.0.1:27017/receipts
   JWT_SECRET=replace-with-a-private-development-secret
   ```

2. Install each package's dependencies from the repository root:

   ```sh
   npm --prefix server install
   npm --prefix client install
   ```

3. Start the API in one terminal:

   ```sh
   npm --prefix server start
   ```

4. Start the Vite client in another terminal:

   ```sh
   npm --prefix client run dev
   ```

5. Open the URL printed by Vite, normally `http://localhost:5173`.

For API development with automatic restarts, use `npm --prefix server run dev` instead of the API start command.

## API overview

All routes are prefixed with `/api`.

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/health`, `/health/ready` | Liveness (no database) and readiness (database connected) |
| `POST` | `/auth/register` | Create an account and session |
| `POST` | `/auth/login` | Start a session (failed attempts are rate limited per account) |
| `GET` | `/auth/me` | Restore the current session's user |
| `POST` | `/auth/logout` | Clear the session cookie |
| `POST` | `/auth/logout-all` | Revoke every session on every device |
| `POST` | `/auth/password` | Change password (signs out other sessions) |
| `POST` | `/auth/forgot-password` | Email a one-hour reset link (same response whether or not the account exists) |
| `POST` | `/auth/reset-password` | Choose a new password with a reset token |
| `GET` | `/groups` | List the signed-in user's groups |
| `POST` | `/groups` | Create a group |
| `POST` | `/groups/join` | Join a group with an invite code (failed attempts are rate limited) |
| `PATCH` | `/groups/:groupId` | Owner: rename, set `approvalsRequired`, or transfer ownership (`ownerId`) |
| `DELETE` | `/groups/:groupId` | Owner: delete the group and its tasks |
| `POST` | `/groups/:groupId/invite/regenerate` | Owner: replace the invite code |
| `POST` | `/groups/:groupId/leave` | Leave a group (your unfinished tasks return to the board) |
| `DELETE` | `/groups/:groupId/members/:userId` | Owner: remove a member |
| `GET` | `/groups/:groupId/activity` | Recent activity across all tasks |
| `GET` | `/groups/:groupId/export.csv?view=scores\|tasks` | CSV export |
| `GET` | `/groups/:groupId/tasks` | List tasks with `status`, `assignee` (`me`, `none`, or a user id), `awaitingMyReview`, `page`, `limit`; also returns scores, status counts, and your review queue size |
| `POST` | `/groups/:groupId/tasks` | Create a task (`title`, `weight`, optional `description`, `dueDate`) |
| `PATCH` | `/groups/:groupId/tasks/:taskId` | Edit a task (creator or owner, not once approved) |
| `DELETE` | `/groups/:groupId/tasks/:taskId` | Delete a task (creator or owner, not once approved) |
| `POST` | `/groups/:groupId/tasks/:taskId/claim` | Claim an available task |
| `POST` | `/groups/:groupId/tasks/:taskId/unclaim` | Release a claimed task (claimant or owner) |
| `POST` | `/groups/:groupId/tasks/:taskId/proof` | Submit proof for a claimed task |
| `POST` | `/groups/:groupId/tasks/:taskId/review` | Approve or request changes to submitted work |

Send JSON request bodies for create, join, proof, and review actions. The browser sends the `token` HTTP-only cookie for authenticated requests.

## Development with Code0

This project is maintained in Code0. Use the repository's work item and approved plan for scoped changes, make changes on the assigned branch, and record task progress and evidence as you complete each step. Keep README-only documentation work in this file; update implementation files only when a work item calls for code changes.

## Tests and build

Run the API tests, client tests, and client build from the repository root:

```sh
npm --prefix server test
npm --prefix client test
npm --prefix client run build
```

The API tests need a running MongoDB. They use a separate database (`receipts_test` by default, or `TEST_MONGODB_URI`) and refuse to run if its name does not contain `test`, because they empty the users, groups, and tasks collections. A GitHub Actions workflow (`.github/workflows/ci.yml`) runs all three commands on every push and pull request.

## Security notes

- In production the API will not start without a strong `JWT_SECRET` and an explicit `MONGODB_URI`.
- Sessions are HS256 JWTs in an HTTP-only cookie. They are refreshed daily while in use, and are revoked by changing the password, resetting it, or "Log out everywhere".
- Rate limits are stored in MongoDB, so they hold across serverless instances. Login failures are limited per account and IP; failed invite-code guesses are limited per IP.
- Responses carry standard security headers (via `helmet`). Passwords are limited to 72 bytes because bcrypt ignores anything longer.

## Known limitations

- Email verification is not implemented, so registration still reveals whether an email is already registered (the login and reset flows do not).
- Notifications are in-app only (a "Needs my review" badge); there are no email or push notifications.
- Updates arrive by polling every 20 seconds and when the tab regains focus, not over websockets, and the UI is not optimistic.
- Scores show totals and share per member, not points over time.
- Browser-level end-to-end tests are not included; the client has unit and component tests with a mocked API.
- Production deployment and database operations are not documented in detail.
- The screenshot files and demo video link above are placeholders until assets are supplied.
