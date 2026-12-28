import type {
  FolderAnswer,
  FolderContext,
  FolderQuery,
} from "@sharadox/encrypted-folder-web-library/folder-context/type";
import { FOLDER_API_PATH } from "@sharadox/encrypted-folder-web-library/folder-api-path";
import { FOLDER_ROUTE_WAY } from "@sharadox/encrypted-folder-web-library/folder-route-way";
import type { FolderRouteWay } from "@sharadox/encrypted-folder-web-library/folder-route-way/type";
import { parseFolderQuery } from "@sharadox/encrypted-folder-web-library/folder-body-shape";
import { listFolders } from "@sharadox/encrypted-folder-web-library/folder-list";
import { createFolder } from "@sharadox/encrypted-folder-web-library/folder-create";
import { renameFolder } from "@sharadox/encrypted-folder-web-library/folder-rename";
import { deleteFolder } from "@sharadox/encrypted-folder-web-library/folder-delete";
import { listFolderMembers } from "@sharadox/encrypted-folder-web-library/folder-member-list";
import { addFolderMember } from "@sharadox/encrypted-folder-web-library/folder-member-add";
import { acceptFolderMember } from "@sharadox/encrypted-folder-web-library/folder-member-accept";
import { setFolderMember } from "@sharadox/encrypted-folder-web-library/folder-member-set";
import { removeFolderMember } from "@sharadox/encrypted-folder-web-library/folder-member-remove";
import { rotateFolderKey } from "@sharadox/encrypted-folder-web-library/folder-key-rotate";
import { listItems } from "@sharadox/encrypted-folder-web-library/item-list";
import { readItem } from "@sharadox/encrypted-folder-web-library/item-read";
import { createItem } from "@sharadox/encrypted-folder-web-library/item-create";
import { writeItem } from "@sharadox/encrypted-folder-web-library/item-write";
import { moveItem } from "@sharadox/encrypted-folder-web-library/item-move";
import { deleteItem } from "@sharadox/encrypted-folder-web-library/item-delete";
import { restoreItem } from "@sharadox/encrypted-folder-web-library/item-restore";

type Read = (context: FolderContext, query: FolderQuery) => Promise<FolderAnswer>;
type Change = (context: FolderContext, input: unknown) => Promise<FolderAnswer>;

const READ: Record<string, Read> = {
  [FOLDER_API_PATH["folder-list"]]: listFolders,
  [FOLDER_API_PATH["folder-member-list"]]: listFolderMembers,
  [FOLDER_API_PATH["item-list"]]: listItems,
  [FOLDER_API_PATH["item-read"]]: readItem,
};

const CHANGE: Record<string, Change> = {
  [FOLDER_API_PATH["folder-create"]]: createFolder,
  [FOLDER_API_PATH["folder-rename"]]: renameFolder,
  [FOLDER_API_PATH["folder-delete"]]: deleteFolder,
  [FOLDER_API_PATH["folder-member-add"]]: addFolderMember,
  [FOLDER_API_PATH["folder-member-accept"]]: acceptFolderMember,
  [FOLDER_API_PATH["folder-member-set"]]: setFolderMember,
  [FOLDER_API_PATH["folder-member-remove"]]: removeFolderMember,
  [FOLDER_API_PATH["folder-key-rotate"]]: rotateFolderKey,
  [FOLDER_API_PATH["item-create"]]: createItem,
  [FOLDER_API_PATH["item-write"]]: writeItem,
  [FOLDER_API_PATH["item-move"]]: moveItem,
  [FOLDER_API_PATH["item-delete"]]: deleteItem,
  [FOLDER_API_PATH["item-restore"]]: restoreItem,
};

/** Each path's Action and way, by path. */
const ROUTE_WAY = new Map<string, FolderRouteWay>(
  Object.entries(FOLDER_ROUTE_WAY).map(([route, need]) => [
    FOLDER_API_PATH[route as keyof typeof FOLDER_ROUTE_WAY],
    need,
  ]),
);

const respond = (status: number, body: unknown, allow?: string) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...(allow ? { allow } : {}) },
  });

/**
 * Answers any request of the folder API (`FOLDER_API_PATH`, but `public-key-read`, which is account-web-library's):
 * reads by `GET` with query parameters, changes by `POST` with a JSON body, every answer JSON and never cached. A
 * request without a caller is refused first (401), then an unknown path (404), a wrong method (405, with `Allow`)
 * and a body that isn't JSON (400); then the site's `authorize` (when given) for the route's Action and way
 * (`FOLDER_ROUTE_WAY`), a refusal answering 403 with its reason. The site resolves the caller, keeps the request's size and rate within its
 * limits, and makes each route file one line.
 *
 * @example
 * // src/app/api/item/create/route.ts (and the same line in every route of the folder API)
 * export const POST = (request: Request) => answerFolderApi(request, await folderContext(request));
 */
export async function answerFolderApi(request: Request, context: FolderContext): Promise<Response> {
  const path = new URL(request.url).pathname;
  const read = READ[path];
  const change = CHANGE[path];
  if (!context.identity) return respond(401, { error: "unauthorized" });
  if (!read && !change) return respond(404, { error: "not-found" });
  if (read && request.method !== "GET") return respond(405, { error: "method-not-allowed" }, "GET");
  if (change && request.method !== "POST") return respond(405, { error: "method-not-allowed" }, "POST");
  if (context.authorize) {
    const authorization = await context.authorize(ROUTE_WAY.get(path)!);
    if (!authorization.allowed) return respond(403, { error: "forbidden", reason: authorization.reason });
  }
  const invalid = () => respond(400, { error: "invalid" });
  let answer: FolderAnswer;
  if (read) {
    let query: FolderQuery;
    try {
      query = parseFolderQuery(new URL(request.url).searchParams);
    } catch {
      return invalid();
    }
    answer = await read(context, query);
  } else {
    let body: unknown;
    try {
      body = JSON.parse(await request.text());
    } catch {
      return invalid();
    }
    answer = await change!(context, body);
  }
  return respond(answer.status, answer.body);
}
