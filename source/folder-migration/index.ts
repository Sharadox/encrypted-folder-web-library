import { auditMigration } from "@sharadox/database-web-library/audit-migration";
import { typeCountMigration } from "@sharadox/database-web-library/type-count-migration";
import { createTypeTable } from "@sharadox/database-web-library/type-table-create";
import { createTypeCheck } from "@sharadox/database-web-library/type-check-create";
import { checkIdentifier } from "@sharadox/database-web-library/identifier";
import type { Migration } from "@sharadox/database-web-library/migration/type";
import type { FolderMigrationOptions } from "@sharadox/encrypted-folder-web-library/folder-migration/type";

/**
 * The table that records which folder migrations a schema has applied, in that schema.
 *
 * @example
 * await migrate(database, createFolderMigrations({ schema: "calendar" }), { table: FOLDER_MIGRATION_TABLE });
 */
export const FOLDER_MIGRATION_TABLE = "folder_migration";

/**
 * Every table the folder migrations make (besides the migration records), for backups and checks.
 *
 * @example
 * FOLDER_TABLES.includes("item_version"); // true
 */
export const FOLDER_TABLES = [
  "folder",
  "folder_owner",
  "folder_key",
  "folder_key_rotation",
  "folder_member",
  "folder_member_account",
  "folder_member_access",
  "folder_member_write",
  "folder_member_delete",
  "folder_member_share",
  "folder_member_invitation",
  "folder_member_former",
  "folder_member_anonymous",
  "folder_key_wrap",
  "item",
  "item_version",
  "item_deleted",
  "folder_default",
] as const;

/**
 * The longest text of a key, a wrap or a signature the server takes.
 *
 * @example
 * signature.length <= KEY_MAXIMUM_LENGTH;
 */
export const KEY_MAXIMUM_LENGTH = 1024;
/**
 * The longest text of a folder's encrypted metadata the server takes.
 *
 * @example
 * metadata.ciphertext.length <= METADATA_MAXIMUM_LENGTH;
 */
export const METADATA_MAXIMUM_LENGTH = 65_536;
/**
 * The longest text of an item's encrypted content the server takes (about 1 MiB of bytes): a site's request size
 * limit should allow it.
 *
 * @example
 * version.contentCiphertext.length <= CONTENT_MAXIMUM_LENGTH;
 */
export const CONTENT_MAXIMUM_LENGTH = 1_400_000;

/** An id column, the same in every table: a UUIDv7 (made by the client for folders and items). */
const ID = "id uuid primary key default uuidv7() check (uuid_extract_version(id) = 7)";

/** A text the server only stores: base64url parts joined by dots (a key, a wrap, a signature or a ciphertext). */
const encoded = (column: string, maximum = KEY_MAXIMUM_LENGTH) =>
  `${column} text not null check (${column} ~ '^[A-Za-z0-9_.-]+$' and char_length(${column}) <= ${maximum})`;

