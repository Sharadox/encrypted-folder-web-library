import { z } from "zod";
import {
  CONTENT_MAXIMUM_LENGTH,
  KEY_MAXIMUM_LENGTH,
  METADATA_MAXIMUM_LENGTH,
} from "@sharadox/encrypted-folder-web-library/folder-migration";
import type { FolderApiBody, FolderApiChange } from "@sharadox/encrypted-folder-web-library/folder-api-type/type";
import { FolderRefusal } from "@sharadox/encrypted-folder-web-library/folder-refusal";
import { isUuidVersion7 } from "@sharadox/encrypted-folder-web-library/uuid-version-7-check";

const encoded = (maximum: number) =>
  z
    .string()
    .min(1)
    .max(maximum)
    .regex(/^[A-Za-z0-9_.-]+$/);
const KEY = encoded(KEY_MAXIMUM_LENGTH);
/** An id the client makes: a UUIDv7. */
const NEW_ID = z.string().refine(isUuidVersion7);
/** An id looked up: anything that isn't a UUIDv7 is simply not found. */
const ID = z.string().min(1).max(64);
const GENERATION = z.number().int().min(1).max(2_147_483_647);
const METADATA = z.object({ ciphertext: encoded(METADATA_MAXIMUM_LENGTH), signature: KEY, signingPublicKey: KEY });
const PERMISSION = z.object({ write: z.boolean(), delete: z.boolean(), share: z.boolean() });
const IDENTITY = { kind: z.enum(["account", "access"]), identifier: z.string().min(1).max(320) };
const VERSION = z.object({
  wrappedKey: KEY,
  contentCiphertext: encoded(CONTENT_MAXIMUM_LENGTH),
  signature: KEY,
  signingPublicKey: KEY,
});

/**
 * The largest readable part an item's create or write takes: its JSON, in UTF-8 bytes. 16 KiB holds an event's times,
 * time zone, repetition and reminders many times over, and keeps the readable part from becoming a way to store
 * plaintext by the back door.
 *
 * @example
 * new TextEncoder().encode(JSON.stringify(readable)).length <= READABLE_MAXIMUM_LENGTH;
 */
export const READABLE_MAXIMUM_LENGTH = 16_384;

const READABLE = z.unknown().refine((value) => {
  const text = JSON.stringify(value) as string | undefined;
  return text !== undefined && new TextEncoder().encode(text).length <= READABLE_MAXIMUM_LENGTH;
});

const SHAPE = {
  "folder-create": z.object({
    id: NEW_ID,
    metadata: METADATA,
    wraps: z.array(z.object({ ...IDENTITY, wrappedKey: KEY, signature: KEY })).max(1000),
    default: z.boolean().optional(),
  }),
  "folder-rename": z.object({ folderId: ID, metadata: METADATA }),
  "folder-delete": z.object({ folderId: ID }),
  "folder-member-add": z.object({
    folderId: ID,
    member: z.object(IDENTITY),
    permission: PERMISSION,
    wrappedKey: KEY,
    signature: KEY,
  }),
  "folder-member-accept": z.object({ folderId: ID }),
  "folder-member-set": z.object({ folderId: ID, memberId: ID, permission: PERMISSION }),
  "folder-member-remove": z.object({ folderId: ID, memberId: ID }),
  "folder-key-rotate": z.object({
    folderId: ID,
    generation: GENERATION,
    metadata: METADATA,
    wraps: z.array(z.object({ memberId: ID, wrappedKey: KEY, signature: KEY })).max(10_000),
    items: z.array(z.object({ itemId: ID, wrappedKey: KEY })).max(100_000),
  }),
  "item-create": z.object({
    id: NEW_ID,
    folderId: ID,
    generation: GENERATION,
    version: VERSION,
    readable: READABLE.optional(),
  }),
  "item-write": z.object({ itemId: ID, generation: GENERATION, version: VERSION, readable: READABLE.optional() }),
  "item-move": z.object({ itemId: ID, folderId: ID, generation: GENERATION, wrappedKey: KEY }),
  "item-delete": z.object({ itemId: ID }),
  "item-restore": z.object({ itemId: ID }),
} satisfies Record<FolderApiChange, z.ZodType>;

/**
 * Checks a change's JSON body against its shape (ciphertexts, wraps and signatures as wire texts within their sizes,
 * UUIDv7 ids for what the client makes, whole positive generations, an item's optional readable part as JSON of at
 * most `READABLE_MAXIMUM_LENGTH` bytes) and answers it typed; anything else is refused
 * as `invalid` (400) before anything is read.
 *
 * @example
 * const { folderId, metadata } = parseFolderBody("folder-rename", input);
 */
export function parseFolderBody<Change extends FolderApiChange>(change: Change, input: unknown): FolderApiBody[Change] {
  const result = SHAPE[change].safeParse(input);
  if (!result.success) throw new FolderRefusal("invalid");
  return result.data as FolderApiBody[Change];
}

/**
 * A read's query parameters as plain texts; a parameter given twice is refused as `invalid`.
 *
 * @example
 * parseFolderQuery(new URL(request.url).searchParams); // { folder: "…", limit: "50" }
 */
export function parseFolderQuery(parameters: URLSearchParams): Record<string, string> {
  const query: Record<string, string> = {};
  for (const [name, value] of parameters) {
    if (name in query) throw new FolderRefusal("invalid");
    query[name] = value;
  }
  return query;
}
