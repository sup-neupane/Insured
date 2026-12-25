# Insurance data

`data/insurance.json` holds what students see under "Insurance". It ships empty, and the page
then says that official information has not been added yet. Enter only what an official document
states.

```json
{
  "covered": [{ "title": "...", "details": "optional" }],
  "notCovered": [{ "title": "..." }],
  "discounts": [{ "title": "...", "details": "..." }],
  "hospitals": [{ "name": "...", "address": "...", "phones": ["..."], "email": "optional" }]
}
```

```sh
bun run insurance:seed              # reads data/insurance.json
bun run insurance:seed other.json
```

Loading replaces everything shown, in one transaction. A file with a missing field, an unknown
key, a repeated hospital name or a malformed phone number changes nothing.

A hospital listed here cannot receive requests until it also has an account
(`bun run accounts:create`, see the README).