import { afterAll, beforeAll, expect, test } from "vitest";
import { listFolders } from "@sharadox/encrypted-folder-web-library/folder-list";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

test("lists the caller's folders with its own wrap, permissions, ownership and invitation; never a stranger's", async () => {
  const owner = await api.addAccount("owner");
  const friend = await api.addAccount("friend");
  const stranger = await api.addAccount("stranger");
  const folderId = await api.createFolder(owner);
  expect(await listFolders(api.context(owner))).toEqual({
    status: 200,
    body: {
      folders: [
        {
          id: folderId,
          generation: 1,
          metadata: api.metadata(folderId),
          permission: { write: true, delete: true, share: true },
          owner: true,
          rotation: false,
          invitation: false,
          default: false,
          wrap: {
            wrappedKey: `wrap-${owner.id}`,
            signature: `signature-${owner.id}`,
            signingPublicKey: owner.signingPublicKey,
          },
        },
      ],
    },
  });
  await api.request(owner, "/api/folder/member/add", {
    folderId,
    member: { kind: "account", identifier: "friend" },
    permission: { write: false, delete: false, share: false },
    wrappedKey: "wrap-friend",
    signature: "signature-friend",
  });
  expect((await api.request(friend, "/api/folder/list")).body).toEqual({
    folders: [
      expect.objectContaining({
        id: folderId,
        owner: false,
        invitation: true,
        permission: { write: false, delete: false, share: false },
        wrap: { wrappedKey: "wrap-friend", signature: "signature-friend", signingPublicKey: owner.signingPublicKey },
      }),
    ],
  });
  expect((await api.request(stranger, "/api/folder/list")).body).toEqual({ folders: [] });
  expect(await listFolders(api.context())).toEqual({ status: 401, body: { error: "unauthorized" } });
});

test("an agent's Access sees the folders shared with it, and its owner the folders it made", async () => {
  const owner = await api.addAccount("agent-owner");
  const agent = await api.addAccess(owner);
  const made = await api.createFolder(agent, [owner]);
  expect((await api.request(agent, "/api/folder/list")).body).toMatchObject({ folders: [{ id: made, owner: false }] });
  expect((await api.request(owner, "/api/folder/list")).body).toMatchObject({ folders: [{ id: made, owner: true }] });
});

test("marks the caller's own default folder: its owner and the owner's agents see it, other members don't", async () => {
  const owner = await api.addAccount("default-owner");
  const friend = await api.addAccount("default-friend");
  const agent = await api.addAccess(owner);
  const personal = api.newId();
  const wraps = [owner, friend, agent].map((user) => ({
    kind: user.identity.kind,
    identifier: user.identity.kind === "account" ? user.identity.identifier : user.id,
    wrappedKey: `wrap-${user.id}`,
    signature: `signature-${user.id}`,
  }));
  expect(
    (
      await api.request(owner, "/api/folder/create", {
        id: personal,
        metadata: api.metadata("p"),
        wraps,
        default: true,
      })
    ).status,
  ).toBe(200);
  const other = await api.createFolder(owner);
  const marks = async (user: typeof owner) =>
    ((await api.request(user, "/api/folder/list")).body as { folders: { id: string; default: boolean }[] }).folders.map(
      (folder) => [folder.id, folder.default],
    );
  expect(await marks(owner)).toEqual([
    [personal, true],
    [other, false],
  ]);
  expect(await marks(agent)).toEqual([[personal, true]]);
  expect(await marks(friend)).toEqual([[personal, false]]);
});
