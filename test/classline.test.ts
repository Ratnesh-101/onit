import { test } from "node:test";
import assert from "node:assert/strict";
import { classLine } from "../lib/classline.ts";

test("classLine at 09:00 (540) shows next class 10:00, Classroom", () => {
  const result = classLine(540, 0, false);
  assert.equal(result.text, "Next class 10:00, Classroom");
  assert.equal(result.open, false);
});

test("classLine at 09:40 (580) reports class open until 10:20", () => {
  const result = classLine(580, 0, false);
  assert.equal(result.text, "CLASS OPEN until 10:20: go to Classroom");
  assert.equal(result.open, true);
});

test("classLine at 10:20 (620) is still open at boundary", () => {
  const result = classLine(620, 0, false);
  assert.equal(result.text, "CLASS OPEN until 10:20: go to Classroom");
  assert.equal(result.open, true);
});

test("classLine at 10:21 (621) shows next class 13:00, Classroom", () => {
  const result = classLine(621, 0, false);
  assert.equal(result.text, "Next class 13:00, Classroom");
  assert.equal(result.open, false);
});

test("classLine at 13:00 (780) reports class open until 13:20", () => {
  const result = classLine(780, 0, false);
  assert.equal(result.text, "CLASS OPEN until 13:20: go to Classroom");
  assert.equal(result.open, true);
});

test("classLine at 17:00 (1020) reports no more classes today", () => {
  const result = classLine(1020, 0, false);
  assert.equal(result.text, "No more classes today");
  assert.equal(result.open, false);
});

test("classLine while seated (780) reports In class...", () => {
  const result = classLine(780, 0, true);
  assert.equal(result.text, "In class...");
  assert.equal(result.open, false);
});

test("classLine with 2 pips (580) reports Full", () => {
  const result = classLine(580, 2, false);
  assert.equal(result.text, "Full");
  assert.equal(result.open, false);
});
