import { expect, test } from "vitest";
import { FOLDER_API_PATH } from "@sharadox/encrypted-folder-web-library/folder-api-path";
import { FOLDER_ACTIONS, FOLDER_ROUTE_WAY } from "@sharadox/encrypted-folder-web-library/folder-route-way";

test("every folder API route but public-key-read is one way of one folder Action", () => {
  const routes = Object.keys(FOLDER_API_PATH).filter((route) => route !== "public-key-read");
  expect(Object.keys(FOLDER_ROUTE_WAY).sort()).toEqual(routes.sort());
  for (const { action, way } of Object.values(FOLDER_ROUTE_WAY)) {
    expect(FOLDER_ACTIONS).toContain(action);
    expect(["create", "read", "write", "delete"]).toContain(way);
  }
  expect(FOLDER_ROUTE_WAY["item-list"]).toEqual({ action: "item", way: "read" });
  expect(FOLDER_ROUTE_WAY["item-move"]).toEqual({ action: "item", way: "write" });
  expect(FOLDER_ROUTE_WAY["folder-key-rotate"]).toEqual({ action: "folder", way: "write" });
  expect(FOLDER_ROUTE_WAY["folder-member-add"]).toEqual({ action: "folder-member", way: "create" });
  expect(FOLDER_ROUTE_WAY["folder-delete"]).toEqual({ action: "folder", way: "delete" });
});
