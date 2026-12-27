import { createHash, timingSafeEqual } from "node:crypto";
import { emptyTrash } from "@sharadox/encrypted-folder-web-library/trash-empty";
import type { MaintenanceAnswerOptions } from "@sharadox/encrypted-folder-web-library/maintenance-answer/type";

/** Whether a request carries the secret as its Bearer token: SHA-256 digests compared in constant time. */
function authorized(request: Request, secret: string | undefined): boolean {
  if (!secret) return false;
  const given = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given), digest(secret));
}

/**
 * A product's daily maintenance route (`GET /api/maintenance`, called by Vercel's cron with the environment's
 * `CRON_SECRET` as its Bearer). Anyone else, or no secret set, gets 401 `{ error: "unauthorized" }` and nothing runs.
 * Otherwise it empties the trash first (`emptyTrash`: items deleted `TRASH_DAYS` ago or more), then runs the product's
 * `extra` work with the same database, answering `{ trashEmptied }`, with `extra`'s result under `extra` when there is
 * a hook. If `extra` throws, 500 `{ error: "maintenance-failed", trashEmptied }`, the error kept to itself. Never
 * cached.
 *
 * @example
 * export async function GET(request: Request) {
 *   const { folderDatabase } = await productRuntime();
 *   return answerMaintenance(request, {
 *     database: folderDatabase,
 *     secret: process.env.CRON_SECRET,
 *     extra: async () => ({ requeued: await requeueDueReminders() }),
 *   });
 * }
 */
export async function answerMaintenance<Extra extends object>(
  request: Request,
  { database, secret, extra, empty = emptyTrash }: MaintenanceAnswerOptions<Extra>,
): Promise<Response> {
  const headers = { "cache-control": "no-store" };
  if (!authorized(request, secret)) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  const trashEmptied = await empty(database);
  if (!extra) return Response.json({ trashEmptied }, { headers });
  try {
    return Response.json({ trashEmptied, extra: await extra(database) }, { headers });
  } catch {
    return Response.json({ error: "maintenance-failed", trashEmptied }, { status: 500, headers });
  }
}
