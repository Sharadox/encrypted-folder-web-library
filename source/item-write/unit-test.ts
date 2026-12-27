import { afterAll, beforeAll, expect, test } from "vitest";
import { writeItem } from "@sharadox/encrypted-folder-web-library/item-write";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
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
  expect((await api.request(owner, "/api/item/write", { itemId, generation: 1, version })).status).toBe(409);
});
