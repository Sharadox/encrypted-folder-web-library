import type { KyselyPlugin } from "kysely";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  callerId,
  changeInTransaction,
  lockItem,
  requireCaller,
} from "@sharadox/encrypted-folder-web-library/folder-store";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

test("the caller and its stored id: an account's own, an Access's identifier; none is unauthorized", async () => {
  const owner = await api.addAccount("owner");
  const agent = await api.addAccess(owner);
  expect(requireCaller(api.context(owner))).toEqual(owner.identity);
  expect(() => requireCaller(api.context())).toThrow("401 unauthorized");
  expect(callerId(owner.identity)).toBe(owner.id);
  expect(callerId(agent.identity)).toBe(agent.id);
});

test("a change acts as the context's Application Account, or as a system job without one", async () => {
  const owner = await api.addAccount("system");
  const folderId = await api.createFolder(owner);
  await changeInTransaction({ ...api.context(owner), actor: undefined }, (database) =>
    database.updateTable("folder").set({ metadata_ciphertext: "changed" }).where("id", "=", folderId).execute(),
  );
  const row = await api.memory.database
    .selectFrom("folder")
    .select(["created_by", "last_updated_by"])
    .where("id", "=", folderId)
    .executeTakeFirstOrThrow();
  expect(row).toEqual({ created_by: api.actorId, last_updated_by: null });
});

test("an item moved while its folder was being locked is a conflict", async () => {
  const owner = await api.addAccount("mover");
  const one = await api.createFolder(owner);
  const two = await api.createFolder(owner);
  const itemId = await api.createItem(owner, one);
  // The first read of the item answers the folder it is about to be in: as if it moved between the two reads.
  let first = true;
  const moveMeanwhile: KyselyPlugin = {
    transformQuery: ({ node }) => node,
    transformResult: async ({ result }) => {
      if (!first) return result;
      first = false;
      return { ...result, rows: [{ folder_id: two }] };
    },
  };
  await expect(lockItem(api.memory.database.withPlugin(moveMeanwhile), itemId)).rejects.toThrow("409 conflict");
});

test("a caller whose own public keys the site can't read may not sign wraps", async () => {
  const owner = await api.addAccount("keyless");
  api.forgetPublicKeys(owner);
  const answer = await api.request(owner, "/api/folder/create", {
    id: api.newId(),
    metadata: api.metadata("m"),
    wraps: [{ kind: "account", identifier: "keyless", wrappedKey: "w", signature: "s" }],
  });
  expect(answer).toEqual({ status: 403, body: { error: "forbidden" } });
});
