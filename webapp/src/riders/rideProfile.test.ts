import assert from "node:assert/strict";
import test from "node:test";
import { rideProfileOf, rideProfileText } from "./rideProfile.ts";

/** Job 1 section J step 3: rider detail shows "Ride profile: Personal/Business" read-only (the rider's own choice). */
test("ride profile: both values and a missing field reads Personal", () => {
  assert.equal(rideProfileOf({ rideProfile: "business" }), "business");
  assert.equal(rideProfileOf({ rideProfile: "personal" }), "personal");
  assert.equal(rideProfileOf({}), "personal");
  assert.equal(rideProfileOf(null), "personal");
  assert.equal(rideProfileOf({ rideProfile: "other" as never }), "personal");
  assert.equal(rideProfileText("business"), "Business");
  assert.equal(rideProfileText("personal"), "Personal");
});
