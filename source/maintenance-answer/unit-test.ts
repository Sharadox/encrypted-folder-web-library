// @vitest-environment node
import { expect, test, vi } from "vitest";
import type { Kysely } from "kysely";
import type { FolderDatabase } from "@sharadox/encrypted-folder-web-library/folder-database/type";
import { answerMaintenance } from "@sharadox/encrypted-folder-web-library/maintenance-answer";
import { createTestFolderApi } from "@sharadox/encrypted-folder-web-library/test-folder-api";

const SECRET = "s".repeat(40);
/** Stands in for the folder tables where nothing reads them. */
const DATABASE = { name: "the folder tables" } as unknown as Kysely<FolderDatabase>;

const request = (authorization?: string) =>
  new Request("https://example.com/api/maintenance", { headers: authorization ? { authorization } : {} });

test("with the secret as its Bearer: empties the trash and says how many, never cached, no extra key without a hook", async () => {
  const empty = vi.fn(async () => 2);
  const answer = await answerMaintenance(request(`Bearer ${SECRET}`), { database: DATABASE, secret: SECRET, empty });
  expect(answer.status).toBe(200);
  expect(answer.headers.get("cache-control")).toBe("no-store");
  expect(await answer.json()).toEqual({ trashEmptied: 2 });
  expect(empty).toHaveBeenCalledExactlyOnceWith(DATABASE);
});

test("by default, encrypted-folder's own emptyTrash on the real folder tables", async () => {
  const api = await createTestFolderApi();
  try {
    const answer = await answerMaintenance(request(`Bearer ${SECRET}`), {
      database: api.memory.database,
      secret: SECRET,
    });
    expect(await answer.json()).toEqual({ trashEmptied: 0 });
  } finally {
    await api.close();
  }
});

test("the trash is emptied first, then the product's extra work runs with exactly the database, its result under extra", async () => {
  const calls: string[] = [];
  const empty = vi.fn(async () => {
    calls.push("empty");
    return 1;
  });
  const extra = vi.fn(async (database: Kysely<FolderDatabase>) => {
    calls.push("extra");
    expect(database).toBe(DATABASE);
    return { requeued: 3 };
  });
  const answer = await answerMaintenance(request(`Bearer ${SECRET}`), {
    database: DATABASE,
    secret: SECRET,
    empty,
    extra,
  });
  expect(calls).toEqual(["empty", "extra"]);
  expect(extra).toHaveBeenCalledExactlyOnceWith(DATABASE);
  expect(answer.status).toBe(200);
  expect(answer.headers.get("cache-control")).toBe("no-store");
  expect(await answer.json()).toEqual({ trashEmptied: 1, extra: { requeued: 3 } });
});

test("when the extra work fails: 500 with how many left the trash, the error kept to itself, never cached", async () => {
  const answer = await answerMaintenance(request(`Bearer ${SECRET}`), {
    database: DATABASE,
    secret: SECRET,
    empty: async () => 4,
    extra: async () => {
      throw new Error("connection string postgres://secret@host");
    },
  });
  expect(answer.status).toBe(500);
  expect(answer.headers.get("cache-control")).toBe("no-store");
  const text = await answer.text();
  expect(JSON.parse(text)).toEqual({ error: "maintenance-failed", trashEmptied: 4 });
  expect(text).not.toContain("secret@host");
});

test("no secret set (none or empty): 401, and nothing runs", async () => {
  for (const secret of [undefined, ""]) {
    const empty = vi.fn(async () => 0);
    const extra = vi.fn(async () => ({}));
    const answer = await answerMaintenance(request(`Bearer ${SECRET}`), { database: DATABASE, secret, empty, extra });
    expect(answer.status).toBe(401);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(await answer.json()).toEqual({ error: "unauthorized" });
    expect(empty).not.toHaveBeenCalled();
    expect(extra).not.toHaveBeenCalled();
  }
});

test("a wrong token, of any length or scheme: 401, and nothing runs", async () => {
  for (const authorization of [
    `Bearer ${"t".repeat(40)}`,
    "Bearer short",
    `Bearer ${SECRET}x`,
    `Basic ${SECRET}`,
    "Bearer ",
  ]) {
    const empty = vi.fn(async () => 0);
    const extra = vi.fn(async () => ({}));
    const answer = await answerMaintenance(request(authorization), {
      database: DATABASE,
      secret: SECRET,
      empty,
      extra,
    });
    expect(answer.status, authorization).toBe(401);
    expect(empty).not.toHaveBeenCalled();
    expect(extra).not.toHaveBeenCalled();
  }
});

test("no Authorization header: 401, and nothing runs", async () => {
  const empty = vi.fn(async () => 0);
  const answer = await answerMaintenance(request(), { database: DATABASE, secret: SECRET, empty });
  expect(answer.status).toBe(401);
  expect(await answer.json()).toEqual({ error: "unauthorized" });
  expect(empty).not.toHaveBeenCalled();
});
