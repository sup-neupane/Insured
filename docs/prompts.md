# Insured implementation prompts

Run in order. Merge each phase PR before starting the next.

## Prompt 1

```text
1. PHASE AND OBJECTIVE
Phase 1 of 5: analysis, foundation, authentication, RBAC, home page, dashboard shells.
Branch: feat/phase-1-foundation

Product: "Insured" digitizes student medical insurance paperwork at Pulchowk Campus (TU).
It does not provide insurance.

Workflow: student fills FSU letter -> Campus Admin stamps (दर्ता चलानी) -> Academic Wing
prepares campus letter -> Campus Chief signs -> student receives it and submits to TU ->
student receives TU letter and sends it with requested medical tests -> Hospital sends
approval slip. Offices print and stamp/sign offline, then upload the scanned copy.

2. IMPLEMENTATION
- Inspect the repo first. Expected: LICENSE, README, docs/, possibly assets/fsu_letter.pdf.
  The UI reference is docs/reference/demo-html.html. Reuse anything else that exists; do not
  replace working code.
- Write docs/ARCHITECTURE.md before coding: folders, data model, state machine, permissions.
- Next.js (latest stable, App Router), TypeScript strict, Bun. Check current Next.js docs
  for conventions.
- PostgreSQL + Drizzle with migrations; docker-compose for local Postgres; .env.example.
- Students log in with campus roll number + password; staff with username + password. A
  roll number alone is never enough. No public sign-up. Provide a CLI script that creates
  accounts from a CSV with temporary passwords and forces a change at first login. Argon2id,
  DB-backed sessions, httpOnly secure sameSite cookies, login rate limiting, logout.
- Roles: STUDENT, COLLEGE_ADMIN (UI label "Campus Admin"), ACADEMIC_WING, CAMPUS_CHIEF,
  TU_ADMIN, HOSPITAL. Six dashboard shells with real empty states.
- Enforce permissions on the server in one authorization module used by every page, action
  and route. Do not rely on middleware/proxy alone.

3. UI (the reference HTML is the only design specification)
- Its base64 fonts make it large. Strip data: URLs before reading it.
- Copy its CSS variables, colours, type scale, buttons, hovers, cards, tags, inputs, radii,
  borders, shadows, spacing, focus ring and breakpoints exactly. Extract Quicksand, Figtree
  and Deva into local font files. No other design system or UI library.
- Build reusable Button, Card, Tag, Field, SubNav, EmptyState, Toast and Header.
- Header: identical logo and four links (Home, Student, Admin, Hospital) with the same
  active state. "Admin" leads each admin role to its own dashboard. Logged-out users go to
  login; wrong roles get a 403. Logout and notifications go in the sub-heading row, never
  the header.
- Home hero: only the Insured logo (the header's SVG mark and wordmark, centred) and the
  heading "Your paperwork, made simple". Remove the Kabir Thapa card, progress list,
  description and "Start a claim"/"Track a claim" buttons.
- Keep the portal cards and facts strip below the hero. Remove the demo footer text, "Reset
  demo", sample people and localStorage data logic.

4. BACKEND AND DATABASE
- Tables: users (role, roll number or username, campus, hospital), sessions, hospitals,
  applications, stage_submissions (application, stage, attempt, status), documents,
  application_events (append-only), notifications.
- Stages: COLLEGE_ADMIN, ACADEMIC_WING, CAMPUS_CHIEF, TU, HOSPITAL.
- Statuses: LOCKED, DRAFT, SUBMITTED, APPROVED, REJECTED, REVISION_REQUIRED.
- One pure, typed state machine. Campus stages forward automatically on approval. TU and
  HOSPITAL need a student submit. No stage can be skipped.
- Returns: ACADEMIC_WING may return to the student; CAMPUS_CHIEF to ACADEMIC_WING or the
  student; TU to the student or ACADEMIC_WING; HOSPITAL to the student. Returning to the
  student from a campus stage restarts at COLLEGE_ADMIN. Returning to an earlier stage
  invalidates that stage's and later approvals but keeps old files in history.
- REJECTED allows a new attempt on the same stage. Only the current stage's role may act.
  One active application per student.

5. INTEGRATION
This is the base. Later phases change statuses only through the state machine and check
access only through the authorization module.

6. TESTING
bun test for every allowed and forbidden transition and role permission; login, logout and
forbidden-route tests; typecheck, lint, production build. Compare the home page with the
reference at 1280px and 390px.

7. SUMMARY
What was built, test commands with real results, anything not done.

8. GIT
Do not commit, push or merge while implementing, and never push to main. After tests, run
git status and git diff --stat, group the actual changes into logical units, then print one
copy-paste block with real paths:
  git switch -c feat/phase-1-foundation
  git status
  git add <paths> && git commit -m "<conventional message>"   (repeat per group, 3 or more)
  git status   (git add . and commit only if intended files remain)
  git push -u origin feat/phase-1-foundation
  gh pr create --base main --title "..." --body "..."
Confirm .env and uploads are ignored.

9. PULL REQUEST
Title: feat: project foundation, roll-number auth, RBAC and home page
Body from actual work: Summary, Technical changes, Testing performed, Screenshots/demo
notes, Known limitations.
```

