import { test } from "node:test";
import assert from "node:assert/strict";
import { recipeStamp, staleRecipes, isStale, statusForError } from "../public/js/core/sync.js";

test("a recipe stored without updated_at is fresh when the list stamps it with created_at", () => {
  // The bug behind the flashing "Checking…": the list falls back to created_at, the stored body has no updated_at.
  const cached = { a: { id: "a", created_at: "2026-12-08T10:00:00Z" } };
  const list = [{ id: "a", created_at: "2026-12-08T10:00:00Z", updated_at: "2026-12-08T10:00:00Z" }];
  assert.deepEqual(staleRecipes(list, cached), []);
});

test("stale and missing recipes are fetched, fresh ones are not", () => {
  const cached = {
    a: { id: "a", created_at: "t0", updated_at: "t1" },
    b: { id: "b", created_at: "t0", updated_at: "t1" },
  };
  const list = [
    { id: "a", created_at: "t0", updated_at: "t1" },
    { id: "b", created_at: "t0", updated_at: "t2" },
    { id: "c", created_at: "t0", updated_at: "t0" },
    { id: "d", created_at: null, updated_at: null },
  ];
  assert.deepEqual(staleRecipes(list, cached).map((r) => r.id), ["b", "c", "d"]);
  assert.equal(staleRecipes(list, cached, 1).length, 1);
  assert.equal(recipeStamp({}), null);
  assert.deepEqual(staleRecipes(null, {}), []);
});

test("a second sync inside a minute is skipped", () => {
  assert.equal(isStale(0, 1000), true);
  assert.equal(isStale(1000, 30_000), false);
  assert.equal(isStale(1000, 61_000), true);
});

test("the status line names each real problem", () => {
  assert.match(statusForError(new TypeError("Failed to fetch")), /Offline/);
  assert.match(statusForError({ status: 401 }), /unpaired/);
  assert.match(statusForError({ status: 503, message: "Saving is paused on the server for now." }), /paused/);
  assert.match(statusForError({ status: 500 }), /not answering/);
  assert.match(statusForError({ status: 503, message: "Server answered 503" }), /Saving is paused/);
  assert.match(statusForError(new DOMException("timed out", "TimeoutError")), /Offline/);
});
