import { afterAll, beforeAll, expect, test } from "vitest";
import { moveItem } from "@sharadox/encrypted-folder-web-library/item-move";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

test("moves an item to another folder, rewrapping only its key; deleting the old folder leaves it", async () => {
  const owner = await api.addAccount("owner");
  const one = await api.createFolder(owner);
  const two = await api.createFolder(owner);
  const itemId = await api.createItem(owner, one, "moving");
  expect(await moveItem(api.context(owner), { itemId, folderId: two, generation: 1, wrappedKey: "moved-key" })).toEqual(
    {
      status: 200,
      body: {},
    },
  );
  expect((await api.request(owner, `/api/item/read?item=${itemId}`)).body).toMatchObject({
    folderId: two,
    version: { wrappedKey: "moved-key", contentCiphertext: "content-moving" },
  });
  expect((await api.request(owner, `/api/item/list?folder=${one}`)).body).toEqual({ items: [], nextCursor: null });
  await api.request(owner, "/api/folder/delete", { folderId: one });
  expect((await api.request(owner, `/api/item/read?item=${itemId}`)).status).toBe(200);
});

test("needs the write permission in both folders and the target's current generation", async () => {
  const owner = await api.addAccount("refusing-owner");
  const friend = await api.addAccount("refusing-friend");
  const one = await api.createFolder(owner);
  const two = await api.createFolder(owner);
  const theirs = await api.createFolder(friend);
  await api.addMember(owner, one, friend, { write: false, delete: false, share: false });
  const itemId = await api.createItem(owner, one);
  const move = (folderId: string, generation = 1) => ({ itemId, folderId, generation, wrappedKey: "k" });
  expect((await api.request(friend, "/api/item/move", move(theirs))).status).toBe(403);
  expect((await api.request(owner, "/api/item/move", move(theirs))).status).toBe(403);
  expect((await api.request(owner, "/api/item/move", move(two, 2))).status).toBe(409);
  expect((await api.request(owner, "/api/item/move", move(api.newId()))).status).toBe(404);
  expect((await api.request(owner, "/api/item/move", { ...move(two), itemId: api.newId() })).status).toBe(404);
});
