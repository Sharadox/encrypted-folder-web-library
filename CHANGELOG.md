# Changelog

What changed in each version of `@sharadox/encrypted-folder-web-library`, newest first.

## 0.8.1

Documentation from its JSDoc: documentation.json, llms.txt and a short README, written by documentation-generate; a shorter agent guide.

## 0.8.0

Migration 0006-member-delete-anonymous: a deleted account or Access stays, in the folders it belonged to (not its own), an anonymous former member with only its public keys and their generation, so the items it signed still verify; folder-member-list gives it as kind anonymous with identifier null. New options accountKeyTable and accessKeyTable. end-to-end-encryption-web-library 0.6.

## 0.7.1

Migration 0005-member-delete-actor: a shared folder's member deleting its account (acting as its own Application Account, which the deletion removes) no longer fails on folder_key_rotation's created_by; the mark is then a system job's. Tested through account-web-library's real asActor and deleteAccount.

## 0.7.0

A write while the folder waits for its next key is refused with its own reason, rotation (409), apart from a stale generation's conflict.

## 0.6.1

end-to-end-encryption 0.5.0 (folderRotate), one copy with the products.

## 0.6.0

A member's deleted account or Access marks its folder for a new key in the database itself: writes wait until a member who may share sends the next generation.

## 0.5.0

Authorization through the account system: FOLDER_ACTIONS, FOLDER_ROUTE_WAY and FolderContext.authorize, asked before every route, a refusal answering 403 with its reason.

## 0.4.0

maintenance-answer: answerMaintenance(request, { database, secret, extra?, empty? }), the one daily maintenance route for every product: CRON_SECRET Bearer only (401 otherwise, nothing run), emptyTrash, then the product's extra work, answering { trashEmptied, extra? }; 500 maintenance-failed if extra throws; never cached.

## 0.3.0

One default folder per account: folder-create takes default: true (table folder_default, migration 0003-folder-default, one per account by a unique index, so two tabs at once leave one); a second is refused as 409 default-exists with nothing written; folder-list marks the caller's own default with default: true. Uses end-to-end-encryption-web-library 0.3.0's wire types.

## 0.2.1

Deleting an account no longer fails, and leaves nothing behind: migration 0002-orphan-delete deletes, in the same statement, the folders the account owned (with their keys, wraps, members, items and versions) and its memberships in other folders, and does the same for a deleted Access's memberships. Before, a transaction that changed those rows first, like the account system's reset (which deletes actors before accounts), failed at commit with "folder has 0 type rows (exactly-one)". Owners and member types can still be switched inside one transaction.

## 0.2.0

An optional readable hook (FolderContext.readable: check, write, read) lets a product keep part of an item NOT encrypted in its own table, written in the same transaction as item-create and item-write (a refusal or a failure rolls the item back) and given back by item-list and item-read as each entry's readable (one read per request). Bodies take readable up to READABLE_MAXIMUM_LENGTH (16 KiB); without the hook it is refused. Pins end-to-end-encryption-web-library 0.1.2-readable.10 for the readable wire types.

## 0.1.2

The folder API's paths and wire types are now end-to-end-encryption-web-library's own, re-exported, instead of a copy.

## 0.1.1

Encrypted folders on Postgres: the folder, member, key-wrap and item tables as migrations for any schema (calendar, credentials), and one handler per route of the folder API with the reference server's permission rules (owner, write, delete, share, invitations, former members, key rotation covering every member and item, generation checks), plus answerFolderApi for one-line Next.js routes, a daily trash job and test helpers.

## 0.1.0

Started from the Sharadox library template: the scaffold, its license and the branch flow.
