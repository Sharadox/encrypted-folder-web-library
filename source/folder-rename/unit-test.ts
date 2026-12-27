import { afterAll, beforeAll, expect, test } from "vitest";
import { renameFolder } from "@sharadox/encrypted-folder-web-library/folder-rename";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

test("a member who may share renames the folder; anyone else is refused", async () => {
  const owner = await api.addAccount("owner");
  const friend = await api.addAccount("friend");
  const folderId = await api.createFolder(owner);
  await api.addMember(owner, folderId, friend, { write: true, delete: true, share: false });
  expect(await renameFolder(api.context(owner), { folderId, metadata: api.metadata("renamed") })).toEqual({
    status: 200,
    body: {},
  });
  expect((await api.request(owner, "/api/folder/list")).body).toMatchObject({
    folders: [{ metadata: api.metadata("renamed") }],
  });
  expect(await api.request(friend, "/api/folder/rename", { folderId, metadata: api.metadata("x") })).toEqual({
    status: 403,
    body: { error: "forbidden" },
  });
  expect(
    (await api.request(owner, "/api/folder/rename", { folderId: api.newId(), metadata: api.metadata("x") })).status,
  ).toBe(404);
  expect(
    (await api.request(owner, "/api/folder/rename", { folderId: "missing", metadata: api.metadata("x") })).status,
  ).toBe(404);
  expect((await api.request(owner, "/api/folder/rename", { folderId, metadata: {} })).status).toBe(400);
});
