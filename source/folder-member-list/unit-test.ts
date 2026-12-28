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

test("a member whose account was deleted is listed as anonymous: its public keys only, no identifier", async () => {
  const { sql } = await import("kysely");
  const owner = await api.addAccount("anonymous-owner");
  const friend = await api.addAccount("anonymous-friend");
  const folderId = await api.createFolder(owner);
  await api.addMember(owner, folderId, friend, { write: true, delete: false, share: false });
  await sql`insert into account.account_key (account_id, generation, encryption_public_key, signing_public_key)
    values (${friend.id}, 3, ${friend.encryptionPublicKey}, ${friend.signingPublicKey})`.execute(api.memory.database);
  await api.memory.deleteAccount(friend.id);
  expect((await listFolderMembers(api.context(owner), { folder: folderId })).body).toEqual({
    members: [
      expect.objectContaining({ kind: "account", identifier: "anonymous-owner", owner: true }),
      {
        id: expect.any(String),
        kind: "anonymous",
        identifier: null,
        encryptionPublicKey: friend.encryptionPublicKey,
        signingPublicKey: friend.signingPublicKey,
        permission: { write: false, delete: false, share: false },
        owner: false,
        invitation: false,
        former: true,
      },
    ],
  });
});