## Prompt 2

```text
1. PHASE AND OBJECTIVE
Phase 2 of 5: student dashboard, FSU letter editing, uploads, first submission.
Branch: feat/phase-2-student-pdf
First: git switch main && git pull --ff-only; confirm Phase 1 is merged, otherwise stop.
Read docs/ARCHITECTURE.md and existing code. Extend, do not rebuild.

2. IMPLEMENTATION
- Student dashboard: current office, five-stage progress, application and document history.
- Download the blank assets/fsu_letter.pdf. If it is missing, stop and ask me; do not create
  a substitute.
- In-app editor: render with PDF.js; add, move, resize, edit and delete textboxes on any
  page; choose font size; Nepali and English.
- Save drafts on the server and reopen them. Export with pdf-lib by rendering each textbox
  in the browser with the Deva/Figtree fonts to a high-resolution transparent PNG and
  embedding it at matching PDF coordinates, so Devanagari shapes correctly. Handle zoom,
  page rotation and coordinate conversion.
- Download the completed PDF.
- Upload the completed letter and student ID card (JPG, PNG, PDF), preview both, and submit
  to Campus Admin. This creates the application.

3. UI
Follow docs/reference/demo-html.html strictly: existing components, .two layout, steps list,
progress bar, tags, .letter paper style, .item rows and form grid. Editor controls use the
same buttons and inputs. Usable at 390px.

4. BACKEND AND DATABASE
- Storage interface with private local-disk implementation outside public/, random keys,
  replaceable with S3-compatible storage. No direct file URLs; every read is authenticated
  and authorized.
- Validate file signature, 10 MB limit, page limit, encrypted or corrupt PDFs, file names;
  store a checksum.
- Submitted files are immutable; new attempts create new versions.
- Submission is one transaction through the state machine with an application_event and a
  notification for Campus Admins.

5. INTEGRATION
Use Phase 1 auth, authorization, state machine and components. Later stages stay locked on
the server.

6. TESTING
Unit tests for coordinate conversion and validation. Integration tests: other users cannot
read a file; duplicate submit is blocked. End-to-end: edit, save, reload, download, upload,
submit. Render the exported PDF to an image and check Nepali matras and conjuncts.
Typecheck, lint, build.

7. SUMMARY
What was built, real test results, anything not done.

8. GIT
Do not commit, push or merge while implementing, and never push to main. After tests, run
git status and git diff --stat, group actual changes, and print one copy-paste block with
real paths: git switch -c feat/phase-2-student-pdf; git status; several git add <paths> +
git commit -m pairs (conventional, 3 or more); git status (git add . only for intended
leftovers); git push -u origin feat/phase-2-student-pdf; gh pr create --base main with full
title and body. Never commit secrets or uploaded files.

9. PULL REQUEST
Title: feat: student dashboard, FSU letter editor and first submission
Body from actual work: Summary, Technical changes, Testing performed, Screenshots/demo
notes, Known limitations.
```

