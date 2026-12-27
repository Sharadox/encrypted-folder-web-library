import { expect, test } from "vitest";
import {
  parseFolderBody,
  parseFolderQuery,
  READABLE_MAXIMUM_LENGTH,
} from "@sharadox/encrypted-folder-web-library/folder-body-shape";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";

const ID = "0190a1b2-0000-7000-8000-000000000001";
const metadata = { ciphertext: "metadata", signature: "signature", signingPublicKey: "signing" };

test("takes a body of the change's shape and refuses anything else as invalid", () => {
  expect(parseFolderBody("folder-rename", { folderId: ID, metadata })).toEqual({ folderId: ID, metadata });
  expect(() => parseFolderBody("folder-rename", { folderId: ID, metadata: {} })).toThrow(FolderRefusal);
  expect(() =>
    parseFolderBody("folder-rename", { folderId: ID, metadata: { ...metadata, ciphertext: "not base64url!" } }),
  ).toThrow("400 invalid");
  expect(() =>
    parseFolderBody("item-create", {
      id: "0190a1b2-0000-4000-8000-000000000001",
      folderId: ID,
      generation: 1,
      version: {},
    }),
  ).toThrow("400 invalid");
  expect(() => parseFolderBody("item-delete", null)).toThrow("400 invalid");
});

test("takes the library's real formats: ciphertexts and wraps with their dotted parts", () => {
  const version = {
    wrappedKey: "e2e1.item-key.AAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBB",
    contentCiphertext: "e2e1.0190a1b2-0000-7000-8000-000000000001.AAAAAAAAAAAAAAAA.CCCCCCCCCCCCCCCCCCCCCC",
    signature: "c2lnbmF0dXJl",
    signingPublicKey: "a2V5",
  };
  const body = { id: ID, folderId: ID, generation: 1, version };
  expect(parseFolderBody("item-create", body)).toEqual(body);
  const wrap = {
    folderId: ID,
    member: { kind: "account", identifier: "ana" },
    permission: { write: true, delete: true, share: true },
  };
  expect(
    parseFolderBody("folder-member-add", { ...wrap, wrappedKey: "p1.ZXBoZW1lcmFs.Y2lwaGVy", signature: "c2ln" }),
  ).toMatchObject(wrap);
});

test("reads a query's text parameters, refusing a repeated one", () => {
  expect(parseFolderQuery(new URLSearchParams("folder=a&limit=2"))).toEqual({ folder: "a", limit: "2" });
  expect(() => parseFolderQuery(new URLSearchParams("folder=a&folder=b"))).toThrow("400 invalid");
});

test("an item's create and write keep an optional readable JSON value, null included, up to its serialized size", () => {
  const version = {
    wrappedKey: "key",
    contentCiphertext: "content",
    signature: "signature",
    signingPublicKey: "signing",
  };
  const create = { id: ID, folderId: ID, generation: 1, version };
  expect(READABLE_MAXIMUM_LENGTH).toBe(16_384);
  expect(parseFolderBody("item-create", create)).toEqual(create);
  expect("readable" in parseFolderBody("item-create", create)).toBe(false);
  expect(parseFolderBody("item-create", { ...create, readable: { startsAt: "2027-01-04T10:00:00Z" } })).toEqual({
    ...create,
    readable: { startsAt: "2027-01-04T10:00:00Z" },
  });
  const write = { itemId: ID, generation: 1, version };
  expect(parseFolderBody("item-write", { ...write, readable: null })).toEqual({ ...write, readable: null });
  // Two quotes around the text: exactly the limit is taken, one byte more (here a two-byte letter) is refused.
  const largest = "a".repeat(READABLE_MAXIMUM_LENGTH - 2);
  expect(parseFolderBody("item-write", { ...write, readable: largest }).readable).toBe(largest);
  expect(() => parseFolderBody("item-write", { ...write, readable: `${largest.slice(1)}é` })).toThrow("400 invalid");
  expect(() => parseFolderBody("item-create", { ...create, readable: () => 1 })).toThrow("400 invalid");
});
