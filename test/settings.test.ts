import { test } from "node:test";
import assert from "node:assert/strict";
import { getVolume, isAllMuted, mixer, onMuteChange, setAllMuted, setVolume, toggleAllMuted } from "../lib/score.ts";
import { isMuted } from "../lib/sound.ts";
import { isMusicMuted, toggleMute } from "../lib/music.ts";
import { loadMemory, saveMemory } from "../lib/boss/coach.ts";
import { buildRows, canPause, canPauseFight, resetSaved } from "../lib/settings.ts";

const g = globalThis as any;

function store() {
  const map = new Map<string, string>();
  g.localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
  return map;
}

class Param {
  value = 0;
  setValueAtTime(v: number) { this.value = v; return this; }
  linearRampToValueAtTime(v: number) { this.value = v; return this; }
  cancelScheduledValues() { return this; }
}
const node = () => ({ gain: new Param(), curve: null, connect() {} });
class Ctx {
  currentTime = 1;
  state = "running";
  destination = {};
  createGain = node;
  createWaveShaper = node;
}

test("master volume and mute act on their own node, not the hidden-tab one", () => {
  store();
  g.window = {};
  g.AudioContext = Ctx;
  const m = mixer()!;
  assert.equal(m.out.gain.value, 1);
  setVolume("master", 0.5);
  assert.equal(m.out.gain.value, 0.5);
  setAllMuted(true);
  assert.equal(m.out.gain.value, 0);
  assert.equal(m.master.gain.value, 1);
  setAllMuted(false);
  assert.equal(m.out.gain.value, 0.5);
  setVolume("master", 1);
  delete g.window;
  delete g.AudioContext;
});

test("there is one mute, saved and announced", async () => {
  const map = store();
  let told = 0;
  const off = onMuteChange(() => told++);
  assert.equal(toggleAllMuted(), true);
  assert.deepEqual([isAllMuted(), isMuted(), isMusicMuted()], [true, true, true]);
  assert.equal(map.get("onit.musicMuted"), "1");
  const fresh: any = await import("../lib/sound.ts?reload=1" as string);
  assert.equal(fresh.isMuted(), true);
  assert.equal(toggleMute(), false);
  assert.equal(isMuted(), false);
  assert.equal(told, 2);
  off();
  setAllMuted(false);
  assert.equal(told, 2);
});

test("reset clears this game's saved keys and the copies in memory", () => {
  const map = store();
  for (const k of ["story.introSeen", "over-props-best-secrets", "someone.else"]) map.set(k, "1");
  setVolume("master", 0.2);
  setVolume("music", 0.3);
  setVolume("effects", 0.4);
  setAllMuted(true);
  saveMemory({ done: { move: true }, shown: {} });
  resetSaved();
  assert.deepEqual([...map.keys()], ["someone.else"]);
  assert.deepEqual([getVolume("master"), getVolume("music"), getVolume("effects")], [1, 1, 1]);
  assert.equal(isAllMuted(), false);
  assert.deepEqual(loadMemory().done, {});
});

test("master, mute and reset work with storage blocked", () => {
  const no = () => { throw new Error("blocked"); };
  g.localStorage = { getItem: no, setItem: no, removeItem: no };
  setVolume("master", 0.6);
  assert.equal(getVolume("master"), 0.6);
  assert.equal(toggleAllMuted(), true);
  assert.doesNotThrow(() => resetSaved());
  assert.equal(getVolume("master"), 1);
  assert.equal(isAllMuted(), false);
  delete g.localStorage;
});

test("the day pauses only when nothing else holds the screen", () => {
  const keys = ["over", "text", "leak", "boss", "dialogue"] as const;
  for (let bits = 0; bits < 32; bits++) {
    const s = Object.fromEntries(keys.map((k, i) => [k, !!(bits & (1 << i))])) as Parameters<typeof canPause>[0];
    assert.equal(canPause(s), bits === 0, JSON.stringify(s));
  }
});

test("the fight pauses only mid-fight, with no overlay, once loaded", () => {
  for (const mode of ["fight", "truth", "dead", "won"]) {
    for (const overlay of ["none", "truth", "intro"]) {
      for (const loading of [false, true]) {
        assert.equal(canPauseFight({ mode, overlay, loading }), mode === "fight" && overlay === "none" && !loading);
      }
    }
  }
});

test("rows give the fight's own numbers", () => {
  const rows = buildRows({ food: 2, strength: 1, focus: 0 }, "epic", { done: 3, total: 5 });
  assert.deepEqual(rows.map((r) => [r.label, r.value, r.gives]), [
    ["FOOD", "2/2", "5 hearts, 2 chai"],
    ["STRENGTH", "1/2", "1.84 damage per hit"],
    ["FORESIGHT", "0/2", "0.45s attack warning"],
    ["TASKS DONE", "3/5", "Weapon: Ctrl+S: slashed excuses fly back"],
  ]);
  const last = buildRows({ food: 0, strength: 0, focus: 2 }, "common");
  assert.equal(last[2].gives, "0.9s attack warning, danger zones and attack icon shown");
  assert.deepEqual(last[3], { label: "WEAPON", value: "COMMON", gives: "Draft, no special power" });
});

test("the chai a retry adds shows in the hearts, capped like the fight", () => {
  const stats = { food: 1, strength: 0, focus: 0 } as const;
  const food = (bonus: number) => buildRows(stats, "common", undefined, bonus)[0].gives;
  assert.match(food(0), /^4 hearts/);
  assert.match(food(1), /^5 hearts/);
  assert.match(food(9), /^6 hearts/);
});
