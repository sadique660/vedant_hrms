# VedantHR

HRMS for employee management, GPS-verified attendance, leave, payroll and reporting.

- **Frontend** — Next.js 16 (App Router) · TypeScript · Tailwind v4 · shadcn-style UI · Recharts
- **Backend** — Node.js · Express 4 · Prisma 6 · PostgreSQL 18
- **Mobile** — Expo (React Native 0.86) · expo-router · Android APK for employees
- **Database** — `hrms_db` on `localhost:5433` (shared by all three clients)

---

## Current status

| Area | State |
|---|---|
| Prisma schema (33 models, all 21 spec tables) | Done — migrated |
| Auth — login, refresh rotation, reuse detection, lockout, RBAC | Done — verified end to end |
| Admin dashboard API | Done — verified |
| Admin dashboard UI (light + dark + mobile) | Done — verified in-browser |
| Seed data — org, employees, 60 days attendance, leave, payroll | Done |
| **Employee Management** — CRUD, profile, salary revision, sub-resources | Done — verified |
| **Departments & Designations** — CRUD with referential guards | Done — verified |
| Employee UI — list, profile (6 tabs), create form | Done — verified in-browser |
| **Attendance (GPS)** — check-in/out, geofence, regularization, auto-absent cron | Done — verified |
| Attendance UI — punch card, history, admin roster | Done — verified in-browser |
| **Employee dashboard** (`/dashboard/me`) | Done — verified |
| **Leave Management** — apply, approve/reject, cancel, balances, accrual cron | Done — verified |
| Leave UI — balances, apply dialog with live cost preview, HR approval queue | Done — verified in-browser |
| **Payroll** — preview, generate, approve, release, payslips, transfer sheet | Done — verified |
| Payroll UI — run list, generate with preview, run detail, payslip view | Done — verified in-browser |
| **Notice Board** — audience targeting, scheduling, read receipts | Done — verified |
| Notice UI — board, composer, detail, HR console with receipts | Done — verified in-browser |
| **Recruitment** — job postings, public applications, interviews, hire/reject | Done — verified |
| Recruitment UI — HR console, candidate panel, public careers page | Done — verified in-browser |
| **Work modes** — OFFICE / FIELD / REMOTE, per-employee geofence rule | Done — verified |
| **Mobile app** — login, dashboard, GPS + selfie punch, leave, payslips, holidays, notices, profile | Built — APK from `App/android` |

All four cron jobs are registered: auto-absent, close-stale-check-ins,
leave-accrual, notice-publish.

### Screens that exist

`/dashboard` (admin + employee) · `/employees` (+ detail, create) ·
`/attendance` (+ team roster) · `/leave` (+ approval queue) · `/payroll`
(+ run detail) · `/notices` (+ detail) · `/calendar` · `/settings` ·
`/departments` · `/designations` · `/applicants` · `/careers` (+ job detail,
both public)

### Screens NOT built

These appear in the sidebar from the original spec but have **no page** — they
are rendered as inert rows tagged "Soon" rather than links, because a link that
navigates to a blank screen reads as a broken app:

Timesheet · Analytics · Performance · Finance · Files · Security

Some have partial backing already (Analytics/Finance could be built on the
payroll and attendance aggregates). When you build one, drop
`comingSoon: true` from its entry in `components/layout/nav-items.ts`.

The roles are **SUPER_ADMIN → HR_ADMIN → EMPLOYEE** (3-tier, no Manager layer).

---

## Running it

Two terminals. Backend first — the frontend has nothing to show without it.

```bash
# Terminal 1
cd backend
npm install
npm run dev          # http://localhost:5000

# Terminal 2
cd frontend
npm install
npm run dev          # http://localhost:3000
```

Open <http://localhost:3000> → you land on `/login`.

### The mobile app

```bash
# Terminal 3
cd App
npm install
npx expo start        # scan the QR code, or press "a"
```

The phone must be on the same Wi-Fi as the backend, and `App/.env` must hold the
machine's **LAN** address — `localhost` on a phone means the phone. See
`App/README.md` for the APK build and the two settings that will bite you.

### Seeded logins

| Role | Email | Password |
|---|---|---|
| Super Admin | `superadmin@vedanthr.local` | `SuperAdmin@123` |
| HR Admin | `hr@vedanthr.local` | `HrAdmin@123` |
| Employee | `jordan.lee@vedanthr.local` | `Employee@123` |

Every seeded employee uses `Employee@123`. These are development credentials — the
seed marks them `mustChangePassword: false` so you can sign in immediately.

---

## First-time database setup

Already done on this machine, but to rebuild from scratch:

