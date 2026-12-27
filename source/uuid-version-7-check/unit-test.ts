import { expect, test } from "vitest";
import { isUuidVersion7 } from "@sharadox/encrypted-folder-web-library/uuid-version-7-check";

test("accepts a UUIDv7 in lowercase and nothing else", () => {
  expect(isUuidVersion7("0190a1b2-0000-7000-8000-00000000dead")).toBe(true);
  expect(isUuidVersion7("0190a1b2-0000-7000-b000-00000000dead")).toBe(true);
  expect(isUuidVersion7("0190A1B2-0000-7000-8000-00000000DEAD")).toBe(false);
  expect(isUuidVersion7("0190a1b2-0000-4000-8000-00000000dead")).toBe(false);
  expect(isUuidVersion7("0190a1b2-0000-7000-c000-00000000dead")).toBe(false);
  expect(isUuidVersion7("missing")).toBe(false);
  expect(isUuidVersion7(7)).toBe(false);
  expect(isUuidVersion7(undefined)).toBe(false);
});
