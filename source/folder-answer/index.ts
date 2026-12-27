import { databaseErrorCode } from "@sharadox/database-web-library/database-error-code";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";
import type { FolderAnswer } from "@sharadox/encrypted-folder-web-library/folder-context/type";

/**
 * Runs a handler's work and answers it: its result with status 200, a `FolderRefusal` as its status and reason, and
 * a unique key taken meanwhile (two requests making the same id at once) as a conflict. Anything else is a fault and
 * is thrown on.
 *
 * @example
 * return answerFolder(async () => ({ id }));
 */
export async function answerFolder<Body>(work: () => Promise<Body>): Promise<FolderAnswer<Body>> {
  try {
    return { status: 200, body: await work() };
  } catch (error) {
    if (error instanceof FolderRefusal)
      return { status: error.status, body: { error: error.reason } } as FolderAnswer<Body>;
    if (databaseErrorCode(error) === "23505") return { status: 409, body: { error: "conflict" } };
    throw error;
  }
}
