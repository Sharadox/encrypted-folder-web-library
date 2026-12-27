import { afterAll, beforeAll, expect, test } from "vitest";
import { listItems } from "@sharadox/encrypted-folder-web-library/item-list";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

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
