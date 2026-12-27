import type { FolderAnswer, FolderContext } from "@sharadox/encrypted-folder-web-library/folder-context/type";
import type { FolderEntry } from "@sharadox/encrypted-folder-web-library/folder-api-type/type";
import { answerFolder } from "@sharadox/encrypted-folder-web-library/folder-answer";
import { callerId, requireCaller } from "@sharadox/encrypted-folder-web-library/folder-store";

/**
 * `GET /api/folder/list`: every folder the caller belongs to (invitations included, so they can be accepted), each
 * with its current generation, its sealed metadata, the caller's permissions, ownership, whether a rotation is
 * pending, whether it is the caller's own default folder (its owner account's, for the account and its Accesses), and the caller's own signed wrap of the current key with the signer's signing key.
 *
 * @example
 * const answer = await listFolders(context); // { status: 200, body: { folders: [...] } }
 */
export function listFolders(context: FolderContext): Promise<FolderAnswer<{ folders: FolderEntry[] }>> {
  return answerFolder(async () => {
    const caller = requireCaller(context);
    const id = callerId(caller);
    let query = context.database
      .selectFrom("folder_member as m")
      .innerJoin("folder as f", "f.id", "m.folder_id")
      .innerJoin("folder_key as k", "k.folder_id", "f.id")
      .innerJoin("folder_key_wrap as w", (join) =>
        join.onRef("w.folder_key_id", "=", "k.id").onRef("w.folder_member_id", "=", "m.id"),
      )
      .innerJoin("folder_owner as o", "o.folder_id", "f.id")
      .leftJoin("folder_member_former as former", "former.folder_member_id", "m.id")
      .leftJoin("folder_member_write as write_permission", "write_permission.folder_member_id", "m.id")
      .leftJoin("folder_member_delete as delete_permission", "delete_permission.folder_member_id", "m.id")
      .leftJoin("folder_member_share as share_permission", "share_permission.folder_member_id", "m.id")
      .leftJoin("folder_member_invitation as invitation", "invitation.folder_member_id", "m.id")
      .leftJoin("folder_key_rotation as rotation", "rotation.folder_id", "f.id")
      .leftJoin("folder_default as default_folder", (join) =>
        join.onRef("default_folder.folder_id", "=", "f.id").on("default_folder.account_id", "=", caller.ownerAccountId),
      )
      .where("former.id", "is", null)
      .where("k.generation", "=", (expression) =>
        expression
          .selectFrom("folder_key as newest")
          .select((key) => key.fn.max("newest.generation").as("generation"))
          .whereRef("newest.folder_id", "=", "f.id"),
      )
      .select([
        "f.id",
        "f.metadata_ciphertext",
        "f.metadata_signature",
        "f.metadata_signing_public_key",
        "k.generation",
        "w.wrapped_key",
        "w.signature",
        "w.signing_public_key",
        "o.account_id as owner_account_id",
        "write_permission.id as write_id",
        "delete_permission.id as delete_id",
        "share_permission.id as share_id",
        "invitation.id as invitation_id",
        "rotation.id as rotation_id",
        "default_folder.id as default_id",
      ])
      .orderBy("f.id");
    query =
      caller.kind === "account"
        ? query.innerJoin("folder_member_account as t", "t.folder_member_id", "m.id").where("t.account_id", "=", id)
        : query.innerJoin("folder_member_access as t", "t.folder_member_id", "m.id").where("t.access_id", "=", id);
    const rows = await query.execute();
    return {
      folders: rows.map((row) => ({
        id: row.id,
        generation: row.generation,
        metadata: {
          ciphertext: row.metadata_ciphertext,
          signature: row.metadata_signature,
          signingPublicKey: row.metadata_signing_public_key,
        },
        permission: { write: row.write_id !== null, delete: row.delete_id !== null, share: row.share_id !== null },
        owner: caller.kind === "account" && row.owner_account_id === id,
        rotation: row.rotation_id !== null,
        invitation: row.invitation_id !== null,
        default: row.default_id !== null,
        wrap: { wrappedKey: row.wrapped_key, signature: row.signature, signingPublicKey: row.signing_public_key },
      })),
    };
  });
}
