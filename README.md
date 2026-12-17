# TaskMaster

**Group work, made visible.** TaskMaster is a MERN app that tracks who actually did what in a group project. Teammates create and claim tasks, submit proof, and review each other's work. Only approved work counts towards a member's score.

**Live app:** https://frigga-sd-technical-assessment.vercel.app

## Demo

### Try it live

Open the [live app](https://frigga-sd-technical-assessment.vercel.app) and sign in with one of these demo accounts, or register your own.

| Account | Email | Password |
| --- | --- | --- |
| Admin (group owner) | `admin1@gmail.com` | `12345678` |
| Employee (group member) | `employee@gmail.com` | `12345678` |

TaskMaster has no fixed roles. In the demo, "Admin" is the account that created the groups and "Employee" is an account that joined with an invite code. Any teammate can review a task, except the person who submitted it.

To see the full flow, sign in as the Employee in one browser and as the Admin in a private window, then follow the walkthrough below.

### Walkthrough

**1. Sign in**

Sign in, or create an account, to create tasks and take part in a group.

![Sign-in page](docs/01-sign-in.png)

**2. Create a group**

Create a group for each project. Every group gets its own unique invite code.

![Dashboard showing two groups owned by the Admin account](docs/02-create-groups.png)

**3. Share the invite code**

To let someone join, the group owner shares the group's invite code. It can be copied with one click.

<img src="docs/03-invite-code.png" width="260" alt="Invite code with a copy button">

**4. Join with the code**

A member only sees the groups they created or joined with an invite code. Pasting the code into "Join a team" adds them to the group.

![Employee dashboard joining a group with an invite code](docs/04-join-group.png)

**5. Pick a task**

Members choose the tasks they want to work on. Each task carries its own points (1 to 3), which set how much it counts towards the team score.

![Task board with two open tasks worth 2 and 3 points](docs/05-task-board.png)

**6. Submit proof of work**

After claiming a task, the member adds a proof link and a short note about their contribution, then submits it for review.

![A claimed task with the proof link and note fields](docs/06-submit-proof.png)

**7. Review the work**

A teammate opens the submitted proof and either approves the work or requests changes with a reason.

![A task waiting for review with Approve work and Request changes buttons](docs/07-review-work.png)

**8. See who contributed**

Once approved, the points are added to the member's score. Everyone's contribution is visible in the team score, and the scores and tasks can be exported as CSV files for further inspection.

<img src="docs/08-team-score.png" width="300" alt="Team score showing the Employee with 3 points and 100% of the total">

## Features

**Tasks and review**
- Create tasks worth 1 to 3 points, with an optional description and due date
- Claim, release, edit and delete tasks (approved tasks are frozen)
- Submit a link or note as proof, then a teammate approves it or requests changes
- Require 1 to 3 different approvals per task; nobody can review their own work

**Visibility**
- Points, task count and share of total for each member
- Per-task history, including rejected submissions, and a group activity feed
- "Needs my review" badge, filters and pagination
- CSV export of scores and tasks

**Groups and accounts**
- Invite teammates with a 10-character code that can be copied or regenerated
- Owners can rename, transfer or delete a group and remove members
- Register, log in, change or reset a password, and log out everywhere

## Tech stack

| Layer | Technologies |
| --- | --- |
| Client | React 18, Vite 6 |
| API | Node.js, Express 5, Zod |
| Database | MongoDB, Mongoose 9 |
| Auth and security | JWT in HTTP-only cookies, bcryptjs, Helmet, express-rate-limit |
| Testing and CI | Node test runner, Supertest, Vitest, Testing Library, GitHub Actions |
| Hosting | Vercel (client and API), MongoDB Atlas |

## Architecture

```mermaid
flowchart LR
    B[Browser<br/>React + Vite] -->|"/api (JSON + session cookie)"| A[Express 5 API]
    A --> M[(MongoDB)]
```

On Vercel, `vercel.json` serves the client and the API from one domain: `/api/*` goes to Express and everything else goes to the React app.

The main models are **User**, **Group** and **Task**. A task moves through these states:

```mermaid
stateDiagram-v2
    [*] --> available
    available --> claimed: claim
    claimed --> available: release
    claimed --> submitted: submit proof
    submitted --> claimed: changes requested
    submitted --> approved: enough approvals
    approved --> [*]
```

Claiming is an atomic database update, so two people cannot claim the same task.

```text
client/src/          React app
server/src/routes/   auth, groups and tasks endpoints
server/src/models/   Mongoose models
server/src/middleware/  auth, errors and rate limits
server/test/         API tests
```

## Setup and installation

You need Node.js 22 and MongoDB (local, or a connection URI).

```sh
git clone https://github.com/lalithkrishna9/Frigga-SD-Technical-Assessment.git
cd Frigga-SD-Technical-Assessment

cd server
npm install
cp .env.example .env      # Windows: copy .env.example .env

cd ../client
npm install
```

| Variable (`server/.env`) | Purpose |
| --- | --- |
| `MONGODB_URI` | Database connection string. Required in production |
| `JWT_SECRET` | Session signing key. Required in production, 32+ characters |
| `CLIENT_ORIGIN` | Allowed client origin (default `http://localhost:5173`) |
| `NODE_ENV` | `production` turns on secure cookies and strict startup checks |
| `PORT` | API port (default `4000`) |
| `SMTP_URL`, `MAIL_FROM` | Optional, for password-reset emails. In development, reset links print to the console without them |

The client needs no configuration. Set `VITE_API_URL` only if the API is hosted on a different address.

## Run the application

Start MongoDB, then use two terminals, both from the project folder:

```sh
# Terminal 1: API on http://localhost:4000
cd server
npm start

# Terminal 2: client on http://localhost:5173
cd client
npm run dev
```

## Tests

```sh
cd server && npm test                      # API tests (needs MongoDB)
cd client && npm test && npm run build     # client tests and production build
```

API tests use a separate `taskmaster_test` database and refuse to run against a database without `test` in its name, because they clear data. GitHub Actions runs the tests and build on each push and pull request.

## AI development experience: building with Code0

What I liked most about Code0 was its **think → plan → approve → act** loop. It worked out a plan, I approved it, and only then did it make changes. That gave me much more control over my project than working with a normal AI assistant.

### Tasks where I used Code0

**1. Planning**
I used Code0 to break the app into scoped stages (auth and groups, tasks and review, fixes and docs, deployment). I reviewed each plan before any code was written. The work items are saved in [`.code0/tasks/`](.code0/tasks).

**2. Debugging and root-cause analysis**
I used Code0 to find bugs and trace their exact causes, so that fixes targeted the problem and not just the symptom.

**3. Regression checking**
After changes, I used Code0 to check that nothing else had broken, using approved commands such as the server tests and client build.

**4. From localhost to live**
Code0 helped turn a laptop-only app into a deployable one: reusing the MongoDB connection for serverless functions, pointing the production client at `/api`, setting Express to trust Vercel's proxy, and adding a test for it.

### Checking the output

AI output still needs checking. I ran npm commands myself when Code0's sandbox hit "Access is denied", and testing in the browser caught a blank page even though the build had passed.

## API overview

All routes start with `/api`.

| Area | Routes |
| --- | --- |
| Health | `GET /health`, `GET /health/ready` |
| Auth | `POST /auth/register`, `/login`, `/logout`, `/logout-all`, `/password`, `/forgot-password`, `/reset-password`; `GET /auth/me` |
| Groups | `GET, POST /groups`; `POST /groups/join`; `PATCH, DELETE /groups/:groupId` |
| Membership | `POST /groups/:groupId/invite/regenerate`, `/leave`; `DELETE /groups/:groupId/members/:userId` |
| Reports | `GET /groups/:groupId/activity`, `/export.csv?view=scores` or `tasks` |
| Tasks | `GET, POST /groups/:groupId/tasks`; `PATCH, DELETE .../tasks/:taskId` |
| Task actions | `POST .../tasks/:taskId/claim`, `/unclaim`, `/proof`, `/review` |

## Known limitations

- No email verification, so registration reveals whether an email is already in use
- Notifications are in-app only
- Updates arrive by polling (every 20 seconds and on tab focus), not websockets
- Scores show totals and shares, not points over time
- No browser-level end-to-end tests
