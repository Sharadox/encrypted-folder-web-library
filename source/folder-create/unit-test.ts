import { afterAll, beforeAll, expect, test } from "vitest";
import { createFolder } from "@sharadox/encrypted-folder-web-library/folder-create";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

const wrap = (identifier: string, kind: "account" | "access" = "account") => ({
  kind,
  identifier,
  wrappedKey: `wrap-${identifier}`,
  signature: `signature-${identifier}`,
});

test("makes a folder at generation 1 with every wrapped member, the caller's account as its owner", async () => {
  const owner = await api.addAccount("owner");
  const friend = await api.addAccount("friend");
  const id = api.newId();
  expect(
    await createFolder(api.context(owner), { id, metadata: api.metadata("m"), wraps: [wrap("owner"), wrap("friend")] }),
  ).toEqual({ status: 200, body: { id } });
  const members = await api.request(owner, `/api/folder/member/list?folder=${id}`);
  expect(members.body).toMatchObject({
    members: [
      { kind: "account", identifier: "owner", owner: true, invitation: false, former: false },
      {
        kind: "account",
        identifier: "friend",
        owner: false,
        invitation: false,
        permission: { write: true, delete: true, share: true },
      },
    ],
  });
  expect((await api.request(friend, "/api/folder/list")).body).toMatchObject({ folders: [{ id, generation: 1 }] });
  const actor = await api.memory.database
    .selectFrom("folder")
    .select("created_by")
    .where("id", "=", id)
    .executeTakeFirstOrThrow();
  expect(actor.created_by).toBe(api.actorId);
});

test("refuses a folder made twice, without the caller's wrap, with a member twice, to someone unknown, or a bad id", async () => {
  const owner = await api.addAccount("twice");
  const id = await api.createFolder(owner);
  const conflict = { status: 409, body: { error: "conflict" } };
  expect(
    await api.request(owner, "/api/folder/create", { id, metadata: api.metadata("m"), wraps: [wrap("twice")] }),
  ).toEqual(conflict);
  expect(
    await api.request(owner, "/api/folder/create", { id: api.newId(), metadata: api.metadata("m"), wraps: [] }),
  ).toEqual(conflict);
  expect(
    await api.request(owner, "/api/folder/create", {
      id: api.newId(),
      metadata: api.metadata("m"),
      wraps: [wrap("owner")],
    }),
  ).toEqual(conflict);
  expect(
    await api.request(owner, "/api/folder/create", {
      id: api.newId(),
      metadata: api.metadata("m"),
      wraps: [wrap("twice"), wrap("twice")],
    }),
  ).toEqual(conflict);
  expect(
    await api.request(owner, "/api/folder/create", {
      id: api.newId(),
      metadata: api.metadata("m"),
      wraps: [wrap("twice"), wrap("nobody")],
    }),
  ).toEqual({ status: 404, body: { error: "not-found" } });
  expect(
    await api.request(owner, "/api/folder/create", {
      id: "other",
      metadata: api.metadata("m"),
      wraps: [wrap("twice")],
    }),
  ).toEqual({ status: 400, body: { error: "invalid" } });
  expect(await createFolder(api.context(), {})).toEqual({ status: 401, body: { error: "unauthorized" } });
});

test("an agent's folder is its owner account's, wrapped to both", async () => {
  const owner = await api.addAccount("agent-owner");
  const agent = await api.addAccess(owner);
  const id = api.newId();
  expect(
    (
      await api.request(agent, "/api/folder/create", {
        id,
        metadata: api.metadata("agent"),
        wraps: [wrap(agent.id, "access"), wrap("agent-owner")],
      })
    ).status,
  ).toBe(200);
  expect((await api.request(owner, "/api/folder/list")).body).toMatchObject({ folders: [{ id, owner: true }] });
});
