# encrypted-folder-web-library: agent guide

Read the workspace guide first, [`../sharadox-tool/AGENTS.md`](https://github.com/Sharadox/sharadox-tool/blob/index/AGENTS.md): its rules are never broken, and its topic files in `../sharadox-tool/agent/topic/` (`library.md` and `engineering-standard.md` here) hold the details. This file holds only what is particular to this repository.

## What it is for

Server side of end-to-end encrypted folders (calendars, vaults): the folder, member, key-wrap and item tables for any schema, and the folder API's route handlers with their permission checks. The server stores only ciphertext.

## Commands

`pnpm install`, then `pnpm verify` runs every quick check (format, lint, type check, unit tests, build); `ship` runs it before pushing. Also:

- **Test:** `pnpm test:unit` (Vitest, 100% coverage), `pnpm test:benchmark`.
- **Build:** `pnpm build`.
- **Documentation:** `pnpm documentation:build` (`documentation-generate`: `documentation.json`, `llms.txt` and the README from the JSDoc and `source/guide/index.md`; never edit those three by hand, `pnpm lint` fails while they are stale).

## Where it fits

The server half of the end-to-end encrypted products (see the workspace's `plan/2026-12-26-privacy-encryption.md`):
Sharadox Calendar and Sharadox Credentials migrate its tables into their own schema and route the folder API to its
handlers. It never decrypts: it stores ciphertext, wraps and signatures and enforces write, delete and share. Its
rules are those of end-to-end-encryption-web-library's reference server (`test-folder-server`); a change to the wire
or the rules is made there first. It doesn't depend on the account system: the site resolves the caller and passes
`readPublicKeys`, and the migrations take the account tables' names. Its tables follow the workspace's Database
rules, built with database-web-library's helpers; its migrations are forward only (add a new numbered one, never
edit an applied one).

## Specialist

An agent opened here is this repository's specialist (the workspace guide's "Agents and worktrees"): it changes only this repository, ships with `ship`, `check` and `merge`, and reports back to the orchestrator.

## License

Sharadox Open Source License (Licença de Código Aberto Sharadox), version 0.3.0 (`LICENSE.md`; see `license.md`).
