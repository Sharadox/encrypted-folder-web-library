import { sql } from "kysely";
import { expect, test } from "vitest";
import { createMemoryDatabase } from "@sharadox/database-web-library/memory-database";
import { migrateFolder } from "@sharadox/encrypted-folder-web-library/folder-migrate";

test("makes the tables in each product's schema once, side by side, and leaves the search path as it was", async () => {
  const { database, close } = await createMemoryDatabase();
  try {
    await sql`create schema account;
      create table account.account (id uuid primary key default uuidv7());
      create table account.access (id uuid primary key default uuidv7());
      create table account.application_account (id uuid primary key default uuidv7())`.execute(database);
    const before = await sql<{ path: string }>`select current_setting('search_path') as path`.execute(database);
    expect(await migrateFolder(database, { schema: "calendar" })).toEqual([
      "0001-folder",
      "0002-orphan-delete",
      "0003-folder-default",
      "0004-member-delete-rotation",
      "0005-member-delete-actor",
    ]);
    expect(await migrateFolder(database, { schema: "calendar" })).toEqual([]);
    expect(await migrateFolder(database, { schema: "credentials" })).toEqual([
      "0001-folder",
      "0002-orphan-delete",
      "0003-folder-default",
      "0004-member-delete-rotation",
      "0005-member-delete-actor",
    ]);
    const { rows } = await sql<{ schema: string }>`select table_schema as schema from information_schema.tables
      where table_name = 'item_version' order by table_schema`.execute(database);
    expect(rows).toEqual([{ schema: "calendar" }, { schema: "credentials" }]);
    const path = await sql<{ path: string }>`select current_setting('search_path') as path`.execute(database);
    expect(path.rows[0]!.path).toBe(before.rows[0]!.path);
  } finally {
    await close();
  }
});
