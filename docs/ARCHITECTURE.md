# Architecture

Insured digitizes the student medical insurance paperwork at Pulchowk Campus (TU). It moves
documents between offices; it does not provide insurance. Campus Admin and Campus Chief place a
stamp on screen, or stamp and sign on paper and upload the scan. Other offices fill in their letter on
screen or upload a file.

Stack: Next.js App Router, strict TypeScript, Bun, PostgreSQL, Drizzle.

## Folders

```text
src/app/                   routes, layouts and server actions; no business rules
src/components/            reusable UI (Button, Card, Tag, Field, SubNav, EmptyState, Toast, Header)
src/lib/domain.ts          roles, stages, statuses and their UI labels
src/lib/workflow/          the state machine: pure, no I/O
src/lib/request.ts         limits and shape of a medical test request
src/lib/review.ts          what differs between the offices: files, labels, texts
src/server/workflow.ts     loads and saves workflow state, for students and offices
src/server/review/         office decisions and what an office sees
src/server/student/        the student's letter, uploads, submissions and dashboard
src/server/request/        the medical test request
src/server/log.ts          errors as text without personal data
src/server/authorization/  the authorization module: policy.ts (pure rules), index.ts (request guards)
src/server/auth/           passwords, sessions, login, rate limiting
src/server/db/             Drizzle schema and client
drizzle/                   generated SQL migrations
scripts/                   command-line tools (migrate, create accounts)
tests/unit, tests/integration
docs/reference/            the design specification
```

## Data model

| Table | Purpose |
| --- | --- |
| `users` | One role each. Students have a `roll_number`; everyone else a `username`. |
| `sessions` | SHA-256 of the session token, owner and expiry. |
| `login_attempts` | Rate-limit counters, shared by all server processes. |
| `hospitals` | Hospitals that staff belong to and requests are sent to. |
| `applications` | One student's paperwork, its `current_stage`, and `ACTIVE` or `COMPLETED`. |
| `stage_submissions` | One row per attempt at a stage, with the chosen hospital, and the original and ID card the server attached. |
| `requested_tests` | One row per medical test in a request to a hospital, with an optional doctor's slip. |
| `documents` | File metadata. Rows are never overwritten; a new file is a new row. |
| `application_events` | Append-only history. |
| `notifications` | Messages for one user. |
| `insurance_items`, `insurance_hospitals` | Official information shown to students, loaded from `data/insurance.json`. The hospital list is separate from `hospitals`, which have accounts. |

Rules enforced by the database, not only by code:

- A student has a roll number, a campus and no username. Staff have a username and no roll
  number. Campus staff have a campus. Hospital staff, and only they, have a hospital.
- One `ACTIVE` application per student (partial unique index).
- One row per application, stage and attempt.
- A request that left `DRAFT` at `HOSPITAL` has a hospital.
- Triggers reject `UPDATE`, `DELETE` and `TRUNCATE` on `application_events`.

## State machine

`src/lib/workflow/state-machine.ts` is the only code that decides a status. It takes the
current state, the actor's role and an action. It returns either a refusal, or the next state
plus the exact row changes to save. Callers save those changes in one transaction, with the
application row locked, together with the event and the notification.

Stages, in order: `COLLEGE_ADMIN`, `ACADEMIC_WING`, `CAMPUS_CHIEF`, `TU`, `HOSPITAL`.

| Status | Meaning |
| --- | --- |
| `LOCKED` | Not reached, or invalidated by a return. Derived, never stored: there is no live row. |
| `DRAFT` | Waiting for the student's first submit. At `TU` only in applications from before automatic forwarding. |
| `SUBMITTED` | Waiting for the office. |
| `APPROVED` | The office approved this attempt. |
| `REJECTED` | Refused. The student may submit a new attempt at the same stage. |
| `REVISION_REQUIRED` | Sent back for correction. |

| Action | Who | From | Result |
| --- | --- | --- | --- |
| `SUBMIT` | Student | `DRAFT` | `SUBMITTED` |
| `SUBMIT` | Student | `REJECTED`, `REVISION_REQUIRED` | New attempt, `SUBMITTED` |
| `APPROVE` | Stage's office | `SUBMITTED` | `APPROVED`; the next stage opens |
| `REJECT` | Stage's office | `SUBMITTED` | `REJECTED`; the stage stays current |
| `RETURN` | Stage's office | `SUBMITTED` | See below |

An approval opens `ACADEMIC_WING`, `CAMPUS_CHIEF` and `TU` as `SUBMITTED` (automatic forwarding),
and `HOSPITAL` as `DRAFT` (the student must submit). Approving `HOSPITAL` completes the
application. The student still replies when TU rejects or asks for a revision.

| Return from | To the student | To `ACADEMIC_WING` |
| --- | --- | --- |
| `COLLEGE_ADMIN` | Same stage | |
| `ACADEMIC_WING` | Restarts at `COLLEGE_ADMIN` | |
| `CAMPUS_CHIEF` | Restarts at `COLLEGE_ADMIN` | Yes |
| `TU` | Same stage | Yes |
| `HOSPITAL` | Same stage | |

