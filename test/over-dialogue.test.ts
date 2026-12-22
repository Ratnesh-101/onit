import { test } from "node:test";
import assert from "node:assert/strict";

import { NPCS, getNpc, npcAtPlace } from "../lib/over/npc.ts";
import { appendLog, createLog, wasThere, workedAt } from "../lib/over/log.ts";
import {
  CHOICES,
  canCover,
  canVouch,
  coverLine,
  greet,
  readLieAloud,
  vouchLine,
  whatsGoingOn,
} from "../lib/over/dialogue.ts";
import { newGame } from "../lib/rules.ts";
import type { GameState } from "../lib/types.ts";

function checkStyle(line: string): void {
  assert.ok(line.length > 0, "line should be non-empty");
  assert.ok(!/[-\u2013\u2014]/.test(line), `no dashes as punctuation: ${line}`);
  assert.ok(!/\.{3}/.test(line), `no ellipses: ${line}`);
  assert.ok(!/\p{Extended_Pictographic}/u.test(line), `no emoji: ${line}`);
}

test("npc: three witnesses with distinct voices and places", () => {
  assert.deepEqual(Object.keys(NPCS), ["rohan", "meera", "chotu"]);

  const rohan = getNpc("rohan");
  const meera = getNpc("meera");
  const chotu = getNpc("chotu");

  assert.equal(rohan.place, "hostel");
  assert.equal(meera.place, "classroom");
  assert.equal(chotu.place, "cafe");

  assert.equal(npcAtPlace("hostel").id, "rohan");
  assert.equal(npcAtPlace("classroom").id, "meera");
  assert.equal(npcAtPlace("cafe").id, "chotu");

  assert.notEqual(rohan.voice, meera.voice);
  assert.notEqual(meera.voice, chotu.voice);
  assert.notEqual(rohan.voice, chotu.voice);
});

test("log: pure appendLog, wasThere spans, out-of-order, work, workedAt", () => {
  const empty = createLog();
  assert.equal(empty.length, 0);

  const l1 = appendLog(empty, { kind: "enter", place: "hostel", minute: 600 });
  assert.equal(empty.length, 0);
  assert.equal(l1.length, 1);

  // Open enter
  assert.equal(wasThere(l1, "hostel", 599), false);
  assert.equal(wasThere(l1, "hostel", 600), true);
  assert.equal(wasThere(l1, "hostel", 650), true);
  assert.equal(wasThere(l1, "cafe", 650), false);

  // Closed enter..leave + second visit
  const l2 = appendLog(l1, { kind: "leave", place: "hostel", minute: 620 });
  assert.equal(wasThere(l2, "hostel", 620), true);
  assert.equal(wasThere(l2, "hostel", 621), false);

  const l3 = appendLog(l2, { kind: "enter", place: "hostel", minute: 700 });
  const l4 = appendLog(l3, { kind: "leave", place: "hostel", minute: 730 });
  assert.equal(wasThere(l4, "hostel", 650), false);
  assert.equal(wasThere(l4, "hostel", 715), true);
  assert.equal(wasThere(l4, "hostel", 731), false);

  // Out-of-order entries
  const ooo = appendLog(
    appendLog(createLog(), { kind: "leave", place: "cafe", minute: 800 }),
    { kind: "enter", place: "cafe", minute: 750 },
  );
  assert.equal(wasThere(ooo, "cafe", 770), true);
  assert.equal(wasThere(ooo, "cafe", 810), false);

  // Work entry & workedAt
  assert.equal(workedAt(l4, "hostel"), false);
  const l5 = appendLog(l4, { kind: "work", place: "cafe", taskId: "poster", minute: 850 });
  assert.equal(wasThere(l5, "cafe", 850), true);
  assert.equal(workedAt(l5, "cafe"), true);
  assert.equal(workedAt(l5, "hostel"), false);
});

