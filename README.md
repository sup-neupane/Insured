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
bun run insurance:seed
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

## Insurance information

The student dashboard shows what `bun run insurance:seed` loaded from `data/insurance.json`.
See [docs/INSURANCE_DATA.md](docs/INSURANCE_DATA.md). Use only official data.

## Environment variables

| Name | Required | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string. |
| `STORAGE_DIR` | In production | Folder for uploaded files, `storage` by default. |
| `TRUSTED_PROXY_HOPS` | No | Number of reverse proxies that append to `X-Forwarded-For`. 0 by default. |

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

Run one long-lived server with a persistent disk. Serverless and ephemeral hosts lose the
uploaded files.

```sh
bun install --frozen-lockfile
bun run db:migrate
bun run insurance:seed
bun run build
bun run start
```

- Serve it over HTTPS only. The session cookie is `secure` and the app sends HSTS.
- Set `STORAGE_DIR` to an absolute path on the persistent disk, outside the release folder.
  Several app servers would need to share that folder.
- Behind reverse proxies, set `TRUSTED_PROXY_HOPS` to their number. They must pass the public
  host in `Host` or `X-Forwarded-Host`, or every form is refused as cross-site.
- Sessions end 12 hours after login.

## Backups

The database and the files belong together. Back up the database first, then the files: files
are never rewritten, so the later file copy holds everything the database names.

```sh
pg_dump --format=custom --file=insured.dump "$DATABASE_URL"
tar -czf insured-files.tar.gz -C "$STORAGE_DIR" .
```

To restore, into an empty database and folder:

```sh
pg_restore --no-owner --dbname="$DATABASE_URL" insured.dump
tar -xzf insured-files.tar.gz -C "$STORAGE_DIR"
```

Both contain medical and personal data: encrypt them and limit who can read them.
