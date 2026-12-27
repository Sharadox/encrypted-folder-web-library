import { expect, test } from "vitest";
import { prepareReadable } from "@sharadox/encrypted-folder-web-library/readable-prepare";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";
import type { FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import type { FolderDatabase } from "@sharadox/encrypted-folder-web-library/folder-database/type";
import type { Kysely } from "kysely";

const database = {} as Kysely<FolderDatabase>;
const base = { database, identity: null, readPublicKeys: async () => null } satisfies FolderContext;

test("without a readable part nothing is checked or written, hook or not", async () => {
  const calls: unknown[] = [];
  const hook = {
    check: () => (calls.push("check"), true),
    write: async () => void calls.push("write"),
    read: async () => new Map(),
  };
  const step = prepareReadable({ ...base, readable: hook }, {});
  step.check();
  await step.write(database, "item");
  await prepareReadable(base, {}).write(database, "item");
  expect(calls).toEqual([]);
});

test("a readable part is refused without the product's hook, and when its check says no", () => {
  expect(() => prepareReadable(base, { readable: 1 })).toThrow(FolderRefusal);
  const step = prepareReadable(
    { ...base, readable: { check: () => false, write: async () => {}, read: async () => new Map() } },
    { readable: 1 },
  );
  expect(() => step.check()).toThrow("400 invalid");
});

test("a readable part the check takes is written with the transaction and the item's id, null included", async () => {
  const calls: unknown[] = [];
  const hook = {
    check: (readable: unknown) => (calls.push(["check", readable]), true),
    write: async (transaction: unknown, itemId: string, readable: unknown) =>
      void calls.push(["write", transaction === database, itemId, readable]),
    read: async () => new Map(),
  };
  const step = prepareReadable({ ...base, readable: hook }, { readable: null });
  step.check();
  await step.write(database, "item");
  expect(calls).toEqual([
    ["check", null],
    ["write", true, "item", null],
  ]);
});