test("dialogue: CHOICES, greet, coverLine, canCover, canVouch, vouchLine", () => {
  assert.deepEqual(CHOICES, ["What's going on?", "Cover for me", "Leave"]);

  assert.equal(canCover(false), true);
  assert.equal(canCover(true), false);

  const gRohan = greet("rohan");
  const gMeera = greet("meera");
  const gChotu = greet("chotu");
  assert.notEqual(gRohan, gMeera);
  assert.notEqual(gMeera, gChotu);
  checkStyle(gRohan);
  checkStyle(gMeera);
  checkStyle(gChotu);

  checkStyle(coverLine("rohan"));
  checkStyle(coverLine("meera"));
  checkStyle(coverLine("chotu"));

  const noWorkLog = appendLog(createLog(), { kind: "enter", place: "hostel", minute: 600 });
  assert.equal(canVouch(noWorkLog, "hostel", false), false);
  assert.equal(vouchLine("rohan", noWorkLog, "hostel", false), null);

  const workLog = appendLog(noWorkLog, { kind: "work", place: "hostel", taskId: "report", minute: 610 });
  assert.equal(canVouch(workLog, "hostel", false), true);
  assert.equal(canVouch(workLog, "hostel", true), false);
  assert.equal(canVouch(workLog, "cafe", false), false);

  const vLine = vouchLine("rohan", workLog, "hostel", false);
  assert.ok(vLine !== null);
  checkStyle(vLine);
  assert.equal(vouchLine("rohan", workLog, "hostel", true), null);
});

test("dialogue: whatsGoingOn built only from live GameState", () => {
  const base = newGame("normal", 1);

  const stateA: GameState = {
    ...base,
    trust: { iyer: 20, kavya: 60, arjun: 60 },
    lies: [],
  };
  const outA = whatsGoingOn("meera", stateA);
  assert.ok(!outA.startsWith("Meera:"), `should not prefix speaker name: ${outA}`);
  assert.ok(outA.includes("Prof Iyer"), `expected Prof Iyer in: ${outA}`);
  assert.ok(outA.includes("12:00"), `expected earliest deadline 12:00 in: ${outA}`);
  assert.ok(!outA.includes("0 lies"), `0 lies should be kind, not '0 lies': ${outA}`);
  checkStyle(outA);

  const stateB: GameState = {
    ...base,
    trust: { iyer: 70, kavya: 15, arjun: 55 },
    tasks: base.tasks.map((t) =>
      t.id === "report" ? { ...t, status: "done" } : t,
    ),
    lies: [
      {
        id: "l1",
        at: 600,
        personId: "kavya",
        taskId: "poster",
        text: "on it",
        excuseType: "wifi",
        claims: [],
        actualPlace: "hostel",
        doneTaskIds: [],
        punished: false,
      },
    ],
  };
  const outB = whatsGoingOn("rohan", stateB);
  assert.ok(outB.includes("Kavya"), `expected Kavya in: ${outB}`);
  assert.ok(outB.includes("13:15"), `expected next open deadline 13:15 in: ${outB}`);
  assert.ok(outB.includes("1 lie"), `expected 1 lie in: ${outB}`);
  checkStyle(outB);

  const stateNoneOpen: GameState = {
    ...base,
    trust: { iyer: 50, kavya: 50, arjun: 10 },
    tasks: base.tasks.map((t) => ({ ...t, status: "done" })),
    lies: [],
  };
  const outC = whatsGoingOn("chotu", stateNoneOpen);
  assert.ok(!outC.startsWith("Chotu:"), `should not prefix speaker name: ${outC}`);
  assert.ok(outC.includes("Arjun"), `expected Arjun in: ${outC}`);
  assert.ok(outC.toLowerCase().includes("no open tasks"), `expected no open tasks in: ${outC}`);
  checkStyle(outC);

  const aloud = readLieAloud("chotu", "I'm in class", "cafe");
  assert.ok(aloud.includes("It says 'I'm in class'."), aloud);
  assert.ok(aloud.includes("cafe"), aloud);
  checkStyle(aloud);

  // Help lines and lie-before-help ordering
  assert.ok(whatsGoingOn("rohan", stateA).endsWith("I fixed your formatting. You're welcome."));
  assert.ok(whatsGoingOn("meera", stateA).endsWith("Take my notes. Don't tell anyone."));
  assert.ok(whatsGoingOn("chotu", stateA).endsWith("Chai. Now go."));
  const withLieAndOpenTask = whatsGoingOn("rohan", { ...stateA, lies: stateB.lies });
  assert.ok(withLieAndOpenTask.indexOf("1 lie") < withLieAndOpenTask.indexOf("I fixed your formatting."));
});