The stage that receives a return becomes `REVISION_REQUIRED`. Every later stage is invalidated:
its rows keep their status and files for history, get an `invalidated_at` time, and read as
`LOCKED`. When a stage opens again it starts a new attempt.

When a letter comes back to `ACADEMIC_WING` in `REVISION_REQUIRED`, the office itself must act,
not the student. It may approve (a new attempt with a new file), reject, or return it to the
student.

Interpretation to confirm: the requirements list no return for `COLLEGE_ADMIN`, but later phases
need every campus office to be able to request a revision, so it can return to the student.

## Permissions

`src/server/authorization` is the only place that answers "may this user do this?".

- `policy.ts` holds the pure rules: which dashboard belongs to which role, who may see an
  application, and who may act on a stage.
- `index.ts` holds the request guards. Each page and each action calls one itself, because a
  layout or proxy does not protect a server action. There is no `proxy.ts`.

| Role | Page | Sees |
| --- | --- | --- |
| `STUDENT` | `/student` | Their own applications |
| `COLLEGE_ADMIN` ("Campus Admin") | `/admin/campus` | Their campus, once submitted to their stage |
| `ACADEMIC_WING` | `/admin/academic-wing` | Their campus, once it reached their stage |
| `CAMPUS_CHIEF` | `/admin/campus-chief` | Their campus, once it reached their stage |
| `TU_ADMIN` | `/admin/tu` | Applications forwarded or submitted to TU |
| `HOSPITAL` | `/hospital` | Requests sent to their hospital |

`/admin` redirects each of the four admin roles to its own page. Logged-out users are redirected
to `/login`. A wrong role gets a 403 response.

Do not add a `loading.tsx` or a `Suspense` boundary above a guard. Once streaming starts, the
response status can no longer become 403.

## Authentication

- Students log in with roll number and password, staff with username and password. There is no
  sign-up; `bun run accounts:create` creates accounts from a CSV.
- Passwords use Argon2id. Temporary passwords must be changed before any other page opens, and
  changing a password ends the user's other sessions.
- The cookie holds a random 256-bit token; the database holds only its hash. Cookies are
  `httpOnly`, `sameSite=lax`, and `secure` in production. Sessions end after 12 hours.
- Failed logins are limited to 10 per account in 15 minutes. With `TRUSTED_PROXY_HOPS` set, they
  are also limited to 100 per IP address. Without it, forwarded addresses can be forged, so they
  are ignored.
- Unknown accounts take the same time and give the same message as wrong passwords.

## Reviews

All offices share `ReviewDashboard`, `DecisionCard` and `src/server/review/service.ts`.
`REVIEWS` in `src/lib/review.ts` holds what differs.

- `POST /api/submissions/[id]/decision` takes the exact attempt the reviewer saw, so a page left
  open cannot decide a newer one.
- `decide` locks the application row, then saves the status, file, event and notifications in one
  transaction. A second decision finds the status changed, gets a 409, and its file is removed.
- An approval needs a stamp position or a file. A file must differ from the one the office
  downloaded. Reject and return need a comment, which the student can read.
- An approval's event records `{ method: "STAMP" | "MANUAL_UPLOAD", placement }`.
- Student writes lock the user row (`NO KEY UPDATE`), then the application row.

| Role | Reads these files, once the application reached it |
| --- | --- |
| Student | All of their own, except the unsigned campus letter, which stays hidden for good |
| Campus Admin | FSU letter, student ID card, stamped FSU letter |
| Academic Wing | Stamped FSU letter, student ID card, campus letter |
| Campus Chief | Campus letter, student ID card, signed campus letter |
| TU Admin | Signed campus letters and ID cards attached to what TU received, TU letter |
| Hospital | TU letter, doctor's slips and approval slip of requests sent to it |

Offices read history up to their own stage, plus later returns that came back to them or to an
earlier office. A hospital reads only the history of requests sent to it.

After a rejection by Campus Admin, or any revision request, the student edits the saved draft and
uploads again. After a rejection by Academic Wing or Campus Chief, or a rejection or revision
request by TU, the stage stays there, so the student sends the same approved papers with a reply.
New papers would need a new stamp.

## Stamp

- `GET /api/stamp` gives an office only its own stamp: `stamp.png` to Campus Admin, `campus_stamp.png`
  to Pulchowk's Campus Chief, `tu_stamp.png` to TU. `scripts/build-stamps.ts` draws the last two. The
  running server reads it from the release folder, so deploy `assets/` with the app.
- A position is `{ page, x, y, w }` in PDF points on the displayed page, from its top left. The
  height follows the image.
- `src/lib/pdf/stamp.ts` runs in the browser for the preview and on the server for the saved file.
  The same input gives the same bytes. Photos first become a page that fits A4, turned upright.
