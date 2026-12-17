# Receipts

Receipts helps student project teams make contributions visible. Teammates create and claim tasks, submit proof of their work, and review one another's submissions. Approved work contributes to each member's score.

## Features

- Register, log in, restore a cookie-backed session, and log out.
- Create groups and invite teammates with an eight-character code.
- Create weighted tasks, claim them, submit a link or note, and request peer review.
- Review approved points and a task history with actor names, timestamps, and requested changes.
- Enforce group membership and prevent members from reviewing their own work.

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
| `JWT_SECRET` | development-only placeholder | Secret used to sign session tokens; set a private value outside development |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Allowed browser client origin |
| `NODE_ENV` | `development` | Enables secure cookies in production |
| `VITE_API_URL` | `http://localhost:4000/api` | Optional client API base URL |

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
| `POST` | `/auth/register` | Create an account and session |
| `POST` | `/auth/login` | Start a session |
| `GET` | `/auth/me` | Restore the current session's user |
| `POST` | `/auth/logout` | Clear the session cookie |
| `GET` | `/groups` | List the signed-in user's groups |
| `POST` | `/groups` | Create a group |
| `POST` | `/groups/join` | Join a group with an invite code |
| `GET` | `/groups/:groupId/tasks` | List tasks, scores, and populated task history |
| `POST` | `/groups/:groupId/tasks` | Create a task |
| `POST` | `/groups/:groupId/tasks/:taskId/claim` | Claim an available task |
| `POST` | `/groups/:groupId/tasks/:taskId/proof` | Submit proof for a claimed task |
| `POST` | `/groups/:groupId/tasks/:taskId/review` | Approve or request changes to submitted work |

Send JSON request bodies for create, join, proof, and review actions. The browser sends the `token` HTTP-only cookie for authenticated requests.

## Development with Code0

This project is maintained in Code0. Use the repository's work item and approved plan for scoped changes, make changes on the assigned branch, and record task progress and evidence as you complete each step. Keep README-only documentation work in this file; update implementation files only when a work item calls for code changes.

## Tests and build

Run the API tests and build the client from the repository root:

```sh
npm --prefix server test
npm --prefix client run build
```

The API tests use the configured MongoDB URI and clean up their `API test` fixtures.

## Known limitations

- Password reset and email verification are not implemented.
- Groups and tasks cannot currently be edited or deleted.
- Task history has no pagination or filtering.
- Browser-level end-to-end tests are not included.
- Production deployment and database operations are not documented yet.
- The screenshot files and demo video link above are placeholders until assets are supplied.
