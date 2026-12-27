import { expect, test } from "vitest";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";

test("answers the work's result, a refusal as its status, a taken key as a conflict, and passes anything else on", async () => {
  expect(await answerFolder(async () => ({ id: "x" }))).toEqual({ status: 200, body: { id: "x" } });
  expect(
    await answerFolder(async () => {
      throw new FolderRefusal("forbidden");
    }),
  ).toEqual({ status: 403, body: { error: "forbidden" } });
  expect(
    await answerFolder(async () => {
      throw Object.assign(new Error("duplicate key"), { code: "23505" });
    }),
  ).toEqual({ status: 409, body: { error: "conflict" } });
  await expect(
    answerFolder(async () => {
      throw new Error("down");
    }),
  ).rejects.toThrow("down");
});
