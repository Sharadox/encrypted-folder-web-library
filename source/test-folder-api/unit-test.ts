import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

test("makes accounts and Accesses with opaque public keys, and finds them by identifier or id", async () => {
  const owner = await api.addAccount("owner");
  const agent = await api.addAccess(owner);
  expect(owner.identity).toEqual({ kind: "account", identifier: "owner", ownerAccountId: owner.id });
  expect(agent.identity).toEqual({ kind: "access", identifier: agent.id, ownerAccountId: owner.id });
  const context = api.context(owner);
  expect(context.identity).toEqual(owner.identity);
  expect(await context.readPublicKeys({ kind: "account", identifier: "owner" }, owner.identity)).toEqual({
    id: owner.id,
    identifier: "owner",
    encryptionPublicKey: owner.encryptionPublicKey,
    signingPublicKey: owner.signingPublicKey,
  });
  expect(await context.readPublicKeys({ kind: "access", id: agent.id }, owner.identity)).toMatchObject({
    id: agent.id,
  });
  expect(await context.readPublicKeys({ kind: "access", identifier: "owner" }, owner.identity)).toBeNull();
  expect(api.context().identity).toBeNull();
});

test("makes UUIDv7 ids in order, opaque ciphertexts, and folders through the API", async () => {
  const [one, two] = [api.newId(), api.newId()];
  expect(one < two).toBe(true);
  expect(api.metadata("x")).toEqual({
    ciphertext: "metadata-x",
    signature: "signature-metadata-x",
    signingPublicKey: "signing-x",
  });
  const owner = await api.addAccount("folder-maker");
  const friend = await api.addAccount("folder-friend");
  expect(api.version(owner, "a")).toEqual({
    wrappedKey: "item-key-a",
    contentCiphertext: "content-a",
    signature: "signature-a",
    signingPublicKey: owner.signingPublicKey,
  });
  const folderId = await api.createFolder(owner, [friend]);
  const listed = await api.request(friend, "/api/folder/list");
  expect(listed.body).toMatchObject({ folders: [{ id: folderId, owner: false }] });
  expect((await api.request(undefined, "/api/folder/list")).status).toBe(401);
  expect((await api.request(owner, "/api/folder/rename", "{nope")).status).toBe(400);
  expect((await api.request(owner, "/api/folder/delete", { folderId }, "PUT")).status).toBe(405);
  await expect(api.createFolder(owner, [], folderId)).rejects.toThrow("409");
});

test("its helpers throw when the API refuses", async () => {
  const owner = await api.addAccount("helper-owner");
  const friend = await api.addAccount("helper-friend");
  const folderId = await api.createFolder(owner);
  await expect(api.addMember(friend, folderId, owner, { write: false, delete: false, share: false })).rejects.toThrow(
    "403",
  );
  await api.addMember(owner, folderId, friend, { write: false, delete: false, share: false });
  await expect(api.createItem(friend, folderId)).rejects.toThrow("403");
});
