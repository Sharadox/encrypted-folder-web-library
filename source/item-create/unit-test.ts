import { sql } from "kysely";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createItem } from "@sharadox/encrypted-folder-web-library/item-create";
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

/** A context whose product stores the readable part in its own `event_time` table, recording each call. */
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
        const { rows } = await sql<{ id: string }>`select id from item where id = ${itemId}`.execute(transaction);
        calls.push(`write ${rows.length}`);
        await sql`insert into event_time (item_id, value) values (${itemId}, ${JSON.stringify(readable)})`.execute(
          transaction,
        );
        if (fail) throw new Error("disk full");
      },
      read: async () => new Map(),
    },
  };
  return { context, calls };
};
const stored = async (itemId: string) => ({
  item: (await sql`select id from item where id = ${itemId}`.execute(api.memory.database)).rows.length,
  readable: (
    await sql<{ value: unknown }>`select value from event_time where item_id = ${itemId}`.execute(api.memory.database)
  ).rows.map((row) => row.value),
});
const TIMES = { startsAt: "2027-01-04T10:00:00Z", endsAt: "2027-01-04T11:00:00Z" };
afterAll(() => api.close());

test("a member who may write makes an item under the current generation, its id from the client", async () => {
  const owner = await api.addAccount("owner");
  const folderId = await api.createFolder(owner);
  const body = api.itemBody(owner, folderId);
  expect(await createItem(api.context(owner), body)).toEqual({ status: 200, body: { id: body.id } });
  expect((await api.request(owner, `/api/item/read?item=${body.id}`)).body).toMatchObject({
    id: body.id,
    version: body.version,
  });
  expect(JSON.stringify(await api.memory.database.selectFrom("item_version").selectAll().execute())).toContain(
    body.version.contentCiphertext,
  );
});

test("refuses an id taken or not UUIDv7, a stale generation, a missing folder and members who may not write", async () => {
  const owner = await api.addAccount("refusing-owner");
  const reader = await api.addAccount("refusing-reader");
  const folderId = await api.createFolder(owner);
  await api.addMember(owner, folderId, reader, { write: false, delete: true, share: true });
  const itemId = await api.createItem(owner, folderId);
  const conflict = { status: 409, body: { error: "conflict" } };
  expect(await api.request(owner, "/api/item/create", { ...api.itemBody(owner, folderId), id: itemId })).toEqual(
    conflict,
  );
  expect(await api.request(owner, "/api/item/create", { ...api.itemBody(owner, folderId), id: folderId })).not.toEqual(
    conflict,
  );
  expect(await api.request(owner, "/api/item/create", api.itemBody(owner, folderId, 9))).toEqual(conflict);
  expect((await api.request(owner, "/api/item/create", { ...api.itemBody(owner, folderId), id: "new" })).status).toBe(
    400,
  );
  expect((await api.request(owner, "/api/item/create", api.itemBody(owner, api.newId()))).status).toBe(404);
  expect(await api.request(reader, "/api/item/create", api.itemBody(reader, folderId))).toEqual({
    status: 403,
    body: { error: "forbidden" },
  });
});

test("the product's readable hook checks, then writes the readable part in the item's own transaction", async () => {
  const owner = await api.addAccount("readable-owner");
  const folderId = await api.createFolder(owner);
  const { context, calls } = readableContext(owner);
  const body = { ...api.itemBody(owner, folderId), readable: TIMES };
  expect(await createItem(context, body)).toEqual({ status: 200, body: { id: body.id } });
  // The check saw the value before anything was written; the write saw the item already inserted beside it.
  expect(calls).toEqual([`check ${JSON.stringify(TIMES)}`, "write 1"]);
  expect(await stored(body.id)).toEqual({ item: 1, readable: [TIMES] });
  const plain = readableContext(owner);
  const without = api.itemBody(owner, folderId);
  expect((await createItem(plain.context, without)).status).toBe(200);
  expect(plain.calls).toEqual([]);
  expect(await stored(without.id)).toEqual({ item: 1, readable: [] });
});

test("a readable part the product refuses, or fails to write, leaves no item behind", async () => {
  const owner = await api.addAccount("readable-refused-owner");
  const folderId = await api.createFolder(owner);
  const refusing = readableContext(owner, { accept: false });
  const refused = { ...api.itemBody(owner, folderId), readable: { startsAt: "tomorrow" } };
  expect(await createItem(refusing.context, refused)).toEqual({ status: 400, body: { error: "invalid" } });
  expect(refusing.calls).toEqual([`check ${JSON.stringify({ startsAt: "tomorrow" })}`]);
  expect(await stored(refused.id)).toEqual({ item: 0, readable: [] });
  const failing = readableContext(owner, { fail: true });
  const failed = { ...api.itemBody(owner, folderId), readable: TIMES };
  await expect(createItem(failing.context, failed)).rejects.toThrow("disk full");
  expect(failing.calls).toHaveLength(2);
  expect(await stored(failed.id)).toEqual({ item: 0, readable: [] });
});

test("a readable part without the product's hook is refused; the hook never runs for a caller who may not write", async () => {
  const owner = await api.addAccount("readable-hookless-owner");
  const reader = await api.addAccount("readable-hookless-reader");
  const folderId = await api.createFolder(owner);
  await api.addMember(owner, folderId, reader, { write: false, delete: true, share: true });
  const hookless = { ...api.itemBody(owner, folderId), readable: TIMES };
  expect(await api.request(owner, "/api/item/create", hookless)).toEqual({ status: 400, body: { error: "invalid" } });
  expect(await stored(hookless.id)).toEqual({ item: 0, readable: [] });
  const stranger = readableContext(undefined);
  expect((await createItem(stranger.context, { ...api.itemBody(owner, folderId), readable: TIMES })).status).toBe(401);
  const forbidden = readableContext(reader);
  expect((await createItem(forbidden.context, { ...api.itemBody(reader, folderId), readable: TIMES })).status).toBe(
    403,
  );
  const missing = readableContext(owner);
  expect((await createItem(missing.context, { ...api.itemBody(owner, api.newId()), readable: TIMES })).status).toBe(
    404,
  );
  expect([...stranger.calls, ...forbidden.calls, ...missing.calls]).toEqual([]);
});
