import { sql } from "kysely";
import { expect, test } from "vitest";
import { createTestFolderDatabase } from "@sharadox/encrypted-folder-web-library/test-folder-database";

test("migrates a schema with stand-ins for the account system, looking there first", async () => {
  const memory = await createTestFolderDatabase({ schema: "credentials" });
  try {
    const path = await sql<{ path: string }>`select current_setting('search_path') as path`.execute(memory.database);
    expect(path.rows[0]!.path).toBe("credentials, public");
    const accountId = await memory.createAccount();
    const accessId = await memory.createAccess();
    expect(await memory.createActor()).not.toBe(accountId);
    await memory.deleteAccount(accountId);
    await memory.deleteAccess(accessId);
    const { rows } = await sql<{ count: number }>`select count(*)::int as count from account.account`.execute(
      memory.database,
    );
    expect(rows[0]!.count).toBe(0);
  } finally {
    await memory.close();
  }
});