```bash
cd backend
# .env already points at postgresql://postgres:***@localhost:5433/hrms_db
npx prisma migrate dev      # creates all tables
npm run seed                # org structure, leave types, salary components, employees
npm run seed:activity       # 60 days of attendance, leave requests, a payroll run
```

Useful scripts:

| Command | What it does |
|---|---|
| `npm run seed:all` | Both seeds in order |
| `npm run seed:activity -- --reset` | Wipes and regenerates attendance/leave/payroll only |
| `npm run db:reset` | Drops, re-migrates and re-seeds everything |
| `npm run prisma:studio` | Browse the database in a GUI |

The seeds are **idempotent** — every write is an upsert on a natural key, and the
activity seed uses a fixed PRNG seed, so re-running converges instead of
duplicating or reshuffling.

---

## Layout

```
VedantHR/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma        # 33 models
│   │   ├── seed.js              # org, employees, salary structures
│   │   └── seed-activity.js     # attendance, leave, payroll history
│   └── src/
│       ├── config/              # env, prisma client, constants
│       ├── middleware/          # auth, rbac, validate, errors, rate limits
│       ├── modules/             # auth/, dashboard/  (one folder per domain)
│       ├── services/            # audit, mail, notification
│       ├── utils/               # tokens, geo, datetime, pagination
│       ├── jobs/                # cron scheduler
│       ├── app.js
│       └── server.js
└── frontend/
    └── src/
        ├── app/
        │   ├── (app)/           # authenticated shell + guard
        │   │   └── dashboard/
        │   ├── login/
        │   └── layout.tsx
        ├── components/
        │   ├── ui/              # button, card, table, avatar, badge…
        │   ├── layout/          # sidebar, topbar
        │   └── dashboard/       # stat cards, charts, tables
        ├── lib/                 # api client, formatters
        ├── store/               # zustand auth store
        ├── types/
        └── proxy.ts             # Next 16's renamed middleware

App/                             # Expo mobile app (employees)
└── src/
    ├── app/                     # file-based routes
    │   ├── (tabs)/              # dashboard + menu, custom bottom bar
    │   ├── check-in.tsx         # GPS + selfie punch
    │   ├── leave/  payslip/
    │   └── login.tsx
    ├── components/ui/
    ├── lib/                     # api client, theme, formatters
    ├── services/                # one function per endpoint
    └── store/                   # zustand auth store
```

---

## Notes for whoever works on this next

**Auth.** Access tokens are 15-minute JWTs; refresh tokens are opaque, stored
hashed, and rotated on every use. Re-using a rotated token revokes the entire
token family for that user (theft detection). A password change stamps
`passwordChangedAt`, which invalidates every token issued before it. The axios
interceptor in `frontend/src/lib/api.ts` refreshes transparently and de-duplicates
concurrent 401s into a single refresh call.

**`proxy.ts` is not the security boundary.** Next 16 renamed `middleware.ts` to
`proxy.ts`. Ours does an optimistic redirect off a `vh_session` cookie that
carries no credential. Real enforcement is the API's JWT + RBAC on every request.
Do not put authorization decisions there.

**Dates.** Prisma `@db.Date` columns round-trip as UTC midnight. Always go through
`utils/datetime.js` (`toDateOnly`, `today`) — writing a raw `new Date()` will land
on the wrong calendar day for IST users after 18:30 local.

**Money.** All amounts are `Decimal` in Postgres and must be `Number()`-ed at the
service boundary, never passed to the client as Prisma Decimal objects.

**Charts.** The palettes in `globals.css` were validated for colorblind
separation and contrast, not chosen by eye. `--series-1` sits at 2.82:1 on the
light surface — below the 3:1 line — which is why every chart using it ships
visible value labels. Dark mode is a separately-chosen set of steps, not a flip.
If you change a chart color, re-run the validator rather than eyeballing it.

**`/dashboard` serves two different pages.** `/dashboard/admin` is admin-only and
returns org-wide counts; `/dashboard/me` is the employee view and carries no
org-wide data. The React route picks by role — rendering the admin one for an
EMPLOYEE would 403 on their first screen after signing in.

**Holidays are locked once payroll is paid.** A holiday changes the working-day
count that leave and payroll both depend on. `assertNotLockedByPayroll` in
`holiday.service.js` refuses any add/edit/move/delete on a date inside a run
whose status is PAID — otherwise the arithmetic behind payslips already issued
would silently change. Adding or removing a holiday on an *unpaid* past date
reconciles existing attendance rows (ABSENT/WEEK_OFF ⇄ HOLIDAY), but **never
touches a day the employee actually punched in for**.

**Global CSS must be layered.** Tailwind v4 emits its utilities inside
`@layer utilities`, and in the CSS cascade an **unlayered rule beats every
layered rule regardless of specificity**. A bare `* { border-color: var(--line) }`
in `globals.css` therefore silently overrode `border-brand`,
`border-transparent` and every other border-colour utility app-wide — borders
looked correct because they all fell back to the same hairline grey. It now sits
in `@layer base`. Put any future element/universal selectors there too.

