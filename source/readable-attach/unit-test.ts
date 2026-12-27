import { expect, test } from "vitest";
import type { Kysely } from "kysely";
import { attachReadable } from "@sharadox/encrypted-folder-web-library/readable-attach";
import type { FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import type { FolderDatabase } from "@sharadox/encrypted-folder-web-library/folder-database/type";
import type { ItemEntry } from "@sharadox/encrypted-folder-web-library/folder-api-type/type";

const database = {} as Kysely<FolderDatabase>;
const base = { database, identity: null, readPublicKeys: async () => null } satisfies FolderContext;
const version = {
  wrappedKey: "key",
  contentCiphertext: "content",
  signature: "signature",
  signingPublicKey: "signing",
};
const entry = (id: string): ItemEntry => ({ id, folderId: "folder", generation: 1, version, deleted: false });

test("without a hook, or without entries, the entries stay as they are and nothing is read", async () => {
  const calls: string[][] = [];
  const hook = {
    check: () => true,
    write: async () => undefined,
    read: async (_: unknown, itemIds: string[]) => (calls.push(itemIds), new Map()),
  };
  expect(await attachReadable(base, [entry("one")])).toEqual([entry("one")]);
  expect(await attachReadable({ ...base, readable: hook }, [])).toEqual([]);
  expect(calls).toEqual([]);
});

test("one read for every entry's id; each gets what the map has for it, null included, else nothing", async () => {
  const calls: string[][] = [];
  const hook = {
    check: () => true,
    write: async () => undefined,
    read: async (given: unknown, itemIds: string[]) => {
      expect(given).toBe(database);
      calls.push(itemIds);
      return new Map<string, unknown>([
        ["one", { startsAt: "2027-01-04T10:00:00Z" }],
        ["two", null],
        ["other", 1],
      ]);
    },
  };
  const entries = await attachReadable({ ...base, readable: hook }, ["one", "two", "three"].map(entry));
  expect(calls).toEqual([["one", "two", "three"]]);
  expect(entries).toEqual([
    { ...entry("one"), readable: { startsAt: "2027-01-04T10:00:00Z" } },
    { ...entry("two"), readable: null },
    entry("three"),
  ]);
  expect("readable" in entries[2]!).toBe(false);
});
