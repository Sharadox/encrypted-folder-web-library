import { uuidVersion7 } from "@sharadox/web-library/identifier/uuid-version-7";
import { answerFolderApi } from "@sharadox/encrypted-folder-web-library/folder-api-answer";
import type { FolderEntry, MemberEntry } from "@sharadox/encrypted-folder-web-library/folder-api-type/type";
import type { PublicKeyLookup, PublicKeyRecord } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import { createTestFolderDatabase } from "@sharadox/encrypted-folder-web-library/test-folder-database";
import type { TestFolderApi, TestFolderApiUser } from "@sharadox/encrypted-folder-web-library/test-folder-api/type";

const ADDRESS = "https://folder.example";

/**
 * The folder API on a Postgres in memory (`createTestFolderDatabase`), with accounts and Accesses whose public keys
 * are opaque texts (the server can't tell them from real ones) and helpers to make folders, members and items over
 * HTTP: for this library's tests and a product's own tests of its routes.
 *
 * @example
 * const api = await createTestFolderApi();
 * const ana = await api.addAccount("ana");
 * const folderId = await api.createFolder(ana);
 * (await api.request(ana, "/api/folder/list")).body; // { folders: [{ id: folderId, … }] }
 * await api.close();
 */
export async function createTestFolderApi({ schema = "calendar" }: { schema?: string } = {}): Promise<TestFolderApi> {
  const memory = await createTestFolderDatabase({ schema });
  const actorId = await memory.createActor();
  const keys = new Map<string, PublicKeyRecord>();
  let clock = Date.now();

  const readPublicKeys = async (lookup: PublicKeyLookup) =>
    keys.get("id" in lookup ? `${lookup.kind}#${lookup.id}` : `${lookup.kind}:${lookup.identifier}`) ?? null;
  const remember = (user: TestFolderApiUser) => {
    const record = {
      id: user.id,
      identifier: user.identity.identifier,
      encryptionPublicKey: user.encryptionPublicKey,
      signingPublicKey: user.signingPublicKey,
    };
    keys.set(`${user.identity.kind}:${record.identifier}`, record);
    keys.set(`${user.identity.kind}#${record.id}`, record);
    return user;
  };
  const user = (kind: "account" | "access", id: string, identifier: string, ownerAccountId: string) =>
    remember({
      identity: { kind, identifier, ownerAccountId },
      id,
      encryptionPublicKey: `encryption-${identifier}`,
      signingPublicKey: `signing-${identifier}`,
    });

  const api: TestFolderApi = {
    memory,
    actorId,
    addAccount: async (identifier) => {
      const id = await memory.createAccount();
      return user("account", id, identifier, id);
    },
    addAccess: async (owner) => {
      const id = await memory.createAccess();
      return user("access", id, id, owner.id);
    },
    forgetPublicKeys: ({ identity, id }) => {
      keys.delete(`${identity.kind}:${identity.identifier}`);
      keys.delete(`${identity.kind}#${id}`);
    },
    context: (caller) => ({
      database: memory.database,
      identity: caller?.identity ?? null,
      readPublicKeys,
      actor: { schema, applicationAccountId: actorId },
    }),
    request: async (caller, path, body, method) => {
      const response = await answerFolderApi(
        new Request(new URL(path, ADDRESS), {
          method: method ?? (body === undefined ? "GET" : "POST"),
          body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
        }),
        api.context(caller),
      );
      return { status: response.status, body: await response.json() };
    },
    newId: () => uuidVersion7({ now: (clock += 1) }),
    metadata: (label) => ({
      ciphertext: `metadata-${label}`,
      signature: `signature-metadata-${label}`,
      signingPublicKey: `signing-${label}`,
    }),
    version: (author, label) => ({
      wrappedKey: `item-key-${label}`,
      contentCiphertext: `content-${label}`,
      signature: `signature-${label}`,
      signingPublicKey: author.signingPublicKey,
    }),
    createFolder: async (creator, members = [], id = api.newId()) => {
      const answer = await api.request(creator, "/api/folder/create", {
        id,
        metadata: api.metadata(id),
        wraps: [creator, ...members].map(({ identity, id: memberId }) => ({
          kind: identity.kind,
          identifier: identity.identifier,
          wrappedKey: `wrap-${memberId}`,
          signature: `signature-${memberId}`,
        })),
      });
      if (answer.status !== 200) throw new Error(`folder-create answered ${answer.status}`);
      return id;
    },
    addMember: async (by, folderId, member, permission, accept = true) => {
      const answer = await api.request(by, "/api/folder/member/add", {
        folderId,
        member: { kind: member.identity.kind, identifier: member.identity.identifier },
        permission,
        wrappedKey: `wrap-${member.id}`,
        signature: `signature-${member.id}`,
      });
      if (answer.status !== 200) throw new Error(`folder-member-add answered ${answer.status}`);
      if (accept) await api.request(member, "/api/folder/member/accept", { folderId });
      return api.memberId(by, folderId, member);
    },
    memberId: async (viewer, folderId, member) => {
      const { body } = await api.request(viewer, `/api/folder/member/list?folder=${folderId}`);
      return (body as { members: MemberEntry[] }).members.find(
        (one) => !one.former && one.kind === member.identity.kind && one.identifier === member.identity.identifier,
      )!.id;
    },
    itemBody: (author, folderId, generation = 1, label) => {
      const id = api.newId();
      return { id, folderId, generation, version: api.version(author, label ?? id) };
    },
    createItem: async (author, folderId, label) => {
      const { body } = await api.request(author, "/api/folder/list");
      const generation = (body as { folders: FolderEntry[] }).folders.find(
        (folder) => folder.id === folderId,
      )!.generation;
      const item = api.itemBody(author, folderId, generation, label);
      const answer = await api.request(author, "/api/item/create", item);
      if (answer.status !== 200) throw new Error(`item-create answered ${answer.status}`);
      return item.id;
    },
    close: () => memory.close(),
  };
  return api;
}
