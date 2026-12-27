import { afterAll, beforeAll, expect, test } from "vitest";
import { createItem } from "@sharadox/encrypted-folder-web-library/item-create";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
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
