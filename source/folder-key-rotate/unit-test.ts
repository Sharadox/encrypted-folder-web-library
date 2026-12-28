import { afterAll, beforeAll, expect, test } from "vitest";
import { rotateFolderKey } from "@sharadox/encrypted-folder-web-library/folder-key-rotate";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

const NONE = { write: false, delete: false, share: false };

/** A folder of the owner's with a remaining member, a removed one, two items, and a rotation pending. */
async function removed(name: string) {
  const owner = await api.addAccount(`${name}-owner`);
  const stays = await api.addAccount(`${name}-stays`);
  const goes = await api.addAccount(`${name}-goes`);
  const folderId = await api.createFolder(owner);
  const stayingMember = await api.addMember(owner, folderId, stays, NONE);
  const goingMember = await api.addMember(owner, folderId, goes, { write: true, delete: false, share: false });
  const one = await api.createItem(owner, folderId);
  const two = await api.createItem(goes, folderId);
  await api.request(owner, "/api/item/delete", { itemId: two });
  await api.request(owner, "/api/folder/member/remove", { folderId, memberId: goingMember });
  const ownerMember = await api.memberId(owner, folderId, owner);
  return { owner, stays, folderId, items: [one, two], members: [ownerMember, stayingMember] };
}

const rotation = (folderId: string, members: string[], items: string[], generation = 2) => ({
  folderId,
  generation,
  metadata: api.metadata(`rotated-${folderId}`),
  wraps: members.map((memberId) => ({
    memberId,
    wrappedKey: `wrap-2-${memberId}`,
    signature: `signature-2-${memberId}`,
  })),
  items: items.map((itemId) => ({ itemId, wrappedKey: `item-key-2-${itemId}` })),
});

test("the next generation covers every remaining member and every item; then writes are taken again", async () => {
  const { owner, stays, folderId, items, members } = await removed("covers");
  expect((await api.request(owner, "/api/item/create", api.itemBody(owner, folderId))).body).toEqual({
    error: "rotation",
  });
  expect(await rotateFolderKey(api.context(owner), rotation(folderId, members, items))).toEqual({
    status: 200,
    body: {},
  });
  expect((await api.request(stays, "/api/folder/list")).body).toMatchObject({
    folders: [
      {
        generation: 2,
        rotation: false,
        metadata: api.metadata(`rotated-${folderId}`),
        wrap: { wrappedKey: `wrap-2-${members[1]}`, signingPublicKey: owner.signingPublicKey },
      },
    ],
  });
  const read = await api.request(owner, `/api/item/read?item=${items[1]}`);
  expect(read.body).toMatchObject({
    generation: 2,
    deleted: true,
    version: { wrappedKey: `item-key-2-${items[1]}`, contentCiphertext: expect.any(String) },
  });
  expect((await api.request(owner, "/api/item/create", api.itemBody(owner, folderId, 1))).body).toEqual({
    error: "conflict",
  });
  expect((await api.request(owner, "/api/item/create", api.itemBody(owner, folderId, 2))).status).toBe(200);
  expect((await api.request(owner, "/api/folder/key/rotate", rotation(folderId, members, items, 3))).status).toBe(409);
});

test("refuses a rotation with nothing removed, the wrong generation, a member or an item left out or added", async () => {
  const { owner, stays, folderId, items, members } = await removed("refuses");
  const conflict = { status: 409, body: { error: "conflict" } };
  expect(await api.request(owner, "/api/folder/key/rotate", rotation(folderId, members, items, 3))).toEqual(conflict);
  expect(await api.request(owner, "/api/folder/key/rotate", rotation(folderId, members.slice(1), items))).toEqual(
    conflict,
  );
  expect(
    await api.request(owner, "/api/folder/key/rotate", rotation(folderId, [members[0]!, members[0]!], items)),
  ).toEqual(conflict);
  expect(await api.request(owner, "/api/folder/key/rotate", rotation(folderId, [...members, "other"], items))).toEqual(
    conflict,
  );
  expect(await api.request(owner, "/api/folder/key/rotate", rotation(folderId, members, items.slice(1)))).toEqual(
    conflict,
  );
  expect(
    await api.request(owner, "/api/folder/key/rotate", rotation(folderId, members, [items[0]!, items[0]!])),
  ).toEqual(conflict);
  expect(
    await api.request(owner, "/api/folder/key/rotate", rotation(folderId, members, [...items, api.newId()])),
  ).toEqual(conflict);
  expect(await api.request(stays, "/api/folder/key/rotate", rotation(folderId, members, items))).toEqual({
    status: 403,
    body: { error: "forbidden" },
  });
  const calm = await api.createFolder(owner);
  expect(
    await api.request(owner, "/api/folder/key/rotate", rotation(calm, [await api.memberId(owner, calm, owner)], [])),
  ).toEqual(conflict);
  expect((await api.request(owner, "/api/folder/key/rotate", { folderId, generation: 2 })).status).toBe(400);
});

test("a member's deleted account starts a rotation: writes wait, then the remaining members take the next generation", async () => {
  const owner = await api.addAccount("departed-owner");
  const goes = await api.addAccount("departed-goes");
  const folderId = await api.createFolder(owner);
  await api.addMember(owner, folderId, goes, NONE);
  const item = await api.createItem(owner, folderId);
  await api.memory.deleteAccount(goes.id);
  expect((await api.request(owner, "/api/folder/list")).body).toMatchObject({
    folders: [{ id: folderId, generation: 1, rotation: true }],
  });
  expect(await api.request(owner, "/api/item/create", api.itemBody(owner, folderId))).toEqual({
    status: 409,
    body: { error: "rotation" },
  });
  const ownerMember = await api.memberId(owner, folderId, owner);
  expect(await rotateFolderKey(api.context(owner), rotation(folderId, [ownerMember], [item]))).toEqual({
    status: 200,
    body: {},
  });
  expect((await api.request(owner, "/api/folder/list")).body).toMatchObject({
    folders: [{ id: folderId, generation: 2, rotation: false }],
  });
  expect((await api.request(owner, "/api/item/create", api.itemBody(owner, folderId, 2))).status).toBe(200);
});
