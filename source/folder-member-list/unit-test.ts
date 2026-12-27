import { afterAll, beforeAll, expect, test } from "vitest";
import { listFolderMembers } from "@sharadox/encrypted-folder-web-library/folder-member-list";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

test("lists every member with its public keys, including invitations and former members, to members only", async () => {
  const owner = await api.addAccount("owner");
  const friend = await api.addAccount("friend");
  const stranger = await api.addAccount("stranger");
  const agent = await api.addAccess(owner);
  const folderId = await api.createFolder(owner);
  await api.addMember(owner, folderId, friend, { write: false, delete: false, share: false }, false);
  await api.addMember(owner, folderId, agent, { write: true, delete: false, share: false });
  const before = await listFolderMembers(api.context(friend), { folder: folderId });
  expect(before).toEqual({
    status: 200,
    body: {
      members: [
        {
          id: expect.any(String),
          kind: "account",
          identifier: "owner",
          encryptionPublicKey: owner.encryptionPublicKey,
          signingPublicKey: owner.signingPublicKey,
          permission: { write: true, delete: true, share: true },
          owner: true,
          invitation: false,
          former: false,
        },
        expect.objectContaining({ kind: "account", identifier: "friend", invitation: true, owner: false }),
        expect.objectContaining({
          kind: "access",
          identifier: agent.id,
          permission: { write: true, delete: false, share: false },
          signingPublicKey: agent.signingPublicKey,
        }),
      ],
    },
  });
  const agentMember = (before.body as { members: { id: string }[] }).members[2]!.id;
  await api.request(owner, "/api/folder/member/remove", { folderId, memberId: agentMember });
  expect((await api.request(owner, `/api/folder/member/list?folder=${folderId}`)).body).toMatchObject({
    members: [{ former: false }, { former: false }, { former: true, identifier: agent.id }],
  });
  expect(await api.request(stranger, `/api/folder/member/list?folder=${folderId}`)).toEqual({
    status: 403,
    body: { error: "forbidden" },
  });
  expect((await api.request(agent, `/api/folder/member/list?folder=${folderId}`)).status).toBe(403);
  expect((await api.request(owner, "/api/folder/member/list?folder=missing")).status).toBe(404);
  expect((await api.request(owner, "/api/folder/member/list")).status).toBe(404);
  expect(await listFolderMembers(api.context(), { folder: folderId })).toEqual({
    status: 401,
    body: { error: "unauthorized" },
  });
});

test("a member whose public keys can't be read makes the list not found", async () => {
  const owner = await api.addAccount("keyless-owner");
  const folderId = await api.createFolder(owner);
  api.forgetPublicKeys(owner);
  expect((await api.request(owner, `/api/folder/member/list?folder=${folderId}`)).status).toBe(404);
});