/** The first migration: every table, check and function of the folders. */
function folderMigration(schema: string, accountTable: string, accessTable: string, actorTable: string): string {
  return `
      create schema if not exists ${schema};
      ${auditMigration({ schema, actorTable })}
      ${typeCountMigration(schema)}

      -- A calendar or a vault: its name, color and description are end-to-end encrypted and signed.
      create table folder (
        ${ID},
        ${encoded("metadata_ciphertext", METADATA_MAXIMUM_LENGTH)},
        ${encoded("metadata_signature")},
        ${encoded("metadata_signing_public_key")}
      );
      select audit_columns('folder');

      -- The account that owns it: exactly one, checked at commit (so ownership can pass in one transaction); when the
      -- owner's account goes, so does the folder.
      create table folder_owner (
        ${ID},
        folder_id uuid not null unique references folder (id) on delete cascade,
        account_id uuid not null references ${accountTable} (id) on delete cascade
      );
      create index folder_owner_account on folder_owner (account_id);
      select audit_columns('folder_owner');
      ${createTypeCheck("folder", ["folder_owner"], "exactly-one", { name: "folder_owner_count" })}

      -- The folder key's generations: 1 when made, one more after each member's removal. The newest is current.
      create table folder_key (
        ${ID},
        folder_id uuid not null references folder (id) on delete cascade,
        generation integer not null check (generation >= 1),
        constraint folder_key_generation_key unique (folder_id, generation)
      );
      select audit_columns('folder_key');

      -- A member was removed and the next generation isn't in place yet: writes are refused meanwhile.
      ${createTypeTable("folder_key_rotation", "folder")}

      -- Who belongs to a folder: exactly one of an account or an artificial-intelligence Access.
      create table folder_member (${ID}, folder_id uuid not null references folder (id) on delete cascade);
      create index folder_member_folder on folder_member (folder_id);
      select audit_columns('folder_member');
      create table folder_member_account (
        ${ID},
        folder_member_id uuid not null unique references folder_member (id) on delete cascade,
        account_id uuid not null references ${accountTable} (id) on delete cascade
      );
      create index folder_member_account_account on folder_member_account (account_id);
      select audit_columns('folder_member_account');
      create table folder_member_access (
        ${ID},
        folder_member_id uuid not null unique references folder_member (id) on delete cascade,
        access_id uuid not null references ${accessTable} (id) on delete cascade
      );
      create index folder_member_access_access on folder_member_access (access_id);
      select audit_columns('folder_member_access');
      ${createTypeCheck("folder_member", ["folder_member_account", "folder_member_access"], "exactly-one")}

      -- What a member may do besides reading (a row means yes), whether it hasn't accepted yet, and whether it was
      -- removed (kept while items it signed remain, to check their signatures).
      ${createTypeTable("folder_member_write", "folder_member")}
      ${createTypeTable("folder_member_delete", "folder_member")}
      ${createTypeTable("folder_member_share", "folder_member")}
      ${createTypeTable("folder_member_invitation", "folder_member")}
      ${createTypeTable("folder_member_former", "folder_member")}

      -- A generation's key, wrapped to one member's public key and signed by whoever wrapped it.
      create table folder_key_wrap (
        ${ID},
        folder_key_id uuid not null references folder_key (id) on delete cascade,
        folder_member_id uuid not null references folder_member (id) on delete cascade,
        ${encoded("wrapped_key")},
        ${encoded("signature")},
        ${encoded("signing_public_key")},
        constraint folder_key_wrap_member_key unique (folder_key_id, folder_member_id)
      );
      create index folder_key_wrap_member on folder_key_wrap (folder_member_id);
      select audit_columns('folder_key_wrap');

      -- An event or a credential: its versions hold the ciphertext; the highest number is current.
      create table item (${ID}, folder_id uuid not null references folder (id) on delete cascade);
      create index item_folder on item (folder_id, id);
      select audit_columns('item');
      create table item_version (
        ${ID},
        item_id uuid not null references item (id) on delete cascade,
        folder_key_id uuid not null references folder_key (id) on delete cascade,
        number integer not null check (number >= 1),
        ${encoded("wrapped_key")},
        ${encoded("content_ciphertext", CONTENT_MAXIMUM_LENGTH)},
        ${encoded("signature")},
        ${encoded("signing_public_key")},
        constraint item_version_number_key unique (item_id, number)
      );
      create index item_version_folder_key on item_version (folder_key_id);
      select audit_columns('item_version');

      -- In the trash (emptied after 30 days).
      ${createTypeTable("item_deleted", "item")}

      -- A member whose account or Access went (its type row cascaded) goes too, and a folder whose owner's account
      -- went goes with it: at commit, so a type or an owner can still be switched inside one transaction. The names
      -- sort before the count checks', which then find nothing left to count.
      create function folder_member_without_type_delete() returns trigger
      language plpgsql set search_path = ${schema} as $$
      begin
        delete from folder_member where id = old.folder_member_id
          and not exists (select 1 from folder_member_account where folder_member_id = old.folder_member_id)
          and not exists (select 1 from folder_member_access where folder_member_id = old.folder_member_id);
        return null;
      end $$;
      create constraint trigger folder_member_account_delete after delete on folder_member_account
        deferrable initially deferred for each row execute function folder_member_without_type_delete();
      create constraint trigger folder_member_access_delete after delete on folder_member_access
        deferrable initially deferred for each row execute function folder_member_without_type_delete();
      create function folder_without_owner_delete() returns trigger
      language plpgsql set search_path = ${schema} as $$
      begin
        delete from folder where id = old.folder_id
          and not exists (select 1 from folder_owner where folder_id = old.folder_id);
        return null;
      end $$;
      create constraint trigger folder_owner_delete after delete on folder_owner
        deferrable initially deferred for each row execute function folder_without_owner_delete();
`;
}

