import { test } from "node:test";
import assert from "node:assert/strict";
import { greet, whatsGoingOn } from "../lib/over/dialogue.ts";
import { appendLog, createLog, wasThere, workedAt } from "../lib/over/log.ts";
import { NPCS } from "../lib/over/npc.ts";
import type { NpcId } from "../lib/over/types.ts";
import { newGame } from "../lib/rules.ts";

const NPC_IDS = ["rohan", "meera", "chotu"] as const; // the three witnesses; Bunty is not one

test("dialogue: greet prefixes with NPC name, whatsGoingOn omits prefix and is kind at 0 lies", () => {
  const base = newGame("normal", 1);
  for (const id of NPC_IDS) {
    const g = greet(id);
    assert.ok(g.startsWith(`${NPCS[id].name}: `), `greet(${id}) should start with NPC name`);

    const info = whatsGoingOn(id, base);
    assert.ok(!info.startsWith(`${NPCS[id].name}: `), `whatsGoingOn(${id}) should not start with NPC name`);
    assert.ok(!info.includes("0 lies"), `whatsGoingOn(${id}) should be kind at 0 lies: ${info}`);
  }
});

test("log: appendLog tracks enter, work, and leave entries", () => {
  let log = createLog();
  log = appendLog(log, { kind: "enter", place: "hostel", minute: 540 });
  log = appendLog(log, { kind: "work", place: "hostel", taskId: "report", minute: 550 });
  log = appendLog(log, { kind: "leave", place: "hostel", minute: 560 });

  assert.equal(log.length, 3);
  assert.equal(wasThere(log, "hostel", 550), true);
  assert.equal(wasThere(log, "hostel", 565), false);
  assert.equal(workedAt(log, "hostel"), true);
  assert.equal(workedAt(log, "cafe"), false);
});
