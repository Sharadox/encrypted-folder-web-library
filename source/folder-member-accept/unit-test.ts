import { afterAll, beforeAll, expect, test } from "vitest";
import { acceptFolderMember } from "@sharadox/encrypted-folder-web-library/folder-member-accept";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

test("an invited member accepts once, then reads the folder's items; a stranger can't accept", async () => {
  const owner = await api.addAccount("owner");
  const friend = await api.addAccount("friend");
  const stranger = await api.addAccount("stranger");
  const folderId = await api.createFolder(owner);
  const itemId = await api.createItem(owner, folderId);
  await api.addMember(owner, folderId, friend, { write: false, delete: false, share: false }, false);
  expect((await api.request(friend, `/api/item/read?item=${itemId}`)).status).toBe(403);
  expect(await acceptFolderMember(api.context(friend), { folderId })).toEqual({ status: 200, body: {} });
  expect((await api.request(friend, "/api/folder/member/accept", { folderId })).status).toBe(200);
  expect((await api.request(friend, `/api/item/read?item=${itemId}`)).status).toBe(200);
  expect((await api.request(friend, "/api/folder/list")).body).toMatchObject({ folders: [{ invitation: false }] });
  expect(await api.request(stranger, "/api/folder/member/accept", { folderId })).toEqual({
    status: 403,
    body: { error: "forbidden" },
  });
  expect((await api.request(friend, "/api/folder/member/accept", { folderId: api.newId() })).status).toBe(404);
});