/**
 * The second migration: a folder whose owner's account went, and a member whose account or Access went, go at once,
 * in the statement that deleted the account or Access, not at commit. The checks at commit run in the order their
 * rows changed: when the same transaction touched an owner or member row first (the account system's reset deletes
 * the actors before the accounts, which sets the rows' `created_by` to null), that row's check ran before the
 * deletion at commit and found the folder without an owner. A row deleted on purpose, its account still there (an
 * owner or a type switched inside one transaction), is left to the checks at commit as before.
 */
function orphanDeleteMigration(schema: string, accountTable: string, accessTable: string): string {
  const member = (type: "account" | "access", table: string) => `
      create function folder_member_${type}_orphan_delete() returns trigger
      language plpgsql set search_path = ${schema} as $$
      begin
        if not exists (select 1 from ${table} where id = old.${type}_id) then
          delete from folder_member where id = old.folder_member_id
            and not exists (select 1 from folder_member_account where folder_member_id = old.folder_member_id)
            and not exists (select 1 from folder_member_access where folder_member_id = old.folder_member_id);
        end if;
        return null;
      end $$;
      create trigger folder_member_${type}_orphan_delete after delete on folder_member_${type}
        for each row execute function folder_member_${type}_orphan_delete();`;
  return `
      ${member("account", accountTable)}
      ${member("access", accessTable)}
      create function folder_orphan_delete() returns trigger
      language plpgsql set search_path = ${schema} as $$
      begin
        if not exists (select 1 from ${accountTable} where id = old.account_id) then
          delete from folder where id = old.folder_id
            and not exists (select 1 from folder_owner where folder_id = old.folder_id);
        end if;
        return null;
      end $$;
      create trigger folder_owner_orphan_delete after delete on folder_owner
        for each row execute function folder_orphan_delete();
`;
}

/**
 * The fourth migration: a member whose account or Access is deleted (not one removed already, whose removal rotated)
 * had the folder key, so its folder is marked for a new generation (`folder_key_rotation`): writes are refused, and
 * the folder list says `rotation`, until a member who may share sends it (`folder-key-rotate`). Any number of
 * departures make one rotation; a folder going with its owner takes it.
 *
 * The fifth migration (given `actorTable`) writes the same functions again for the account site's real path: an
 * account deleting itself acts as its own Application Account (`asActor`), which the same deletion removes, so the
 * audit trigger would name a gone actor in the mark's `created_by` and refuse the whole deletion. A gone actor is set
 * aside for the mark (a system job, no `created_by`) and put back after it; a living one (an account deleting one of
 * its Accesses) still signs the mark.
 */
function memberDeleteRotationMigration(
  schema: string,
  accountTable: string,
  accessTable: string,
  actorTable?: string,
  anonymous = false,
): string {
  // From the fifth migration on, an actor that went in the same deletion (the account deleting itself, acting as its
  // own Application Account) is set aside while the folder is marked, so the mark is a system job's.
  const actorDeclare = actorTable
    ? `\n        actor text := current_setting('${schema}.actor', true);\n        gone boolean;`
    : "";
  const insert = "insert into folder_key_rotation (folder_id) values (departed) on conflict (folder_id) do nothing;";
  const mark = actorTable
    ? `gone := nullif(actor, '') is not null and not exists (select 1 from ${actorTable} where id = actor::uuid);
            if gone then perform set_config('${schema}.actor', '', true); end if;
            ${insert}
            if gone then perform set_config('${schema}.actor', actor, true); end if;`
    : insert;
  const keepAnonymous = anonymous
    ? "\n            and not exists (select 1 from folder_member_anonymous where folder_member_id = old.folder_member_id)"
    : "";
  const member = (type: "account" | "access", table: string) => `
      create or replace function folder_member_${type}_orphan_delete() returns trigger
      language plpgsql set search_path = ${schema} as $$
      declare
        departed uuid;${actorDeclare}
      begin
        if not exists (select 1 from ${table} where id = old.${type}_id) then
          select m.folder_id into departed from folder_member m
            where m.id = old.folder_member_id
              and not exists (select 1 from folder_member_former where folder_member_id = m.id)
              and exists (select 1 from folder where id = m.folder_id);
          delete from folder_member where id = old.folder_member_id
            and not exists (select 1 from folder_member_account where folder_member_id = old.folder_member_id)
            and not exists (select 1 from folder_member_access where folder_member_id = old.folder_member_id)${keepAnonymous};
          if departed is not null then
            ${mark}
          end if;
        end if;
        return null;
      end $$;`;
  return `
      ${member("account", accountTable)}
      ${member("access", accessTable)}
`;
}