**The logo is one component, one file.** `public/logo-img.png` (332×83, 4:1) is
rendered by `components/brand/logo.tsx` and used in the app header and on the
login page — nothing else references the artwork. To replace it, swap that PNG.

The artwork's wordmark is dark grey, which disappears on the dark surface, so
the component applies `invert hue-rotate-180` in dark mode: the inversion lifts
the wordmark to light grey and the hue rotation puts the orange arrow back to
orange after inversion flips it blue. `onDark` forces that treatment for a
surface that is dark in *both* themes (the login brand panel), where `dark:`
variants would not fire. If a dedicated dark asset ever lands, drop the filters
and switch the `src` instead.

**Notice visibility is one function.** `visibilityFilter()` in
`notice.service.js` is the security boundary for the module — a DEPARTMENT
notice must never reach another department, and a SPECIFIC_EMPLOYEES notice must
never reach anyone outside its recipient list. Every employee-facing read
(list, detail, mark-read) goes through it, and the detail route **re-runs it as
a targeted query** rather than trusting the id, so guessing a UUID gets a 404.
Do not hand-roll a notice filter anywhere else. Note the null-department guard:
without it, an employee with no department would match every departmental notice.

**Scheduled notices are downgraded on write.** Asking to publish with a future
`publishAt` stores the notice as SCHEDULED, not PUBLISHED — the cron flips it at
the right time. Expiry is enforced twice: the visibility filter hides expired
notices at query time, and the cron archives them.

**Payroll arithmetic lives in a pure module.** `payroll.calculator.js` has no
database access, so every figure on a payslip is testable with plain inputs —
`npm run test:payroll` checks 34 cases against hand-computed values (PF ceiling,
ESI threshold, TDS slabs, mid-month joiners, proration). Run it after touching
any pay rule.

**A PAID payroll run is terminal.** The state machine in `payroll.service.js`
refuses every transition out of PAID, and regeneration is blocked from APPROVED
onward — payslips are records employees have already been paid against. Only
DRAFT / PROCESSING / PENDING_APPROVAL runs may be regenerated, and doing so
replaces every payslip in the run.

**Proration uses expected days, not the calendar month.** A mid-month joiner is
only liable from their joining date. Dividing by the full month — as the seed
script does — treats every pre-joining day as loss of pay and wipes out a new
starter's first salary. See `calculateExpectedDays`.

**TDS is an estimate, and the slabs are configurable.** The calculator applies a
slab table from settings (`payroll.tds_slabs`, standard deduction, rebate, cess),
defaulting to the Indian new regime for salaried employees. It does NOT model
old-regime declarations, HRA exemption, surcharge, or previous-employer income.
**Verify the slabs against the current Finance Act before running real payroll.**
Where an employee's actual liability is known, put a TDS line on their salary
structure — an explicit amount always overrides the estimate.

**Leave balance is a three-part ledger.** `available = allocated + carriedForward
− used − pending`. Applying places a **hold** in `pending`; approval moves it to
`used`; rejection or cancellation releases it. The hold is what stops an employee
submitting several overlapping requests that each individually fit the balance.
The read-check-and-hold happens inside one transaction, and `review()` re-reads
the status inside its own transaction so two admins clicking Approve at the same
moment can't double-deduct.

**Approved leave only marks the days it charged for.** A Fri–Mon request over a
weekend costs 2 days, so only Friday and Monday become `ON_LEAVE` — the weekend
stays a week-off. Marking the whole calendar range would, for an *unpaid* type,
set `payableDayValue = 0` on week-offs and holidays and dock pay for days nobody
was expected to work. If you touch `review()`, keep it driven by
`calculateLeaveDays().breakdown`, not by `eachDateBetween`.

**"Present" is defined once.** `PRESENT_STATUSES` and `summariseStatusCounts` in
`config/constants.js` are the single definition of who counts as having turned
up: PRESENT + LATE + HALF_DAY + WORK_FROM_HOME. A late arrival still attended,
so it is counted present *and* reported separately as late — never instead of.
The dashboard, the team roster and attendance history all call this, so they
cannot drift apart. Payroll deliberately does NOT use it: `payroll.calculator`
counts half days on their own line at 0.5, and folding them in would pay twice.

**Absences are derived from headcount, not counted from rows.** An employee who
never checks in has no attendance row until the auto-absent cron writes one
overnight, so `COUNT(status = 'ABSENT')` reports zero absentees for most of the
working day. `getStats` computes `totalEmployees − (present + onLeave + weekOff
+ holiday)` instead, which matches the roster at any hour.