## Prompt 3

```text
1. PHASE AND OBJECTIVE
Phase 3 of 5: Campus Admin, Academic Wing and Campus Chief workflows, student side included.
Branch: feat/phase-3-campus-approvals
First: git switch main && git pull --ff-only; confirm Phase 2 is merged, otherwise stop.
Read docs/ARCHITECTURE.md and existing code. Extend, do not rebuild.

2. IMPLEMENTATION
- One reusable, role-configured review system: notifications, queue, student details,
  preview, download, upload, comments, history, decision. Used by these three roles now and
  by TU and Hospital next.
- Queue filters: pending, approved, rejected, revision required.
- Approval requires uploading the scanned stamped/signed file, confirmed in a step showing
  it beside the student's details.
- Campus Admin: downloads the filled form, stamps it, uploads it; forwards to Academic Wing.
- Academic Wing: downloads it, prepares the official campus letter outside the app, uploads
  it; forwards to Campus Chief.
- Campus Chief: downloads the letter, signs it, uploads the signed copy.
- Student is notified and downloads the signed letter. The unsigned letter is never visible
  to the student.
- Reject, request revision and return follow the state machine and require a comment.
- Student sees current office, progress, comments, and can correct and resubmit (reopening
  the editor draft) without losing history.

3. UI
Follow docs/reference/demo-html.html strictly: two-column queue with .item rows, .letter
preview, action card, .sub tabs, table, tags, steps list and progress bar. No new styles.

4. BACKEND AND DATABASE
- Campus roles see only their campus and only documents for stages they are handling or
  have handled.
- Each decision is one transaction: status check, file, event, notification. Simultaneous
  decisions: only the first succeeds.
- Validate office uploads like student uploads. Never overwrite a file.

5. INTEGRATION
Use the existing state machine, storage and authorization. Students can still download
earlier approved documents.

6. TESTING
End-to-end through all three offices, plus every return path and rejection. Negative tests:
stage skipping, wrong role or campus, another student's file ID, student reading the
unsigned letter, double decision, approval without a file. Typecheck, lint, build.

7. SUMMARY
What was built, real test results, anything not done.

8. GIT
Do not commit, push or merge while implementing, and never push to main. After tests, run
git status and git diff --stat, group actual changes, and print one copy-paste block with
real paths: git switch -c feat/phase-3-campus-approvals; git status; several git add <paths>
+ git commit -m pairs (conventional, 3 or more); git status (git add . only for intended
leftovers); git push -u origin feat/phase-3-campus-approvals; gh pr create --base main with
full title and body.

9. PULL REQUEST
Title: feat: campus approval workflow
Body from actual work: Summary, Technical changes, Testing performed, Screenshots/demo
notes, Known limitations.
```

## Prompt 4

```text
1. PHASE AND OBJECTIVE
Phase 4 of 5: TU approval, medical test request, Hospital approval.
Branch: feat/phase-4-tu-hospital
First: git switch main && git pull --ff-only; confirm Phase 3 is merged, otherwise stop.
Read docs/ARCHITECTURE.md and existing code. Reuse the review system; do not duplicate it.

2. IMPLEMENTATION
- Student submits the Campus Chief's signed letter to TU with one action. The server
  attaches the approved original; the student cannot substitute another file.
- TU dashboard: download, process, upload the approved TU letter; reject, request revision,
  comment, or return a faulty campus letter to Academic Wing. Student is notified and
  downloads the TU letter.
- Student selects an active hospital, lists the medical tests wanted (one row per test,
  optional doctor's slip attachment) and submits; the server attaches the TU letter.
- Hospital dashboard: review tests and TU letter; approve by uploading the stamped approval
  slip, reject, or request revision. Approval covers the whole request and completes the
  application.
- Student is notified and downloads the slip. A new application can then be started; old
  ones remain accessible.

3. UI
Follow docs/reference/demo-html.html strictly, using its hospital and admin portal patterns.
Do not add the demo's bill calculator or doctor step.

4. BACKEND AND DATABASE
- Add a table for requested tests. Store the chosen hospital on the submission.
- TU sees only TU-stage submissions. Hospital users see only requests sent to their
  hospital and only attached documents.
- Medical data: authenticated streaming, no-store headers, nothing medical in logs or
  notification text, downloads recorded.

5. INTEGRATION
All five stages use the same state machine. History, notifications and downloads work
across every stage.

6. TESTING
One end-to-end test through all five stages and six roles, plus revision, rejection and
return at TU and Hospital. Negative tests: other hospital, TU reading medical requests,
skipping TU, submitting on a completed application. Typecheck, lint, build.

7. SUMMARY
What was built, real test results, anything not done.

8. GIT
Do not commit, push or merge while implementing, and never push to main. After tests, run
git status and git diff --stat, group actual changes, and print one copy-paste block with
real paths: git switch -c feat/phase-4-tu-hospital; git status; several git add <paths> +
git commit -m pairs (conventional, 3 or more); git status (git add . only for intended
leftovers); git push -u origin feat/phase-4-tu-hospital; gh pr create --base main with full
title and body.

9. PULL REQUEST
Title: feat: TU and hospital approval workflows
Body from actual work: Summary, Technical changes, Testing performed, Screenshots/demo
notes, Known limitations.
```

