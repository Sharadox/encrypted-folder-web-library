import { afterAll, beforeAll, expect, test } from "vitest";
import { removeFolderMember } from "@sharadox/encrypted-folder-web-library/folder-member-remove";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

const NONE = { write: false, delete: false, share: false };

test("removing a member answers the next generation, takes the folder from them, and starts a rotation", async () => {
  const owner = await api.addAccount("owner");
  const friend = await api.addAccount("friend");
  const folderId = await api.createFolder(owner);
  const itemId = await api.createItem(owner, folderId);
  const memberId = await api.addMember(owner, folderId, friend, NONE);
  expect(await removeFolderMember(api.context(owner), { folderId, memberId })).toEqual({
    status: 200,
    body: { generation: 2 },
  });
  expect((await api.request(friend, "/api/folder/list")).body).toEqual({ folders: [] });
  expect((await api.request(friend, `/api/item/read?item=${itemId}`)).status).toBe(403);
  expect((await api.request(owner, "/api/folder/list")).body).toMatchObject({
    folders: [{ generation: 1, rotation: true }],
  });
  const wraps = await api.memory.database
    .selectFrom("folder_key_wrap")
    .select("id")
    .where("folder_member_id", "=", memberId)
    .execute();
  expect(wraps).toEqual([]);
  expect((await api.request(owner, "/api/folder/member/remove", { folderId, memberId })).status).toBe(404);
});

test("refuses the owner's removal, unknown members, and members without the share permission", async () => {
  const owner = await api.addAccount("refusing-owner");
  const friend = await api.addAccount("refusing-friend");
  const folderId = await api.createFolder(owner);
  await api.addMember(owner, folderId, friend, NONE);
  const ownerMember = await api.memberId(owner, folderId, owner);
  expect(await api.request(owner, "/api/folder/member/remove", { folderId, memberId: ownerMember })).toEqual({
    status: 409,
    body: { error: "conflict" },
  });
  expect((await api.request(owner, "/api/folder/member/remove", { folderId, memberId: "missing" })).status).toBe(404);
  expect((await api.request(friend, "/api/folder/member/remove", { folderId, memberId: ownerMember })).status).toBe(
    403,
  );
});
