import { sql } from "kysely";
import { afterAll, beforeAll, expect, test } from "vitest";
import { writeItem } from "@sharadox/encrypted-folder-web-library/item-write";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi, TestFolderApiUser } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";
import type { FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
  await sql`create table event_time (item_id uuid primary key references item (id) on delete cascade, value jsonb not null)`.execute(
    api.memory.database,
  );
});

/** A context whose product keeps the readable part in its own `event_time` table (replaced on write), recording each call. */
const readableContext = (
  user: TestFolderApiUser | undefined,
  { accept = true, fail = false }: { accept?: boolean; fail?: boolean } = {},
) => {
  const calls: string[] = [];
  const context: FolderContext = {
    ...api.context(user),
    readable: {
      check: (readable) => {
        calls.push(`check ${JSON.stringify(readable)}`);
        return accept;
      },
      write: async (transaction, itemId, readable) => {
        const { rows } = await sql<{
          number: number;
        }>`select max(number) as number from item_version where item_id = ${itemId}`.execute(transaction);
        calls.push(`write ${rows[0]!.number}`);
        await sql`insert into event_time (item_id, value) values (${itemId}, ${JSON.stringify(readable)})
          on conflict (item_id) do update set value = excluded.value`.execute(transaction);
        if (fail) throw new Error("disk full");
      },
      read: async () => new Map(),
    },
  };
  return { context, calls };
};
const stored = async (itemId: string) => ({
  versions: (await sql`select number from item_version where item_id = ${itemId}`.execute(api.memory.database)).rows
    .length,
  readable: (
    await sql<{ value: unknown }>`select value from event_time where item_id = ${itemId}`.execute(api.memory.database)
  ).rows.map((row) => row.value),
});
const TIMES = { startsAt: "2027-01-04T10:00:00Z" };
const MOVED = { startsAt: "2027-01-05T10:00:00Z" };
afterAll(() => api.close());

test("a new version becomes current and the old ones stay", async () => {
  const owner = await api.addAccount("owner");
  const folderId = await api.createFolder(owner);
  const itemId = await api.createItem(owner, folderId, "one");
  expect(await writeItem(api.context(owner), { itemId, generation: 1, version: api.version(owner, "two") })).toEqual({
    status: 200,
    body: {},
  });
  await api.request(owner, "/api/item/write", { itemId, generation: 1, version: api.version(owner, "three") });
  expect((await api.request(owner, `/api/item/read?item=${itemId}`)).body).toMatchObject({
    version: api.version(owner, "three"),
  });
  const versions = await api.memory.database
    .selectFrom("item_version")
    .select(["number", "content_ciphertext"])
    .where("item_id", "=", itemId)
    .orderBy("number")
    .execute();
  expect(versions).toEqual([
    { number: 1, content_ciphertext: "content-one" },
    { number: 2, content_ciphertext: "content-two" },
    { number: 3, content_ciphertext: "content-three" },
  ]);
});

test("refuses a missing item, a stale generation, a write during a rotation and members who may not write", async () => {
  const owner = await api.addAccount("refusing-owner");
  const reader = await api.addAccount("refusing-reader");
  const leaving = await api.addAccount("refusing-leaving");
  const folderId = await api.createFolder(owner);
  await api.addMember(owner, folderId, reader, { write: false, delete: true, share: false });
  const itemId = await api.createItem(owner, folderId);
  const version = api.version(owner, "x");
  expect((await api.request(owner, "/api/item/write", { itemId: api.newId(), generation: 1, version })).status).toBe(
    404,
  );
  expect((await api.request(owner, "/api/item/write", { itemId: "missing", generation: 1, version })).status).toBe(404);
  expect((await api.request(owner, "/api/item/write", { itemId, generation: 2, version })).status).toBe(409);
  expect((await api.request(reader, "/api/item/write", { itemId, generation: 1, version })).status).toBe(403);
  const memberId = await api.addMember(owner, folderId, leaving, { write: false, delete: false, share: false });
  await api.request(owner, "/api/folder/member/remove", { folderId, memberId });
  expect(await api.request(owner, "/api/item/write", { itemId, generation: 1, version })).toEqual({
    status: 409,
    body: { error: "rotation" },
  });
});

test("the product's readable hook checks, then writes the readable part in the new version's own transaction", async () => {
  const owner = await api.addAccount("readable-owner");
  const folderId = await api.createFolder(owner);
  const itemId = await api.createItem(owner, folderId);
  const { context, calls } = readableContext(owner);
  const version = api.version(owner, "two");
  expect(await writeItem(context, { itemId, generation: 1, version, readable: TIMES })).toEqual({
    status: 200,
    body: {},
  });
  expect(await writeItem(context, { itemId, generation: 1, version, readable: MOVED })).toEqual({
    status: 200,
    body: {},
  });
  // Each check came before its write; each write saw its new version already in place.
  expect(calls).toEqual([`check ${JSON.stringify(TIMES)}`, "write 2", `check ${JSON.stringify(MOVED)}`, "write 3"]);
  expect(await stored(itemId)).toEqual({ versions: 3, readable: [MOVED] });
  const plain = readableContext(owner);
  expect((await writeItem(plain.context, { itemId, generation: 1, version })).status).toBe(200);
  expect(plain.calls).toEqual([]);
  expect(await stored(itemId)).toEqual({ versions: 4, readable: [MOVED] });
});

test("a readable part the product refuses, or fails to write, leaves no new version behind", async () => {
  const owner = await api.addAccount("readable-refused-owner");
  const folderId = await api.createFolder(owner);
  const itemId = await api.createItem(owner, folderId);
  const version = api.version(owner, "two");
  const refusing = readableContext(owner, { accept: false });
  expect(await writeItem(refusing.context, { itemId, generation: 1, version, readable: "tomorrow" })).toEqual({
    status: 400,
    body: { error: "invalid" },
  });
  expect(refusing.calls).toEqual(['check "tomorrow"']);
  const failing = readableContext(owner, { fail: true });
  await expect(writeItem(failing.context, { itemId, generation: 1, version, readable: TIMES })).rejects.toThrow(
    "disk full",
  );
  expect(failing.calls).toHaveLength(2);
  expect(await stored(itemId)).toEqual({ versions: 1, readable: [] });
});

test("a readable part without the product's hook is refused; the hook never runs for a caller who may not write", async () => {
  const owner = await api.addAccount("readable-hookless-owner");
  const reader = await api.addAccount("readable-hookless-reader");
  const folderId = await api.createFolder(owner);
  await api.addMember(owner, folderId, reader, { write: false, delete: true, share: true });
  const itemId = await api.createItem(owner, folderId);
  const version = api.version(owner, "two");
  expect(await api.request(owner, "/api/item/write", { itemId, generation: 1, version, readable: TIMES })).toEqual({
    status: 400,
    body: { error: "invalid" },
  });
  const stranger = readableContext(undefined);
  expect((await writeItem(stranger.context, { itemId, generation: 1, version, readable: TIMES })).status).toBe(401);
  const forbidden = readableContext(reader);
  expect((await writeItem(forbidden.context, { itemId, generation: 1, version, readable: TIMES })).status).toBe(403);
  const missing = readableContext(owner);
  expect(
    (await writeItem(missing.context, { itemId: api.newId(), generation: 1, version, readable: TIMES })).status,
  ).toBe(404);
  expect([...stranger.calls, ...forbidden.calls, ...missing.calls]).toEqual([]);
  expect(await stored(itemId)).toEqual({ versions: 1, readable: [] });
});
