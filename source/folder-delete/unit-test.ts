import { afterAll, beforeAll, expect, test } from "vitest";
import { deleteFolder } from "@sharadox/encrypted-folder-web-library/folder-delete";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

test("only the owner deletes a folder, and its items go with it", async () => {
  const owner = await api.addAccount("owner");
  const friend = await api.addAccount("friend");
  const folderId = await api.createFolder(owner);
  await api.addMember(owner, folderId, friend, { write: true, delete: true, share: true });
  const itemId = await api.createItem(owner, folderId);
  expect(await api.request(friend, "/api/folder/delete", { folderId })).toEqual({
    status: 403,
    body: { error: "forbidden" },
  });
  expect(await deleteFolder(api.context(owner), { folderId })).toEqual({ status: 200, body: {} });
  expect((await api.request(owner, `/api/item/read?item=${itemId}`)).status).toBe(404);
  expect((await api.request(owner, "/api/folder/list")).body).toEqual({ folders: [] });
  expect((await api.request(owner, "/api/folder/delete", { folderId })).status).toBe(404);
});
