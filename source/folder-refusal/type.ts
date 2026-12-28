/** Why the folder API refused a request, as its answers name it (`{ "error": "<reason>" }`). */
export type FolderRefusalReason =
  | "invalid"
  | "unauthorized"
  | "forbidden"
  | "not-found"
  | "method-not-allowed"
  | "conflict"
  | "default-exists"
  | "rotation";
