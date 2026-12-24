# Insured

Insured digitizes the student medical insurance paperwork at Pulchowk Campus (TU). It does not
provide insurance. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it works.

## Setup

You need [Bun](https://bun.sh), Node.js 20.9 or later, and Docker (or your own PostgreSQL).

```sh
bun install
cp .env.example .env
docker compose up -d --wait
bun run db:migrate
bun run dev
```

Open http://localhost:3000.

## Create accounts

There is no sign-up. Accounts come from a CSV file:

```csv
role,roll_number,username,full_name,campus,hospital
STUDENT,079BCT001,,Full Name,Pulchowk Campus,
COLLEGE_ADMIN,,campus.admin,Full Name,Pulchowk Campus,
ACADEMIC_WING,,academic.wing,Full Name,Pulchowk Campus,
CAMPUS_CHIEF,,campus.chief,Full Name,Pulchowk Campus,
TU_ADMIN,,tu.admin,Full Name,,
HOSPITAL,,hospital.desk,Full Name,,Hospital Name
```

```sh
bun run accounts:create accounts.csv --out first.credentials.csv
```

The output file holds a temporary password for each account; hand them out, then delete the file.
Everyone must choose their own password at first login. If any line is wrong, no account is
created. Add `--create-hospitals` to create hospitals that are not in the database yet.

Git ignores `accounts.csv` and `*.credentials.csv`.

## Checks

```sh
bun run typecheck
bun run lint
bun run build
bun run test
```

The integration tests create and drop their own databases on the `DATABASE_URL` server, so that
user needs permission to create databases. The HTTP tests run the production build, so build
first.

## Deployment

The session cookie is `secure` in production, so serve the app over HTTPS. Behind reverse proxies,
set `TRUSTED_PROXY_HOPS` to their number to also limit logins per IP address.