**Attendance rejections are typed.** A refused punch returns a `code`
(`GPS_UNAVAILABLE`, `MOCK_LOCATION`, `OUTSIDE_GEOFENCE`, `ALREADY_CHECKED_IN`, …)
so the client can show the right remedy. Every attempt — accepted or rejected —
is written to `gps_logs` with the distance and device, which is the buddy-punching
audit trail. Duplicate check-ins are rejected *before* the geofence check so a
pointless GPS log isn't written.

**Geofence slack is capped twice.** `isWithinRadius` adds the device's own
reported accuracy to the allowed radius so a weak GPS fix doesn't reject someone
standing inside the building. That slack is capped by an absolute ceiling (50 m,
so a device claiming ±5 km can't walk in) **and** by half the fence radius, so
it can never dominate a tight fence. On the 150 m office fence the effective
maximum is 200 m; on a 50 m fence it would be 75 m rather than 100 m.

**The office geofence is a database row, not code.** `office_locations` holds the
centre, radius, shift window, grace period and week-off days — all editable from
**Settings → Office & GPS**. Nothing in the attendance service is hardcoded to a
distance. The seeded office is `HO` (Ranchi, 23.35421737678723 /
85.32347798209635, 150 m, Mon–Fri).

**Settings are cached for 30 seconds, so writes must invalidate.**
`settings.service` caches the whole table in process because attendance reads it
on every punch. `settings.admin.service.updateMany` calls `invalidate()` after
committing — without that, a change would appear saved but not take effect for
up to half a minute. Verified: toggling `attendance.require_geofence` changes the
next check-in's outcome immediately.

**Office changes never rewrite history.** Shift times, week-offs and the geofence
feed future calculations only; attendance rows already written keep the status
they were given. The API says so in its response message.

**Temporary passwords are returned when email fails.** `POST /employees`
generates a password, stores only its hash, and tries to email it. If that email
does not actually go out (`MAIL_ENABLED=false`, SMTP down), the plaintext is
returned in the response as `temporaryPassword` and displayed to HR once —
otherwise the account would exist with a password nobody knows. Keep the mail
send *awaited*; making it fire-and-forget reintroduces the unreachable-account
bug.

**Employee access control lives in one place.** `resolveEmployee` in
`employee.routes.js` is the only gate on the full profile: it rejects anyone who
is neither an admin nor the employee themselves, and resolves the literal `me`.
There is deliberately no PII masking below it — see the note on `shapeProfile`
before adding a colleague-facing directory.

**The recruitment pipeline is a state machine with no self-transitions.**
`PIPELINE` in `recruitment.service.js` lists the allowed next statuses; HIRED,
REJECTED and WITHDRAWN list none, including themselves. An earlier version
short-circuited `from === to` as a harmless no-op, which let HIRED → HIRED
through — hiring the same candidate twice created a second employee, re-pointed
`hiredEmployeeId` at them and counted the vacancy twice. Do not add that
shortcut back. The table is the only authority.

**Careers endpoints are the one unauthenticated surface.** Candidates have no
account, so `/api/careers/*` is mounted **above** the `authenticate` middleware
in `routes/index.js` and rate-limited separately (5 applications/hour,
100 browses/15 min per IP). It can only ever create an APPLIED row against an
open posting and never reads anything back beyond the new reference code. A
filled posting (`filledCount >= openings`) stays PUBLISHED for the record but
drops out of the public list and 404s on direct access. `/careers` is also in
`ALSO_FOR_SIGNED_IN` in `proxy.ts` so an employee browsing open roles isn't
bounced to the dashboard.

**Candidate emails are awaited, and the UI says when they didn't send.**
`scheduleInterview`, `reject` and `hire` all return `emailSent` plus a reason.
With `MAIL_ENABLED=false` the candidate panel shows "candidate NOT emailed"
rather than a success toast, and a hire whose welcome email failed surfaces the
temporary password once — the same rule as `POST /employees`. Interview rows
carry the same signal (`invitationSentAt` → "Invite sent" / "Not emailed"), so
nobody assumes an invitation went out when it silently failed.

**Blank optional numbers must stay blank.** On the public application form,
`z.coerce.number()` turns the `""` an untouched input hands back into `0`, so a
candidate who skipped "notice period" reached HR looking like an immediate
joiner. Those three fields are validated as strings and converted once on
submit (`toNumber` in `app/careers/[id]/page.tsx`).

**Statutory defaults** (PF 12% on a ₹15,000 ceiling, ESI below ₹21,000 gross,
₹200 professional tax) live in `config/constants.js` and are overridable through
the `settings` table. The TDS calculation in the payroll seed is deliberately
simplified — replace it with real slab logic before anyone relies on it.
