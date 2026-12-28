import type { FolderRefusalReason } from "@sharadox/encrypted-folder-web-library/folder-refusal/type";

const STATUS: Record<FolderRefusalReason, number> = {
  invalid: 400,
  unauthorized: 401,
  forbidden: 403,
  "not-found": 404,
  "method-not-allowed": 405,
  conflict: 409,
  "default-exists": 409,
  rotation: 409,
};

/**
 * Thrown by the folder API's handlers to refuse a request: its reason and the HTTP status that goes with it
 * (`invalid` 400, `unauthorized` 401, `forbidden` 403, `not-found` 404, `method-not-allowed` 405, `conflict` 409, `default-exists` 409 when the owner account
 * already has its default folder),
 * which `answerFolder` turns into the answer. The same reasons end-to-end-encryption-web-library's `FolderApiError`
 * carries in the client.
 *
 * @example
 * if (!member) throw new FolderRefusal("forbidden");
 */
export class FolderRefusal extends Error {
  readonly status: number;
  readonly reason: FolderRefusalReason;

  constructor(reason: FolderRefusalReason) {
    super(`the folder API refused: ${STATUS[reason]} ${reason}`);
    this.name = "FolderRefusal";
    this.status = STATUS[reason];
    this.reason = reason;
  }
}
