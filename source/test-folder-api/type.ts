import type { FolderCaller, FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import type {
  FolderMetadataSealed,
  FolderPermission,
  ItemVersion,
} from "@sharadox/encrypted-folder-web-library/folder-api-type/type";
import type { TestFolderDatabase } from "@sharadox/encrypted-folder-web-library/test-folder-database/type";

/** A person or an agent of the test API: its identity, its stored id and its opaque public keys. */
export interface TestFolderApiUser {
  identity: FolderCaller;
  /** The account's or Access's id in the stand-in tables. */
  id: string;
  encryptionPublicKey: string;
  signingPublicKey: string;
}

/** An answer of the test API. */
export interface TestFolderApiAnswer {
  status: number;
  body: unknown;
}

/** The folder API on a Postgres in memory, with people, agents and opaque ciphertexts, for HTTP-level tests. */
export interface TestFolderApi {
  memory: TestFolderDatabase;
  /** The Application Account every change acts as (the audit columns' `created_by`). */
  actorId: string;
  addAccount: (identifier: string) => Promise<TestFolderApiUser>;
  /** An artificial-intelligence Access of `owner`'s account; its identifier is its id. */
  addAccess: (owner: TestFolderApiUser) => Promise<TestFolderApiUser>;
  /** From now on the site has no public keys for this user. */
  forgetPublicKeys: (user: TestFolderApiUser) => void;
  /** The context the handlers get for a request by `user` (none: no session). */
  context: (user?: TestFolderApiUser) => FolderContext;
  /** Sends a request through `answerFolderApi`: `GET` without a body, `POST` with one (a text is sent as it is). */
  request: (
    user: TestFolderApiUser | undefined,
    path: string,
    body?: unknown,
    method?: string,
  ) => Promise<TestFolderApiAnswer>;
  /** A UUIDv7, each later than the one before. */
  newId: () => string;
  metadata: (label: string) => FolderMetadataSealed;
  version: (user: TestFolderApiUser, label: string) => ItemVersion;
  /** Makes a folder (`metadata(id)`) wrapped to `user` and `members`; throws when refused. */
  createFolder: (user: TestFolderApiUser, members?: TestFolderApiUser[], id?: string) => Promise<string>;
  /** Invites `member` (and accepts, unless told not to); answers its member id. */
  addMember: (
    by: TestFolderApiUser,
    folderId: string,
    member: TestFolderApiUser,
    permission: FolderPermission,
    accept?: boolean,
  ) => Promise<string>;
  /** The member id of `member` in a folder, as `viewer` lists it. */
  memberId: (viewer: TestFolderApiUser, folderId: string, member: TestFolderApiUser) => Promise<string>;
  /** An `item-create` body with a new id. */
  itemBody: (
    user: TestFolderApiUser,
    folderId: string,
    generation?: number,
    label?: string,
  ) => { id: string; folderId: string; generation: number; version: ItemVersion };
  /** Makes an item under the folder's current generation; throws when refused. */
  createItem: (user: TestFolderApiUser, folderId: string, label?: string) => Promise<string>;
  close: () => Promise<void>;
}
