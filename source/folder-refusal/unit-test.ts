import { expect, test } from "vitest";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";

test("carries the HTTP status that goes with its reason", () => {
  expect(new FolderRefusal("invalid")).toMatchObject({ status: 400, reason: "invalid", name: "FolderRefusal" });
  expect(new FolderRefusal("unauthorized").status).toBe(401);
  expect(new FolderRefusal("forbidden").status).toBe(403);
  expect(new FolderRefusal("not-found").status).toBe(404);
  expect(new FolderRefusal("method-not-allowed").status).toBe(405);
  expect(new FolderRefusal("conflict").status).toBe(409);
  expect(new FolderRefusal("rotation").status).toBe(409);
  expect(new FolderRefusal("default-exists").status).toBe(409);
  expect(new FolderRefusal("conflict").message).toBe("the folder API refused: 409 conflict");
});
