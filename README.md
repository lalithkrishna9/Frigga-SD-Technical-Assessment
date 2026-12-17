# Receipts

Receipts helps student project teams make contributions visible. Teammates create and claim tasks, submit proof of their work, and review one another's submissions. Approved work contributes to each member's score.

## Features

- Register, log in, restore a cookie-backed session, and log out.
- Create groups and invite teammates with an eight-character code.
- Create weighted tasks, claim them, submit a link or note, and request peer review.
- Review approved points and a task history with actor names, timestamps, and requested changes.
- Enforce group membership and prevent members from reviewing their own work.

## Tech stack

- **Client:** React 18 and Vite
- **Server:** Node.js, Express 5, and Mongoose
- **Database:** MongoDB
- **Authentication:** bcryptjs password hashes and JWTs in HTTP-only cookies
- **Validation:** Zod

## Requirements

- Node.js and npm
- MongoDB running locally, or a MongoDB connection URI

The default database is `mongodb://127.0.0.1:27017/receipts`.

## Configuration

The server reads these optional environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | API server port |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/receipts` | MongoDB connection string |
| `JWT_SECRET` | development-only placeholder | Secret used to sign session tokens; set a private value outside development |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Allowed browser client origin |
| `NODE_ENV` | `development` | Enables secure cookies in production |
| `VITE_API_URL` | `http://localhost:4000/api` | Optional client API base URL |

## Run locally

Install dependencies in each package directory, then start the API and client in separate terminals:

```sh
npm --prefix server install
npm --prefix client install
npm --prefix server start
npm --prefix client run dev
```

Open the Vite URL shown in the client terminal (normally `http://localhost:5173`). Keep MongoDB running before starting the API.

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

Authentication uses the `token` HTTP-only cookie. Send JSON request bodies for create, join, proof, and review actions.

## Tests and build

Run the API tests and build the client with:

```sh
npm --prefix server test
npm --prefix client run build
```

The API tests connect to the MongoDB URI configured for the server and clean up their `API test` fixtures.

## TODOs

- Add password reset and email verification.
- Add group and task editing and deletion.
- Add pagination and filtering for long task histories.
- Add browser-level end-to-end tests.
- Add deployment guidance and production database operations.
