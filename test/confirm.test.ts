import assert from "node:assert/strict";
import test from "node:test";
import { createGate, isConfirmKey } from "../lib/confirm.ts";

test("confirm keys: space, enter, and E only as an alias", () => {
  for (const code of ["Space", "Enter", "KeyE"]) assert.ok(isConfirmKey({ code }));
  assert.equal(isConfirmKey({ code: "KeyE" }, false), false);
  assert.equal(isConfirmKey({ code: "KeyJ" }), false);
});

test("one press is one action: guard, repeats, held keys and release", () => {
  const gate = createGate(1000, 250, ["Space"]);
  assert.equal(gate.down({ code: "Enter" }, 1100), false, "inside the guard");
  assert.equal(gate.down({ code: "Space" }, 2000), false, "held since before the screen opened");
  gate.up({ code: "Space" });
  assert.equal(gate.down({ code: "Space" }, 2000), true);
  assert.equal(gate.down({ code: "Space", repeat: true }, 2100), false);
  assert.equal(gate.down({ code: "Space" }, 2100), false, "not released yet");
  gate.up({ code: "Space" });
  assert.equal(gate.down({ code: "Space" }, 2200), true);
});
