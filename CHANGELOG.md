# Changelog

What changed in each version of `@sharadox/encrypted-folder-web-library`, newest first.

## 0.1.2

The folder API's paths and wire types are now end-to-end-encryption-web-library's own, re-exported, instead of a copy.

## 0.1.1

Encrypted folders on Postgres: the folder, member, key-wrap and item tables as migrations for any schema (calendar, credentials), and one handler per route of the folder API with the reference server's permission rules (owner, write, delete, share, invitations, former members, key rotation covering every member and item, generation checks), plus answerFolderApi for one-line Next.js routes, a daily trash job and test helpers.

## 0.1.0

Started from the Sharadox library template: the scaffold, its license and the branch flow.
