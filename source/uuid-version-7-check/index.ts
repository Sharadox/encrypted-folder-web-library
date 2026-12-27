const UUID_VERSION_7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * Whether a value is a UUIDv7 written the way the folder API's clients write them (lowercase, with hyphens): folder
 * and item ids are made in the client, as the associated data of their ciphertext needs them first, so the server
 * checks them before it stores anything.
 *
 * @example
 * isUuidVersion7("0190a1b2-0000-7000-8000-00000000dead"); // true
 * isUuidVersion7("missing"); // false
 */
export function isUuidVersion7(value: unknown): value is string {
  return typeof value === "string" && UUID_VERSION_7.test(value);
}
