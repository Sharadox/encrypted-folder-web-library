# @sharadox/encrypted-folder-web-library

The server side of end-to-end encrypted folders (a calendar, a vault): the folder, member, key-wrap and item tables
for any schema, and the folder API's route handlers with their permission checks. The server never decrypts
anything: it stores ciphertext, wraps and signatures, and decides who may write, delete and share. It serves both
Sharadox Calendar (schema `calendar`) and Sharadox Credentials (schema `credentials`), and any product built on
folders.

The client side (keys, encryption, signatures, the agent client `folder-client` and its in-memory reference server
`test-folder-server`) is [`@sharadox/end-to-end-encryption-web-library`](https://github.com/Sharadox/end-to-end-encryption-web-library);
this library behaves exactly like that reference server, on Postgres. The design is the workspace plan
[`plan/2026-12-26-privacy-encryption.md`](https://github.com/Sharadox/sharadox-tool/blob/development/plan/2026-12-26-privacy-encryption.md).

## Install

```sh
pnpm add @sharadox/encrypted-folder-web-library kysely
```

Node 26 or later, Postgres 18 (for `uuidv7()`), the account system's tables in the same database
(`account.account`, `account.access`, `account.application_account` by default). The test helpers
(`test-folder-database`, `test-folder-api`) also need `@electric-sql/pglite` (a development dependency is enough).

## Setup in a product

1. **Migrate** the product's schema as a deploy step: `await migrateFolder(database, { schema: "calendar" })`.
2. **Give each request a context** (`FolderContext`): the database with the schema first in its search path, the
   caller resolved from its cookies or Access token with account-web-library (`null` when there is none), a
   `readPublicKeys` that answers account-web-library's public keys, and the caller's Application Account for the
   audit columns. A product whose server must read part of an item (Calendar's event times, for reminders) adds a
   `readable` hook (see Readable parts below).
3. **One line per route**, for every path of `FOLDER_API_PATH` but `public-key-read` (account-web-library's):

```ts
// src/app/api/item/create/route.ts
import { answerFolderApi } from "@sharadox/encrypted-folder-web-library/folder-api-answer";
import { folderContext } from "@sharadox/sharadox-calendar-web-library/folder-context"; // the product's own

export const POST = async (request: Request) => answerFolderApi(request, await folderContext(request));
```

4. **Rate limiting and request size are the site's**: put the routes behind protection-web-library's limits (per
   caller and per address) and a body limit that allows `CONTENT_MAXIMUM_LENGTH` (about 1.4 MB of text).
5. **Empty the trash daily**: `await emptyTrash(database)` deletes items in the trash for 30 days.

## Readable parts (not encrypted)

Some products must read a little of an item on the server: Sharadox Calendar sends reminders, so it keeps each
event's times readable (marked **Not Encrypted** in its interface, with the reason). The client sends them beside
the ciphertext as `readable` (any JSON value, at most `READABLE_MAXIMUM_LENGTH`, 16 KiB of JSON in UTF-8) on
`item-create` and `item-write`, and the product stores them in its own table through `FolderContext.readable`:

```ts
const context: FolderContext = {
  // …database, identity, readPublicKeys, actor…
  readable: {
    check: (value) => isEventTime(value), // false: the whole change is refused as invalid (400)
    write: async (transaction, itemId, value) => {
      await transaction
        .withTables<{ event_time: EventTimeTable }>()
        .insertInto("event_time")
        .values({ item_id: itemId, ...toColumns(value) })
        .onConflict((conflict) => conflict.column("item_id").doUpdateSet(toColumns(value)))
        .execute();
    },
    read: async (database, itemIds) => {
      const rows = await database
        .withTables<{ event_time: EventTimeTable }>()
        .selectFrom("event_time")
        .selectAll()
        .where("item_id", "in", itemIds)
        .execute();
      return new Map(rows.map((row) => [row.item_id, fromColumns(row)]));
    },
  },
};
```

- Both run inside the item's own transaction, after the permission checks: `check` before anything is written,
  `write` after the item's rows. A refusal or a throw rolls the item back too, so an item never exists without its
  readable part (two separate calls could half-fail).
- `read(database, itemIds)` gives them back: `item-list` and `item-read` call it once per request (one page, one
  item), after the permission checks, and each entry carries its value as `readable`, left out when the map has
  nothing for it (or there is no hook). `readable-attach`'s `attachReadable(context, entries)` does it for a
  product's own routes.
- A body without `readable` never calls the hook (an `item-write` without it leaves the stored readable part as it
  was); a body with `readable` on a context without the hook is refused as `invalid` (400). An unauthorized,
  forbidden or missing-folder request never reaches the hook.
- `item-move`, `item-delete`, `item-restore` and `trash-empty` don't call it: the product's table follows the item
  by its foreign key (`item_id uuid references item (id) on delete cascade`), so a purged item takes its readable
  part with it. Sharadox Credentials has no hook: everything of its items is encrypted.

## Identities

- The caller (`FolderCaller`) is `{ kind: "account" | "access", identifier, ownerAccountId }`: `identifier` is what
  the wire and the client's associated data use (an account's Identifier, an artificial-intelligence Access's id),
  `ownerAccountId` the account it is or belongs to. The tables store the account's id
  (`folder_member_account.account_id`) or the Access's (`folder_member_access.access_id`), so the stored id of a
  caller is `ownerAccountId` for an account and `identifier` for an Access.
- `readPublicKeys(lookup, caller)` takes `{ kind, identifier }` (adding a member, making a folder) or `{ kind, id }`
  (listing members) and answers `{ id, identifier, encryptionPublicKey, signingPublicKey }`, or `null` when nobody
  has it or the caller may not see it (an Access of another account).

## Rules (the reference server's)

- **Reading** is holding the key: any member who accepted reads items; any current member, invited or not, lists
  the members. **Write** creates and changes items; **delete** puts them in the trash and back; **share** adds,
  sets and removes members, renames the folder and rotates its key. The **owner** (the account that made the folder,
  or the owner account of the Access that made it) has all four, can't be removed or changed, and alone deletes the
  folder.
- **One default folder per account:** `folder-create` with `default: true` also makes the folder its owner account's
  default (the one a product opens first, Calendar's "Personal"), in the same transaction. At most one per account,
  kept by a unique index, never a read first, so two tabs making it at once leave one; the other is refused as
  `default-exists` (409) and nothing of it is written. `folder-list` marks the caller's own default with
  `default: true` (its owner account and that account's Accesses see it; other members see `false`), so a client
  refused with `default-exists` finds the one there is. A deleted default folder makes room for a new one; a folder
  passed to another owner drops its default (the old owner's, while the new one may have their own).
- **Invitations:** a new member sees the folder (`invitation: true`) and accepts before reading.
- **Removing a member** makes it former (kept, with its public keys, to check what it signed), deletes its wraps at
  once and starts a **rotation**: until the remover's client sends the next generation, with a wrap for every
  current member and the rewrapped key of every item (trash included), each exactly once, writes are refused.
- **A member's account or Access deleted** (not one already removed) had the folder key too, so the database marks
  the folder for a rotation itself (migration `0004-member-delete-rotation`): writes are refused and folder-list
  says `rotation: true` until a member who may share sends the next generation (end-to-end-encryption-web-library's
  `folderRotate`). Any number of departures make one rotation.
- **Generations:** every write names the folder key's generation it encrypted under; any other one, or one during a
  rotation, is a conflict.
- **Ids** of folders and items are UUIDv7s made in the client (the associated data needs them first): checked, and a
  taken one is a conflict.
- **Answers:** 200 with JSON; refusals `{ "error": reason }`: `invalid` 400 (a body of the wrong shape, checked
  before anything else), `unauthorized` 401, `forbidden` 403, `not-found` 404 (an id that can't exist is simply not
  found), `method-not-allowed` 405, `conflict` 409, `default-exists` 409, `rotation` 409 (a write while the folder waits for its next generation).

## Tables

In the product's schema, by the workspace's Database rules (singular names, UUIDv7 ids, a table per type, presence
tables, the audit columns referencing `account.application_account`):

| Table                                              | Columns (besides id and audit)                                                                                                                         |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `folder`                                           | `metadata_ciphertext`, `metadata_signature`, `metadata_signing_public_key`                                                                             |
| `folder_owner`                                     | `folder_id` (unique), `account_id`: exactly one per folder; the folder goes with the owner's account                                                   |
| `folder_key`                                       | `folder_id`, `generation` (unique pair; the newest is current)                                                                                         |
| `folder_key_rotation`                              | `folder_id` (unique): presence, a rotation pending                                                                                                     |
| `folder_member`                                    | `folder_id`                                                                                                                                            |
| `folder_member_account`, `folder_member_access`    | `folder_member_id` (unique), `account_id` / `access_id`: exactly one, the member going with it                                                         |
| `folder_member_write`, `_delete`, `_share`         | `folder_member_id` (unique): presence, the permission                                                                                                  |
| `folder_member_invitation`, `folder_member_former` | `folder_member_id` (unique): presence                                                                                                                  |
| `folder_key_wrap`                                  | `folder_key_id`, `folder_member_id` (unique pair), `wrapped_key`, `signature`, `signing_public_key`                                                    |
| `item`                                             | `folder_id`                                                                                                                                            |
| `item_version`                                     | `item_id`, `folder_key_id`, `number` (unique per item; the highest is current), `wrapped_key`, `content_ciphertext`, `signature`, `signing_public_key` |
| `item_deleted`                                     | `item_id` (unique): presence, in the trash                                                                                                             |
| `folder_default`                                   | `folder_id` (unique), `account_id` (unique): presence, the owner account's default folder, at most one per account                                     |

When an account or an Access is deleted (the account system deleting an account, or a test data reset), its folders
go with it, and everything under them (keys, wraps, members, items, versions); its memberships in other folders go
too, the folders staying. Migration `0002-orphan-delete` does it at once, in the statement that deleted the account
or Access, so the commit's exactly-one checks find nothing without an owner or a type, even when the same transaction
changed those rows first. An owner or a member's type deleted on purpose, its account still there, can still be
switched inside one transaction (the checks wait for the commit).

Migration `0003-folder-default` adds `folder_default`. It names the owner account itself, so "one per account" is a
plain unique index on `account_id`, and a foreign key `(folder_id, account_id)` to `folder_owner` (made unique on that
pair) keeps the copy right: it can only name the folder's owner, and goes with the owner row (the folder deleted, the
owner's account deleted, or the owner row replaced to pass the folder on). A trigger before an update of the owner
row that changes it drops the default too.

Migration `0004-member-delete-rotation` replaces the member orphan triggers: when a member's account or Access is
deleted and the member wasn't former, the folder gets its `folder_key_rotation` row (once).

Migration `0005-member-delete-actor` writes those triggers again for the account site's real path: an account
deleting itself acts as its own Application Account (account-web-library's `asActor`), which the same deletion
removes, so the mark would name a gone actor and the whole deletion would be refused. A gone actor is set aside for
the mark (a system job: no `created_by`) and put back after it; a living one (an account deleting one of its
Accesses) still signs it. Products migrated with 0004 need 0005 before a member can delete their account.

Migration `0006-member-delete-anonymous` keeps a deleted account or Access as an **anonymous former member** in every
folder it belonged to but its own (`folder_member_anonymous`): no account or Access link and nothing personal, only its
latest public encryption and signing keys and their generation (1 for an Access), so the items and wraps it signed
still verify. A trigger before the account's or Access's row goes (on the account system's `account` and `access`
tables, one per product schema, named `<schema>_folder_member_anonymous_keep`) copies the keys from `accountKeyTable`
(`account.account_key`) or `accessKeyTable` (`account.access_key`), marks a current member former and its folder for a
new key, and deletes its wraps and permissions. folder-member-list gives it as `kind: "anonymous"`, `identifier: null`,
`former: true`, with those keys. An account or Access without keys leaves no anonymous member. The public keys are
**Not Encrypted**: they are public by nature, and kept only so the remaining items' signatures can be checked.

## API

Every module is imported by its path: `@sharadox/encrypted-folder-web-library/<module>`.

### Database

- `folder-migration`: `createFolderMigrations({ schema, accountTable?, accessTable?, actorTable? })` (forward-only,
  checksummed migrations for database-web-library's `migrate`), `FOLDER_MIGRATION_TABLE` (`folder_migration`),
  `FOLDER_TABLES`, `KEY_MAXIMUM_LENGTH` (1 024), `METADATA_MAXIMUM_LENGTH` (65 536), `CONTENT_MAXIMUM_LENGTH`
  (1 400 000).
- `folder-migrate`: `migrateFolder(database, options)`: runs them in the schema (made when missing) on one
  connection, restoring its search path; answers the names applied.
- `folder-database/type`: `FolderDatabase`, the tables for Kysely.
- `trash-empty`: `emptyTrash(database, { now? })`, `TRASH_DAYS` (30).
- `maintenance-answer`: `answerMaintenance(request, { database, secret, extra?, empty? })`, a product's daily
  `GET /api/maintenance` for Vercel's cron: only `Authorization: Bearer <secret>` passes (SHA-256 digests compared in
  constant time; no secret, a wrong token or no header answer 401 `{ error: "unauthorized" }` and nothing runs); then
  `emptyTrash`, then the product's `extra(database)`, answering `{ trashEmptied }` plus `extra: <its result>` when there
  is a hook; a throwing `extra` answers 500 `{ error: "maintenance-failed", trashEmptied }` without the error. Always
  `cache-control: no-store`.
  ```ts
  export const GET = async (request: Request) =>
    answerMaintenance(request, { database: (await runtime()).folderDatabase, secret: process.env.CRON_SECRET });
  ```

### Handlers

Each takes `(context: FolderContext, input)` and answers `FolderAnswer` (`{ status, body }`); reads take the query
(`FolderQuery`), changes the parsed JSON body (checked here).

| Module                 | Function             | Route                            | Input                                                                |
| ---------------------- | -------------------- | -------------------------------- | -------------------------------------------------------------------- |
| `folder-list`          | `listFolders`        | `GET /api/folder/list`           | none                                                                 |
| `folder-create`        | `createFolder`       | `POST /api/folder/create`        | `{ id, metadata, wraps, default? }`                                  |
| `folder-rename`        | `renameFolder`       | `POST /api/folder/rename`        | `{ folderId, metadata }`                                             |
| `folder-delete`        | `deleteFolder`       | `POST /api/folder/delete`        | `{ folderId }`                                                       |
| `folder-member-list`   | `listFolderMembers`  | `GET /api/folder/member/list`    | `?folder=`                                                           |
| `folder-member-add`    | `addFolderMember`    | `POST /api/folder/member/add`    | `{ folderId, member, permission, wrappedKey, signature }`            |
| `folder-member-accept` | `acceptFolderMember` | `POST /api/folder/member/accept` | `{ folderId }`                                                       |
| `folder-member-set`    | `setFolderMember`    | `POST /api/folder/member/set`    | `{ folderId, memberId, permission }`                                 |
| `folder-member-remove` | `removeFolderMember` | `POST /api/folder/member/remove` | `{ folderId, memberId }`, answers `{ generation }`                   |
| `folder-key-rotate`    | `rotateFolderKey`    | `POST /api/folder/key/rotate`    | `{ folderId, generation, metadata, wraps, items }`                   |
| `item-list`            | `listItems`          | `GET /api/item/list`             | `?folder=&cursor=&limit=` (keyset, at most 100, `ITEM_PAGE_MAXIMUM`) |
| `item-read`            | `readItem`           | `GET /api/item/read`             | `?item=`                                                             |
| `item-create`          | `createItem`         | `POST /api/item/create`          | `{ id, folderId, generation, version, readable? }`                   |
| `item-write`           | `writeItem`          | `POST /api/item/write`           | `{ itemId, generation, version, readable? }`                         |
| `item-move`            | `moveItem`           | `POST /api/item/move`            | `{ itemId, folderId, generation, wrappedKey }`                       |
| `item-delete`          | `deleteItem`         | `POST /api/item/delete`          | `{ itemId }`                                                         |
| `item-restore`         | `restoreItem`        | `POST /api/item/restore`         | `{ itemId }`                                                         |

- `folder-api-answer`: `answerFolderApi(request, context)`: routes a Web `Request` to its handler and answers a
  `Response` (JSON, `cache-control: no-store`). With `context.authorize` it first asks the account system about the
  route's Action and way (`FOLDER_ROUTE_WAY`): a refusal answers 403 `{ error: "forbidden", reason }` (`prohibition`
  for a Ban, `authentication` for a way needing a fresh sign-in), before the body is read.
- `folder-route-way`: `FOLDER_ACTIONS` (`folder`, `item`, `folder-member`), the Actions a product declares in every
  way, and `FOLDER_ROUTE_WAY`, each route's `{ action, way }` (lists and reads `read`; makes `create`; rename, key
  rotate, move, restore, member set and accept `write`; delete and member remove `delete`). Types `FolderAction`,
  `FolderWay`, `FolderRouteWay`, `FolderAuthorization` in `folder-route-way/type`.
- `folder-api-path`: `FOLDER_API_PATH`, every path of the API (end-to-end-encryption-web-library's own list).
- `folder-api-type/type`: the wire types (`FolderEntry`, `MemberEntry`, `ItemEntry`, `ItemPage`, `FolderApiBody`…).
  They are end-to-end-encryption-web-library's `folder-api/type`, re-exported, so server and client never drift.
- `folder-context/type`: `FolderContext`, `FolderCaller`, `PublicKeyLookup`, `PublicKeyRecord`, `FolderAnswer`,
  `FolderQuery`, `FolderReadableHook` (`check(readable)`, `write(transaction, itemId, readable)`,
  `read(database, itemIds)`).
- `folder-refusal`: `FolderRefusal` (a reason and its status); `folder-refusal/type`: `FolderRefusalReason`.
- `folder-answer`: `answerFolder(work)`, how every handler answers.
- `folder-body-shape`: `parseFolderBody(change, input)`, `parseFolderQuery(parameters)`, `READABLE_MAXIMUM_LENGTH`
  (16 384 bytes).
- `readable-prepare`: `prepareReadable(context, body)`: an item change's readable part as two steps (`check()`,
  `write(transaction, itemId)`), for a product's own item routes.
- `readable-attach`: `attachReadable(context, entries)`: the entries with their readable parts, one `read` for all.
- `folder-store`: the queries the handlers share (`lockFolder`, `lockItem`, `readMembers`, `checkMember`,
  `checkWritable`, `readItemEntries`, `changeInTransaction`…), for a product that adds its own routes on folders.
- `uuid-version-7-check`: `isUuidVersion7(value)`.

### Testing

- `test-folder-database`: `createTestFolderDatabase({ schema? })`: PGlite with the tables and stand-ins for the
  account system's (`createAccount`, `createAccess`, `createActor`, `deleteAccount`, `deleteAccess`).
- `test-folder-api`: `createTestFolderApi({ schema? })`: the API over it, with accounts and Accesses whose keys are
  opaque texts, `request(user, path, body?)`, and helpers (`createFolder`, `addMember`, `createItem`, `itemBody`,
  `metadata`, `version`, `newId`…) for HTTP-level tests of a product's routes.

## Example

```ts
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";

const api = await createTestFolderApi({ schema: "credentials" });
const ana = await api.addAccount("ana");
const folderId = await api.createFolder(ana);
const itemId = await api.createItem(ana, folderId, "login");
(await api.request(ana, `/api/item/read?item=${itemId}`)).body; // { id, folderId, generation: 1, version, deleted: false }
await api.close();
```

## License

Sharadox Open Source License (Licença de Código Aberto Sharadox): see [LICENSE.md](LICENSE.md).
