import { afterAll, beforeAll, expect, test } from "vitest";
import { addFolderMember } from "@sharadox/encrypted-folder-web-library/folder-member-add";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

const NONE = { write: false, delete: false, share: false };
const body = (folderId: string, identifier: string, kind: "account" | "access" = "account") => ({
  folderId,
  member: { kind, identifier },
  permission: NONE,
  wrappedKey: `wrap-${identifier}`,
  signature: `signature-${identifier}`,
});

test("a member who may share invites an account or an Access with the permissions given", async () => {
  const owner = await api.addAccount("owner");
  const friend = await api.addAccount("friend");
  const agent = await api.addAccess(owner);
  const folderId = await api.createFolder(owner);
  expect(await addFolderMember(api.context(owner), body(folderId, "friend"))).toEqual({ status: 200, body: {} });
  expect((await api.request(owner, "/api/folder/member/add", body(folderId, agent.id, "access"))).status).toBe(200);
  expect((await api.request(friend, "/api/folder/list")).body).toMatchObject({
    folders: [{ id: folderId, invitation: true, permission: NONE }],
  });
  expect((await api.request(owner, "/api/folder/member/add", body(folderId, "friend"))).status).toBe(409);
});

test("refuses members without the share permission, invitations, strangers and unknown people", async () => {
  const owner = await api.addAccount("refusing-owner");
  const friend = await api.addAccount("refusing-friend");
  const invited = await api.addAccount("refusing-invited");
  const stranger = await api.addAccount("refusing-stranger");
  const folderId = await api.createFolder(owner);
  await api.addMember(owner, folderId, friend, NONE);
  await api.addMember(owner, folderId, invited, { write: true, delete: true, share: true }, false);
  const forbidden = { status: 403, body: { error: "forbidden" } };
  expect(await api.request(friend, "/api/folder/member/add", body(folderId, "refusing-stranger"))).toEqual(forbidden);
  expect(await api.request(invited, "/api/folder/member/add", body(folderId, "refusing-stranger"))).toEqual(forbidden);
  expect(await api.request(stranger, "/api/folder/member/add", body(folderId, "refusing-stranger"))).toEqual(forbidden);
  expect(await api.request(owner, "/api/folder/member/add", body(folderId, "nobody"))).toEqual({
    status: 404,
    body: { error: "not-found" },
  });
  expect(
    (await api.request(owner, "/api/folder/member/add", { folderId, member: { kind: "account", identifier: "x" } }))
      .status,
  ).toBe(400);
});
