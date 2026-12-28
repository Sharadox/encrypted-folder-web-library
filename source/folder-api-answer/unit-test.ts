import { afterAll, beforeAll, expect, test } from "vitest";
import { answerFolderApi } from "@sharadox/encrypted-folder-web-library/folder-api-answer";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";
import type { TestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

let api: TestFolderApi;
beforeAll(async () => {
  api = await createTestFolderApi();
});
afterAll(() => api.close());

const ADDRESS = "https://calendar.example";

test("answers JSON, never cached, refusing a missing caller first, then an unknown path, a wrong method and a body that isn't JSON", async () => {
  const owner = await api.addAccount("owner");
  const response = await answerFolderApi(new Request(new URL("/api/folder/list", ADDRESS)), api.context(owner));
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("application/json");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ folders: [] });
  const answer = async (request: Request, user = owner) => {
    const result = await answerFolderApi(request, api.context(user));
    return { status: result.status, body: await result.json(), allow: result.headers.get("allow") };
  };
  expect((await answerFolderApi(new Request(new URL("/api/folder/unknown", ADDRESS)), api.context())).status).toBe(401);
  expect(await answer(new Request(new URL("/api/folder/unknown", ADDRESS)))).toMatchObject({
    status: 404,
    body: { error: "not-found" },
  });
  expect((await answer(new Request(new URL("/api/account/public-key/read", ADDRESS)))).status).toBe(404);
  expect(await answer(new Request(new URL("/api/folder/rename", ADDRESS)))).toEqual({
    status: 405,
    body: { error: "method-not-allowed" },
    allow: "POST",
  });
  expect(await answer(new Request(new URL("/api/folder/list", ADDRESS), { method: "POST", body: "{}" }))).toMatchObject(
    {
      status: 405,
      allow: "GET",
    },
  );
  expect(
    await answer(new Request(new URL("/api/folder/rename", ADDRESS), { method: "POST", body: "{nope" })),
  ).toMatchObject({ status: 400, body: { error: "invalid" } });
  expect((await answer(new Request(new URL("/api/item/list?folder=a&folder=b", ADDRESS)))).status).toBe(400);
});

test("the whole flow of two people and an agent, over HTTP: create, share, accept, write, remove, rotate, move", async () => {
  const owner = await api.addAccount("flow-owner");
  const friend = await api.addAccount("flow-friend");
  const agent = await api.addAccess(owner);
  const folderId = await api.createFolder(owner);
  const before = await api.createItem(owner, folderId, "before");
  const friendMember = await api.addMember(owner, folderId, friend, { write: true, delete: false, share: false });
  const theirs = await api.createItem(friend, folderId, "by-the-friend");
  const agentMember = await api.addMember(owner, folderId, agent, { write: true, delete: true, share: false });
  const booked = await api.createItem(agent, folderId, "booked-by-the-agent");
  expect((await api.request(owner, `/api/item/read?item=${booked}`)).body).toMatchObject({
    version: { signingPublicKey: agent.signingPublicKey },
  });
  expect((await api.request(owner, "/api/folder/member/remove", { folderId, memberId: friendMember })).body).toEqual({
    generation: 2,
  });
  expect((await api.request(friend, "/api/folder/list")).body).toEqual({ folders: [] });
  const ownerMember = await api.memberId(owner, folderId, owner);
  expect(
    (
      await api.request(owner, "/api/folder/key/rotate", {
        folderId,
        generation: 2,
        metadata: api.metadata("family"),
        wraps: [ownerMember, agentMember].map((memberId) => ({
          memberId,
          wrappedKey: `w-${memberId}`,
          signature: "s",
        })),
        items: [before, theirs, booked].map((itemId) => ({ itemId, wrappedKey: `k-${itemId}` })),
      })
    ).status,
  ).toBe(200);
  expect((await api.request(owner, `/api/item/read?item=${theirs}`)).body).toMatchObject({
    generation: 2,
    version: { wrappedKey: `k-${theirs}`, contentCiphertext: "content-by-the-friend" },
  });
  expect((await api.request(agent, "/api/folder/list")).body).toMatchObject({
    folders: [{ generation: 2, wrap: { wrappedKey: `w-${agentMember}` } }],
  });
  const other = await api.createFolder(owner);
  expect(
    (await api.request(owner, "/api/item/move", { itemId: before, folderId: other, generation: 1, wrappedKey: "k" }))
      .status,
  ).toBe(200);
  expect(JSON.stringify(await api.memory.database.selectFrom("item_version").selectAll().execute())).not.toContain(
    "Dentist",
  );
});

test("asks the site's authorize for the route's Action and way before anything else is read, answering 403 with its reason", async () => {
  const owner = await api.addAccount("authorize-owner");
  const asked: string[] = [];
  const refusing = new Set(["item:create", "folder:create"]);
  const context = {
    ...api.context(owner),
    authorize: async ({ action, way }: { action: string; way: string }) => {
      asked.push(`${action}:${way}`);
      if (action === "folder" && way === "create") return { allowed: false as const, reason: "authentication" };
      return refusing.has(`${action}:${way}`)
        ? { allowed: false as const, reason: "prohibition" }
        : { allowed: true as const };
    },
  };
  const list = await answerFolderApi(new Request(new URL("/api/folder/list", ADDRESS)), context);
  expect(list.status).toBe(200);
  // Refused before the body is even parsed: a body that isn't JSON still gets the refusal.
  const created = await answerFolderApi(
    new Request(new URL("/api/item/create", ADDRESS), { method: "POST", body: "{nope" }),
    context,
  );
  expect({ status: created.status, body: await created.json() }).toEqual({
    status: 403,
    body: { error: "forbidden", reason: "prohibition" },
  });
  const folder = await answerFolderApi(
    new Request(new URL("/api/folder/create", ADDRESS), { method: "POST", body: "{}" }),
    context,
  );
  expect(await folder.json()).toEqual({ error: "forbidden", reason: "authentication" });
  expect(asked).toEqual(["folder:read", "item:create", "folder:create"]);
  // A missing caller, an unknown path or a wrong method never reach authorize.
  await answerFolderApi(new Request(new URL("/api/item/create", ADDRESS)), context);
  await answerFolderApi(new Request(new URL("/api/item/unknown", ADDRESS)), context);
  expect(asked).toHaveLength(3);
});