## Prompt 5

```text
1. PHASE AND OBJECTIVE
Phase 5 of 5: tracking, notification centre, audit trail, insurance information, hardening.
Branch: feat/phase-5-tracking-release
First: git switch main && git pull --ff-only; confirm Phase 4 is merged, otherwise stop.
Read docs/ARCHITECTURE.md and existing code. Extend and fix; do not rewrite working parts.

2. IMPLEMENTATION
- Journey view: all five stages, current office, pending/approved/rejected/revision states,
  comments, the student's next action, re-upload and downloads. Progress updates after
  every action.
- Notification centre for all roles: unread count, mark read, links to items, polling.
- Timeline from application_events: every upload, submission, decision, return and revision
  with actor, role and time (Asia/Kathmandu), filtered by permission.
- Insurance section in the student dashboard: covered and non-covered expenses, discount
  information, list of hospitals under the service with address and contacts. Load it from
  the database through a documented seed file. Do not invent coverage, percentages,
  hospitals or phone numbers; ask me for official data and show empty states until then.
  Ask me to confirm the home page's "90%" and "7 office visits" claims and its "3 portals"
  wording; correct or remove anything unconfirmed.

3. UI
Audit every page against docs/reference/demo-html.html: colours, fonts, buttons, hovers,
header, spacing, cards, inputs, tags, 760px and 480px breakpoints, focus and reduced motion.
Fix deviations. Cover loading, error, empty and success states.

4. BACKEND AND DATABASE
Events stay append-only. Paginate queues, histories and notifications; add indexes. Add
security headers, CSRF protection, validation on every mutation, safe errors and session
expiry. Document environment variables, backups and deployment (persistent file storage is
required).

5. INTEGRATION
Trace every step (student form, Campus Admin, Academic Wing, Campus Chief, student download,
TU submission, TU letter download, test request, hospital slip) to a screen and a test in
docs/TRACEABILITY.md. Fix gaps.

6. TESTING
Full suite, end-to-end happy path and revision at every stage, authorization matrix for
every role against every route, action and document, dependency audit, typecheck, lint,
production build, and clean setup from an empty database using only the README.

7. SUMMARY
Production-readiness report: passed, fixed, still open. Do not call it ready if anything
fails or official data is missing.

8. GIT
Do not commit, push or merge while implementing, and never push to main. After tests, run
git status and git diff --stat, group actual changes, and print one copy-paste block with
real paths: git switch -c feat/phase-5-tracking-release; git status; several git add <paths>
+ git commit -m pairs (conventional, 3 or more); git status (git add . only for intended
leftovers); git push -u origin feat/phase-5-tracking-release; gh pr create --base main with
full title and body.

9. PULL REQUEST
Title: feat: tracking, insurance information and release hardening
Body from actual work: Summary, Technical changes, Testing performed, Screenshots/demo
notes, Known limitations.
```