# Appointment App

Book doctor appointments online. Doctors publish open times; patients find a doctor, book a time, and cancel if plans change.

Originally built as an evaluative/learning task under the Tech Lead at Mindpeers, then rewritten to production standards.

**API:** Node.js, TypeScript (strict), Apollo Server 5 on Express 5, MongoDB with Mongoose, Zod, Pino
**Web client:** React 19, TypeScript, Vite, TanStack Query
**Delivery:** one Docker image (the API also serves the web client), GitHub Actions, Render + MongoDB Atlas

## Try it

Needs Node 22+ and nothing else. Runs the whole app on a temporary in-memory database with made-up sample data:

```bash
npm --prefix frontend ci && npm --prefix frontend run build
npm --prefix appointment_api ci && npm --prefix appointment_api run demo
```

Open http://localhost:4000. The terminal prints a patient login and a doctor login.

**Or with Docker**, which runs the production image and keeps its data between runs:

```bash
JWT_SECRET=$(openssl rand -base64 48) docker compose up --build
```

## Deploy

The repository includes a [Render](https://render.com) blueprint. Any host that runs a Docker image works too; see [Configuration](#configuration).

1. **Database.** Create a free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster and a database user. Copy the connection string and add a database name after the host: `...mongodb.net/appointments?...`
2. **Network access.** In Atlas, allow the host's outbound IP addresses (Render lists them under the service's **Connect** menu).
3. **App.** Get the code onto `main`. In Render choose **New > Blueprint**, pick this repository, and paste the connection string when asked for `MONGODB_URI`. `JWT_SECRET` is generated for you.

After that, every push to `main` deploys once CI passes.

### After the first deploy

- **Check `TRUST_PROXY`.** Rate limits are per client IP, so the app must know how many proxies sit in front of it. Open the site, find a `graphql operation` line in the logs, and compare its `clientIp` with your own public IP. If it shows a proxy's address instead, raise `TRUST_PROXY` by one and check again. Don't set it higher than needed, or clients can fake their address.
- **Approve doctors.** New doctors stay hidden and can't publish times until you approve them. With the production `MONGODB_URI` and `JWT_SECRET` in `appointment_api/.env`:

  ```bash
  cd appointment_api
  npm run doctors                        # who is waiting
  npm run doctors -- approve <email>
  ```

Render's free plan stops the app after 15 idle minutes, so the first visit after that takes about a minute.

## Develop

```bash
docker compose up -d mongo           # or use an Atlas connection string
cd appointment_api && cp .env.example .env && npm ci && npm run dev
cd frontend && npm ci && npm run dev    # in a second terminal
```

The client runs at http://localhost:5173 and passes API calls to port 4000. Apollo Sandbox is at http://localhost:4000/graphql (development only).

| In either folder | What it does |
|---|---|
| `npm test` | API: integration tests on a real in-memory MongoDB replica set. Client: unit tests. |
| `npm run lint`, `typecheck`, `format:check` | Static checks |
| `npm run build` | Production build |

CI runs all of these, then builds the Docker image, starts the full stack, and checks that it serves the site and shuts down cleanly.

## API overview

| Operation | Who | Notes |
|---|---|---|
| `signup`, `login` | anyone | Return a JWT. Doctors sign up with a `doctorProfile`. |
| `doctors`, `doctor`, `specializations` | anyone | Approved doctors only; no contact details |
| `availableSlots` | anyone | Future, unbooked slots, soonest first |
| `me`, `logoutEverywhere` | signed in | `logoutEverywhere` revokes every token issued to the user |
| `myDoctorProfile`, `mySlots`, `createSlot`, `withdrawSlot` | doctor | Slots last 10 min to 8 h, start within a year, and can't overlap |
| `bookAppointment` | patient | |
| `cancelAppointment` | patient or doctor on it | Only before it starts |
| `myAppointments` | signed in | Patients see their bookings; doctors see bookings made with them |

Lists use cursor pagination: `first` (max 100) and `after: pageInfo.endCursor`. Errors carry `extensions.code`: `BAD_USER_INPUT` (with per-field `details`), `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT` or `TOO_MANY_REQUESTS`.

## Design notes

**No double booking.** Booking is one transaction (snapshot reads, majority writes): claim the slot with a conditional update, check the patient is free at that time, insert the appointment. When patients race for a slot, exactly one wins. A partial unique index (one `BOOKED` appointment per slot) backs this up, and the server doesn't accept traffic until its indexes exist.

**Forced conflicts.** Two transactions can each see "nothing overlaps" and then insert different documents. To prevent that, slot creation first writes to the doctor's document and booking first writes to the patient's, so MongoDB makes one of them retry.

**Cancelling.** If the patient cancels, the time opens up again. If the doctor cancels, it is withdrawn.

**Privacy.** Public doctor profiles have no contact fields. Patients' details are visible only to them and to doctors they booked with. Other people's appointments return `NOT_FOUND`, so ids can't be probed.

**Sign-in.** bcrypt hashes, 1-hour JWTs that can be revoked, equal timing for unknown emails, and limits per IP and per IP + email. Attempts are counted before the password is checked, so parallel guesses can't slip through.

**Query limits.** Depth, total fields, top-level fields and document length are capped, and a request can hold only one mutation. Without that, aliases could pack hundreds of password checks into one request. Each fragment is measured once, so nested fragments can't make the check itself slow.

**One origin.** The API serves the client, so production needs no CORS and the Content-Security-Policy allows only the app's own files. The token is kept in `localStorage`; that policy is the main defence against a script stealing it.

## Configuration

Set through environment variables and validated at startup; the app refuses to start if any are wrong.

| Variable | Default | |
|---|---|---|
| `MONGODB_URI` | required | Must be a replica set, because booking uses transactions. Atlas always is. |
| `JWT_SECRET` | required | 32+ random characters |
| `PORT` | `4000` | |
| `TRUST_PROXY` | `0` | Number of proxies in front of the app |
| `DOCTOR_APPROVAL_REQUIRED` | `true` | `false` lists new doctors immediately |
| `JWT_TTL_SECONDS` | `3600` | How long a sign-in lasts |
| `CORS_ORIGINS` | none | Only for other sites that call the API |
| `RATE_LIMIT_PER_MINUTE` | `300` | Requests per IP |
| `AUTH_MAX_PER_IP` | `50` | Sign-ins and sign-ups per IP per window |
| `LOGIN_MAX_ATTEMPTS`, `LOGIN_WINDOW_SECONDS` | `5`, `900` | Failed sign-ins per IP + email |
| `MONGO_AUTO_INDEX` | `true` | If `false`, run `npm run db:sync-indexes` on each deploy |
| `LOG_LEVEL` | `info` | |

## Known limits

- Rate limits are counted in memory, so each running copy of the app counts separately. Move them to Redis before running more than one.
- No email: no address verification, password reset or appointment reminders.
- People sign in again after an hour; there are no refresh tokens.
