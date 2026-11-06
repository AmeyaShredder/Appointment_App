# Appointment App

A GraphQL API for booking doctor appointments. Doctors publish time slots; patients browse doctors, book a slot and cancel if needed.

Originally built as an evaluative/learning task under the Tech Lead at Mindpeers, then rewritten to production standards.

**Stack:** Node.js · TypeScript (strict) · Apollo Server 5 on Express 5 · MongoDB with Mongoose · Zod · Pino · Vitest

> The `frontend/` folder is a placeholder for a React + Vite client that hasn't been built yet.

## Quick start

**With Docker** (API plus MongoDB):

```bash
JWT_SECRET=$(openssl rand -base64 48) docker compose up --build
```

**Without Docker for the API** (Node 22+; MongoDB still needs to run somewhere as a replica set):

```bash
docker compose up -d mongo          # or point MONGODB_URI at MongoDB Atlas
cd appointment_api
cp .env.example .env                # then set JWT_SECRET
npm ci
npm run dev
```

Open http://localhost:4000/graphql for Apollo Sandbox (development only).

## Scripts (in `appointment_api/`)

| Command | What it does |
|---|---|
| `npm run dev` | Starts the API with reload on save |
| `npm test` | Runs the integration tests against an in-memory MongoDB replica set |
| `npm run lint` / `typecheck` / `format:check` | Static checks (all run in CI) |
| `npm run build` then `npm start` | Production build and run |
| `npm run db:sync-indexes` | Creates or updates indexes; run on deploy when `MONGO_AUTO_INDEX=false` |

## API overview

| Operation | Who | Notes |
|---|---|---|
| `signup`, `login` | anyone | Returns a JWT. Doctors sign up with a `doctorProfile`. |
| `me` | signed in | `null` with no token; an error if the token is bad |
| `logoutEverywhere` | signed in | Revokes every token issued to the user |
| `doctors`, `doctor` | anyone | Public profiles only, no contact details |
| `availableSlots` | anyone | Future, unbooked slots, soonest first |
| `createSlot`, `withdrawSlot`, `mySlots` | doctor | Slots are 10 min to 8 h long, within the next year, and can't overlap |
| `bookAppointment` | patient | |
| `cancelAppointment` | patient or doctor on it | Only before it starts |
| `myAppointments` | signed in | Patients see their bookings; doctors see bookings made with them |

Every list uses cursor pagination: `first` (max 100) and `after: pageInfo.endCursor`.

Errors carry `extensions.code`: `BAD_USER_INPUT` (with per-field `details`), `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT` or `TOO_MANY_REQUESTS`. Unexpected errors are logged and returned as a generic `INTERNAL_SERVER_ERROR`.

Example:

```graphql
mutation {
  signup(input: {
    email: "asha@example.com", password: "a-long-password", name: "Asha",
    phone: "+919876543210", role: USER
  }) { token user { id } }
}
```

## Design notes

**No double booking.** A booking runs in one MongoDB transaction:

1. Atomically flip the slot from `AVAILABLE` to `BOOKED`.
2. Check that the patient has no overlapping appointment.
3. Insert the appointment.

If several patients race for one slot, exactly one wins. The tests fire 6 bookings at once to prove it. A partial unique index (one `BOOKED` appointment per slot) is a second safety net. Slot creation uses the same pattern to stop overlapping slots.

**Cancellation.** If the patient cancels, the slot opens up for others. If the doctor cancels, the slot is withdrawn.

**Privacy.** The `Doctor` type exposes no email or phone. Patient contact details are only visible to the patient and to doctors they've booked with. Other people's appointments return `NOT_FOUND`, so ids can't be probed.

**Auth.**
- Passwords are hashed with bcrypt (cost 12).
- JWTs are HS256 with issuer and audience checks and a 1 h default lifetime.
- Each token carries a version number, so `logoutEverywhere` can revoke tokens.
- Failed logins are rate-limited per IP and email.
- Login takes the same time whether or not the email exists.

**Hardening.**
- Helmet security headers and a CORS allowlist.
- Per-IP rate limit and a 100 kB body limit.
- Query depth limit; introspection and Sandbox are off in production.
- Apollo CSRF prevention.
- Startup fails if any config is missing or invalid.

**Operations.**
- Structured JSON logs (Pino) with request ids and secrets redacted.
- `/healthz` (liveness) and `/readyz` (database reachable) endpoints.
- Graceful shutdown drains in-flight requests.
- Multi-stage Docker image runs as a non-root user.
- DataLoader batching avoids N+1 queries.

## Configuration

See [`appointment_api/.env.example`](appointment_api/.env.example). Required: `MONGODB_URI` and `JWT_SECRET` (32+ characters).

MongoDB must be a **replica set**, because booking uses transactions. MongoDB Atlas always is one, and the compose file starts a single-node one.

## Known limits / next steps

- Login rate limiting is in memory, so it applies per instance. With several replicas, use `RateLimiterRedis`.
- Anyone can sign up as a doctor. A real deployment needs doctor verification (an admin approval step).
- Times are stored and returned in UTC. Showing them in the doctor's or patient's time zone is the client's job.
- The React frontend.
