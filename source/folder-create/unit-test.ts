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

const defaultFolders = (accountId: string) =>
  api.memory.database.selectFrom("folder_default").select("folder_id").where("account_id", "=", accountId).execute();

test("makes the owner's default folder once: a second is refused as default-exists and writes nothing", async () => {
  const owner = await api.addAccount("default-owner");
  const id = api.newId();
  const body = (folderId: string) => ({
    id: folderId,
    metadata: api.metadata("Personal"),
    wraps: [wrap("default-owner")],
    default: true,
  });
  expect(await api.request(owner, "/api/folder/create", body(id))).toEqual({ status: 200, body: { id } });
  expect(await defaultFolders(owner.id)).toEqual([{ folder_id: id }]);
  const second = api.newId();
  expect(await api.request(owner, "/api/folder/create", body(second))).toEqual({
    status: 409,
    body: { error: "default-exists" },
  });
  expect(await api.memory.database.selectFrom("folder").select("id").where("id", "=", second).execute()).toEqual([]);
  const plain = api.newId();
  expect(await api.request(owner, "/api/folder/create", { ...body(plain), default: false })).toEqual({
    status: 200,
    body: { id: plain },
  });
  expect(await defaultFolders(owner.id)).toEqual([{ folder_id: id }]);
  expect(await api.request(owner, "/api/folder/create", { ...body(api.newId()), default: "yes" })).toEqual({
    status: 400,
    body: { error: "invalid" },
  });
});

test("two default folders made at once leave exactly one, by the unique index, not a check before", async () => {
  const owner = await api.addAccount("default-race");
  const body = () => ({
    id: api.newId(),
    metadata: api.metadata("Personal"),
    wraps: [wrap("default-race")],
    default: true,
  });
  const answers = await Promise.all([
    api.request(owner, "/api/folder/create", body()),
    api.request(owner, "/api/folder/create", body()),
  ]);
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(answers.find(({ status }) => status === 409)!.body).toEqual({ error: "default-exists" });
  expect(await defaultFolders(owner.id)).toHaveLength(1);
  // The handler never reads before it writes: a default row put in its way by someone else is still found.
  const other = api.newId();
  await api.memory.database.transaction().execute(async (transaction) => {
    await transaction.deleteFrom("folder_default").where("account_id", "=", owner.id).execute();
    await transaction
      .insertInto("folder")
      .values({ id: other, metadata_ciphertext: "c", metadata_signature: "s", metadata_signing_public_key: "k" })
      .execute();
    await transaction.insertInto("folder_owner").values({ folder_id: other, account_id: owner.id }).execute();
    await transaction.insertInto("folder_default").values({ folder_id: other, account_id: owner.id }).execute();
  });
  expect((await api.request(owner, "/api/folder/create", body())).body).toEqual({ error: "default-exists" });
});

test("a deleted default folder makes room for a new one; an agent's default is its owner account's", async () => {
  const owner = await api.addAccount("default-again");
  const agent = await api.addAccess(owner);
  const first = api.newId();
  await api.request(owner, "/api/folder/create", {
    id: first,
    metadata: api.metadata("Personal"),
    wraps: [wrap("default-again")],
    default: true,
  });
  expect((await api.request(owner, "/api/folder/delete", { folderId: first })).status).toBe(200);
  const made = api.newId();
  expect(
    await api.request(agent, "/api/folder/create", {
      id: made,
      metadata: api.metadata("Personal"),
      wraps: [wrap(agent.id, "access"), wrap("default-again")],
      default: true,
    }),
  ).toEqual({ status: 200, body: { id: made } });
  expect(await defaultFolders(owner.id)).toEqual([{ folder_id: made }]);
});

test("deleting the account takes its default folder and everything in it", async () => {
  const owner = await api.addAccount("default-gone");
  const id = api.newId();
  await api.request(owner, "/api/folder/create", {
    id,
    metadata: api.metadata("Personal"),
    wraps: [wrap("default-gone")],
    default: true,
  });
  await api.memory.deleteAccount(owner.id);
  expect(await defaultFolders(owner.id)).toEqual([]);
  expect(await api.memory.database.selectFrom("folder").select("id").where("id", "=", id).execute()).toEqual([]);
});

test("inside the site's own transaction, a refused default leaves nothing behind once the site commits", async () => {
  const owner = await api.addAccount("default-joined");
  const body = () => ({
    id: api.newId(),
    metadata: api.metadata("Personal"),
    wraps: [wrap("default-joined")],
    default: true,
  });
  expect((await createFolder(api.context(owner), body())).status).toBe(200);
  const refused = body();
  await api.memory.database.transaction().execute(async (transaction) => {
    expect(await createFolder({ ...api.context(owner), database: transaction }, refused)).toEqual({
      status: 409,
      body: { error: "default-exists" },
    });
  });
  expect(await api.memory.database.selectFrom("folder").select("id").where("id", "=", refused.id).execute()).toEqual(
    [],
  );
});