/**
 * The sixth migration: an account or Access deleted stays, in every folder it belonged to but its own, an anonymous
 * former member (`folder_member_anonymous`): no account or Access link and nothing personal, only its public keys and
 * their generation (an Access's keys have one, 1), so the items and wraps it signed still verify. A trigger before the
 * account's or Access's row goes (its keys are still there then) copies its latest public keys into each of its
 * memberships, marks a current one former and its folder for a new key (as removing it would), and deletes its wraps
 * and permissions; the type check then counts the anonymous row as the member's type, and the orphan functions keep
 * it. An account or Access without keys (it never held a folder key) leaves no anonymous member, as before. The
 * triggers live on the account system's tables, named after this schema, one per product.
 */
function memberAnonymousMigration(
  schema: string,
  accountTable: string,
  accessTable: string,
  accountKeyTable: string,
  accessKeyTable: string,
  actorTable: string,
): string {
  const departure = (type: "account" | "access", table: string, keys: string, generation: string) => `
      create function folder_member_${type}_anonymous_keep() returns trigger
      language plpgsql set search_path = ${schema} as $$
      declare
        found record;
        member record;
      begin
        select ${generation} as generation, encryption_public_key, signing_public_key into found from ${keys}
          where ${type}_id = old.id${type === "account" ? " order by generation desc" : ""} limit 1;
        if found is null then return old; end if;
        for member in select m.id, m.folder_id,
            exists (select 1 from folder_member_former f where f.folder_member_id = m.id) as former
          from folder_member m join folder_member_${type} t on t.folder_member_id = m.id
          where t.${type}_id = old.id${
            type === "account"
              ? `
            and not exists (select 1 from folder_owner o where o.folder_id = m.folder_id and o.account_id = old.id)`
              : ""
          } loop
          insert into folder_member_anonymous (folder_member_id, generation, encryption_public_key, signing_public_key)
            values (member.id, found.generation, found.encryption_public_key, found.signing_public_key);
          if not member.former then
            insert into folder_member_former (folder_member_id) values (member.id);
            insert into folder_key_rotation (folder_id) values (member.folder_id) on conflict (folder_id) do nothing;
          end if;
          delete from folder_key_wrap where folder_member_id = member.id;
          delete from folder_member_write where folder_member_id = member.id;
          delete from folder_member_delete where folder_member_id = member.id;
          delete from folder_member_share where folder_member_id = member.id;
          delete from folder_member_invitation where folder_member_id = member.id;
        end loop;
        return old;
      end $$;
      create trigger ${schema}_folder_member_anonymous_keep before delete on ${table}
        for each row execute function ${schema}.folder_member_${type}_anonymous_keep();`;
  return `
      create table folder_member_anonymous (
        ${ID},
        folder_member_id uuid not null unique references folder_member (id) on delete cascade,
        generation integer not null check (generation >= 1),
        ${encoded("encryption_public_key")},
        ${encoded("signing_public_key")}
      );
      select audit_columns('folder_member_anonymous');
      drop trigger folder_member_type on folder_member;
      drop trigger folder_member_account_type on folder_member_account;
      drop trigger folder_member_access_type on folder_member_access;
      ${createTypeCheck("folder_member", ["folder_member_account", "folder_member_access", "folder_member_anonymous"], "exactly-one")}

      create or replace function folder_member_without_type_delete() returns trigger
      language plpgsql set search_path = ${schema} as $$
      begin
        delete from folder_member where id = old.folder_member_id
          and not exists (select 1 from folder_member_account where folder_member_id = old.folder_member_id)
          and not exists (select 1 from folder_member_access where folder_member_id = old.folder_member_id)
          and not exists (select 1 from folder_member_anonymous where folder_member_id = old.folder_member_id);
        return null;
      end $$;
      ${memberDeleteRotationMigration(schema, accountTable, accessTable, actorTable, true)}
      ${departure("account", accountTable, accountKeyTable, "generation")}
      ${departure("access", accessTable, accessKeyTable, "1")}
`;
}

