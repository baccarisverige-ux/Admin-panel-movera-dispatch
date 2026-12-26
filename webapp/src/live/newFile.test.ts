import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "../api/httpClient.ts";
import { isNewFile } from "./newFile.ts";

const doc = { documentId: "doc_1", status: "in_review" };

test("isNewFile: only a 409 version_mismatch that carries the document as it is now", () => {
  assert.equal(isNewFile(new ApiError(409, "x", { code: "version_mismatch", projection: doc })), true);
  for (const projection of [undefined, null, "doc_1", {}, { documentId: "" }, { documentId: 7 }, { driverId: "D1", version: 2 }]) {
    assert.equal(isNewFile(new ApiError(409, "x", { code: "version_mismatch", projection })), false, JSON.stringify(projection));
  }
  assert.equal(isNewFile(new ApiError(409, "x", { code: "invalid_transition", projection: doc })), false);
  assert.equal(isNewFile(new ApiError(400, "x", { code: "version_mismatch", projection: doc })), false);
  assert.equal(isNewFile(new Error("x")), false);
  assert.equal(isNewFile(null), false);
});
