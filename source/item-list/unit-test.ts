import { afterAll, beforeAll, expect, test } from "vitest";
import { listItems } from "@sharadox/encrypted-folder-web-library/item-list";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi, TestFolderApiUser } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";
import type { FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

/** A product hook whose readable parts are `known`, recording every `read` call's item ids. */
const readingContext = (user: TestFolderApiUser | undefined, known: Map<string, unknown>) => {
  const calls: string[][] = [];
  const context: FolderContext = {
    ...api.context(user),
    readable: {
      check: () => true,
      write: async () => undefined,
      read: async (database, itemIds) => {
        expect(database).toBe(api.memory.database);
        calls.push(itemIds);
        return new Map(itemIds.filter((id) => known.has(id)).map((id) => [id, known.get(id)]));
      },
    },
  };
  return { context, calls };
};

test("reads every page of a long folder in the order the items were made, deleted ones included", async () => {
  const owner = await api.addAccount("owner");
  const folderId = await api.createFolder(owner);
  const ids: string[] = [];
  for (let index = 0; index < 5; index += 1) ids.push(await api.createItem(owner, folderId, `item-${index}`));
  await api.request(owner, "/api/item/delete", { itemId: ids[4] });
  const first = await listItems(api.context(owner), { folder: folderId, limit: "2" });
  expect(first).toEqual({
    status: 200,
    body: {
      items: [
        { id: ids[0], folderId, generation: 1, version: api.version(owner, "item-0"), deleted: false },
        { id: ids[1], folderId, generation: 1, version: api.version(owner, "item-1"), deleted: false },
      ],
      nextCursor: ids[1],
    },
  });
  const second = await api.request(owner, `/api/item/list?folder=${folderId}&limit=2&cursor=${ids[1]}`);
  const third = await api.request(owner, `/api/item/list?folder=${folderId}&limit=2&cursor=${ids[3]}`);
  expect((second.body as { items: { id: string }[] }).items.map(({ id }) => id)).toEqual(ids.slice(2, 4));
  expect(third.body).toMatchObject({ items: [{ id: ids[4], deleted: true }], nextCursor: null });
  expect((await api.request(owner, `/api/item/list?folder=${folderId}`)).body).toMatchObject({ nextCursor: null });
  const all = await api.request(owner, `/api/item/list?folder=${folderId}&limit=1000`);
  expect((all.body as { items: unknown[] }).items).toHaveLength(5);
});

test("takes at most 100 at a time, the newest version of each, and refuses a bad page", async () => {
  const owner = await api.addAccount("pages");
  const folderId = await api.createFolder(owner);
  for (let index = 0; index < 101; index += 1) await api.createItem(owner, folderId, `many-${index}`);
  const page = await api.request(owner, `/api/item/list?folder=${folderId}&limit=500`);
  expect((page.body as { items: unknown[] }).items).toHaveLength(100);
  expect((page.body as { nextCursor: string | null }).nextCursor).not.toBeNull();
  const invalid = { status: 400, body: { error: "invalid" } };
  expect(await api.request(owner, `/api/item/list?folder=${folderId}&limit=0`)).toEqual(invalid);
  expect(await api.request(owner, `/api/item/list?folder=${folderId}&limit=two`)).toEqual(invalid);
  expect(await api.request(owner, `/api/item/list?folder=${folderId}&cursor=nope`)).toEqual(invalid);
});

test("lists only for members who accepted; a missing folder is not found", async () => {
  const owner = await api.addAccount("listing-owner");
  const invited = await api.addAccount("listing-invited");
  const stranger = await api.addAccount("listing-stranger");
  const folderId = await api.createFolder(owner);
  await api.addMember(owner, folderId, invited, { write: false, delete: false, share: false }, false);
  expect((await api.request(stranger, `/api/item/list?folder=${folderId}`)).status).toBe(403);
  expect((await api.request(invited, `/api/item/list?folder=${folderId}`)).status).toBe(403);
  expect(await api.request(owner, "/api/item/list?folder=missing")).toEqual({
    status: 404,
    body: { error: "not-found" },
  });
  expect(await listItems(api.context(), { folder: folderId })).toEqual({
    status: 401,
    body: { error: "unauthorized" },
  });
});

test("one read of the product's readable parts per page, after the permission checks, left out where it has none", async () => {
  const owner = await api.addAccount("readable-owner");
  const stranger = await api.addAccount("readable-stranger");
  const folderId = await api.createFolder(owner);
  const ids = [await api.createItem(owner, folderId, "one"), await api.createItem(owner, folderId, "two")];
  const times = { startsAt: "2027-01-04T10:00:00Z" };
  const { context, calls } = readingContext(owner, new Map([[ids[0]!, times]]));
  const answer = await listItems(context, { folder: folderId });
  expect(answer).toMatchObject({ status: 200, body: { items: [{ id: ids[0], readable: times }, { id: ids[1] }] } });
  expect("readable" in (answer.body as { items: object[] }).items[1]!).toBe(false);
  expect(calls).toEqual([ids]);
  const refused = readingContext(stranger, new Map());
  expect((await listItems(refused.context, { folder: folderId })).status).toBe(403);
  const empty = readingContext(owner, new Map());
  expect(await listItems(empty.context, { folder: await api.createFolder(owner) })).toEqual({
    status: 200,
    body: { items: [], nextCursor: null },
  });
  expect([...refused.calls, ...empty.calls]).toEqual([]);
});