/**
 * The third migration: an account's default folder (the one a product opens first, Calendar's "Personal"), at most
 * one per account, kept by the database so two tabs making it at once leave one. The row names its owner account
 * itself, so the "one per account" rule is a plain unique index, and a foreign key to the folder's owner row keeps
 * that copy right: it can only name the folder's owner, and goes when the owner row goes (the folder or the account
 * deleted, or the folder passed to another owner by replacing its owner row). A folder passed by updating its owner
 * row drops its default too, through a trigger before the update: the default was its old owner's, and the new owner
 * may already have one of their own.
 */
function folderDefaultMigration(schema: string): string {
  return `
      alter table folder_owner add constraint folder_owner_folder_account_key unique (folder_id, account_id);

      create table folder_default (
        ${ID},
        folder_id uuid not null unique references folder (id) on delete cascade,
        account_id uuid not null unique,
        constraint folder_default_owner_fkey foreign key (folder_id, account_id)
          references folder_owner (folder_id, account_id) on delete cascade
      );
      select audit_columns('folder_default');

      create function folder_default_owner_change_delete() returns trigger
      language plpgsql set search_path = ${schema} as $$
      begin
        delete from folder_default where folder_id = old.folder_id and account_id = old.account_id;
        return new;
      end $$;
      create trigger folder_default_owner_change_delete before update of folder_id, account_id on folder_owner
        for each row when (old.folder_id is distinct from new.folder_id or old.account_id is distinct from new.account_id)
        execute function folder_default_owner_change_delete();
`;
}

/**
 * encrypted-folder-web-library's migrations, forward only, for `migrate` (or `migrateFolder`, which runs them in the
 * right schema): the folders' tables in `schema` (each product its own: `calendar`, `credentials`), owners and
 * account members referencing `accountTable` (`account.account`), Access members `accessTable` (`account.access`),
 * and the audit columns `actorTable` (`account.application_account`), with the actor setting `<schema>.actor`. The
 * same options must be given every time, or the migrations read as changed.
 *
 * @example
 * await migrate(database, createFolderMigrations({ schema: "calendar" }), { table: FOLDER_MIGRATION_TABLE });
 */
export function createFolderMigrations({
  schema,
  accountTable = "account.account",
  accessTable = "account.access",
  actorTable = "account.application_account",
  accountKeyTable = "account.account_key",
  accessKeyTable = "account.access_key",
}: FolderMigrationOptions): Migration[] {
  checkIdentifier(schema, "schema");
  checkIdentifier(accountTable, "table", { qualified: true });
  checkIdentifier(accessTable, "table", { qualified: true });
  checkIdentifier(accountKeyTable, "table", { qualified: true });
  checkIdentifier(accessKeyTable, "table", { qualified: true });
  return [
    { name: "0001-folder", sql: folderMigration(schema, accountTable, accessTable, actorTable) },
    { name: "0002-orphan-delete", sql: orphanDeleteMigration(schema, accountTable, accessTable) },
    { name: "0003-folder-default", sql: folderDefaultMigration(schema) },
    { name: "0004-member-delete-rotation", sql: memberDeleteRotationMigration(schema, accountTable, accessTable) },
    {
      name: "0005-member-delete-actor",
      sql: memberDeleteRotationMigration(schema, accountTable, accessTable, actorTable),
    },
    {
      name: "0006-member-delete-anonymous",
      sql: memberAnonymousMigration(schema, accountTable, accessTable, accountKeyTable, accessKeyTable, actorTable),
    },
  ];
}
