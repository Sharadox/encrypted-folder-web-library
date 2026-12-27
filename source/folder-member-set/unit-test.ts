import { afterAll, beforeAll, expect, test } from "vitest";
import { setFolderMember } from "@sharadox/encrypted-folder-web-library/folder-member-set";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

const NONE = { write: false, delete: false, share: false };

test("a member who may share sets another's permissions; the owner's stay whole", async () => {
  const owner = await api.addAccount("owner");
  const friend = await api.addAccount("friend");
  const folderId = await api.createFolder(owner);
  const memberId = await api.addMember(owner, folderId, friend, NONE);
  expect((await api.request(friend, "/api/item/create", api.itemBody(friend, folderId))).status).toBe(403);
  expect(
    await setFolderMember(api.context(owner), {
      folderId,
      memberId,
      permission: { write: true, delete: false, share: true },
    }),
  ).toEqual({ status: 200, body: {} });
  expect((await api.request(friend, "/api/item/create", api.itemBody(friend, folderId))).status).toBe(200);
  expect((await api.request(friend, "/api/folder/list")).body).toMatchObject({
    folders: [{ permission: { write: true, delete: false, share: true } }],
  });
  await api.request(owner, "/api/folder/member/set", { folderId, memberId, permission: NONE });
  expect((await api.request(friend, "/api/folder/list")).body).toMatchObject({ folders: [{ permission: NONE }] });
  const forbidden = { status: 403, body: { error: "forbidden" } };
  expect(await api.request(friend, "/api/folder/member/set", { folderId, memberId, permission: NONE })).toEqual(
    forbidden,
  );
  const ownerMember = await api.memberId(owner, folderId, owner);
  expect(
    (await api.request(owner, "/api/folder/member/set", { folderId, memberId: ownerMember, permission: NONE })).status,
  ).toBe(409);
  expect(
    (await api.request(owner, "/api/folder/member/set", { folderId, memberId: "missing", permission: NONE })).status,
  ).toBe(404);
  expect((await api.request(owner, "/api/folder/member/set", { folderId, memberId, permission: {} })).status).toBe(400);
  await api.request(owner, "/api/folder/member/remove", { folderId, memberId });
  expect((await api.request(owner, "/api/folder/member/set", { folderId, memberId, permission: NONE })).status).toBe(
    404,
  );
});