- Campus Chief also uploads a signature and places it. The server checks the PNG and draws it under the
  stamp. Only the finished letter keeps it.
- The browser sends the position and the id of the document it showed. The server stamps the
  current document, answers 409 if the id is another one, and never accepts stamped bytes.
- The stamped PDF is a new document. The original is not changed. A stamp is a picture, not a
  cryptographic signature.

## Letters that offices fill in

- Academic Wing fills in the campus letter, TU its letter to the hospital, and T.U. Teaching Hospital the
  OPD ticket. `src/lib/office-forms.ts` holds the fields and the text, `src/lib/office-layout.ts` the
  positions. `officeForm` hides a form from institutions whose letterhead it is not; they upload a file.
- The browser builds the PDF and sends it like an uploaded file, so the event records `MANUAL_UPLOAD`.
  The form is not saved: it is lost when the page is closed.
- The TU letter always carries TU's stamp. Campus Chief stamps the campus letter at the next stage.
- `GET /api/letter-template?form=` gives an office only its own letterhead.
- The scans the templates were retyped from hold a student's medical data. Do not commit them.

## TU and Hospital

- Academic Wing's approval attaches the student's current ID card to the Campus Chief submission.
  Campus Chief's approval attaches the new signed letter (`attached_document_id`) and the ID card
  (`id_card_document_id`) to the TU submission. The server picks each file and checks its checksum.
- A reply to Campus Chief or TU attaches the current files again. The TU letter is attached to a
  hospital request the same way.
- Applications left as a draft at TU keep the student's "Submit to TU" action.
- TU can return a faulty campus letter to Academic Wing. That withdraws the signed letter. TU gets
  the new one when Campus Chief approves it.
- `POST /api/requests` takes the hospital, the tests and new slips in one request. Nothing
  medical is stored before the student sends it. All slips together can have 30 MB.
- After a refusal the student corrects the tests, may keep earlier slips and may choose another
  hospital. Each hospital reads only its own request, slips, history and decision.
- The hospital's approval covers the whole request and completes the application. The student can
  then start a new one; `/student?id=` opens the earlier ones, which are read-only.

Medical data (tests, slips, comments at the Hospital stage) is read only by the student and the
hospital the request was sent to. It never appears in notifications. Server logs go through
`describeError`, because the message of a failed query contains its values. Other offices see that
an application is with a hospital, but not which one or what it decided.

## Tracking

- The student's journey view is `src/app/student/journey.tsx`; `src/lib/journey.ts` decides the
  next action and which comment belongs to which stage.
- `src/server/history.ts` pages the timeline. `historyScope` is `canReadEvent` as a query filter.
- The Notifications link polls `/api/notifications/unread` every 30 seconds while the tab is
  visible, and refreshes the page data when the count changes.
- There is no `loading.tsx` (see Permissions). Forms and file previews show their own pending state.

## Security

- `next.config.ts` sets the CSP and other headers. `script-src` allows inline scripts, because
  Next.js needs them and nonces would need a `proxy.ts`.
- CSRF: server actions and API writes require the request's `Origin` to match the host, and the
  cookie is `sameSite=lax`.

## Files and the FSU letter

- `src/server/storage` is the only code that knows where files live. Keys are random; there are
  no file URLs. `/api/documents/[id]` and `/api/uploads/[id]` authorize every read.
- Files are streamed with `no-store`. Every read of a document is saved first as a `DOWNLOADED`
  event with its reader and purpose (`preview` or `download`). The history pages leave these out.
- `letter_drafts` and `draft_uploads` hold work before submission. Submitting moves uploads into
  `documents` in one transaction. Document rows and their files are never changed.
- The student fills in a form (date, reason, signature, name). The browser builds the letter from
  it, and the preview is that same PDF. `src/lib/letter-layout.ts` holds every position, measured on
  `docs/reference/fsu_letter_scan.pdf`.
- `assets/fsu_letter_template.pdf` is the printed text without the blanks, as real text. Its three
  pages are layers of one sheet, so the body moves down when the reason needs 2 or 3 lines. To
  change the text, edit `scripts/build-letter-template.ts` and run `bun run letter:template`.
- pdf-lib cannot shape Devanagari, so the browser draws each filled-in line to a 576 dpi PNG. The
  signature is an uploaded picture. The browser removes the paper, crops it and keeps a small PNG in the draft.
- `letter_drafts.boxes` holds text from the old drag-and-drop editor. Nothing reads it.
  
## UI

`docs/reference/demo-html.html` is the only design specification. `src/app/globals.css` carries
its rules over unchanged, and marks the few additions at the end. Quicksand, Figtree and Deva
were extracted from it into `public/fonts`.

Deva is Noto Sans Devanagari, the typeface of the printed FSU letter. DevaLatin is its Latin part, for
names and reasons written in English. Only the letter uses it.
