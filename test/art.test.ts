import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FLAGS } from "../lib/flags.ts";

const manifest = JSON.parse(readFileSync(new URL("../public/boss/manifest.json", import.meta.url), "utf8"));

let images: FakeImage[] = [];
class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  src = "";
  file = "";
  width = 30;
  height = 10;
  constructor() {
    images.push(this);
    queueMicrotask(() => { this.file = this.src.replace("/boss/", ""); });
  }
}
const g = globalThis as Record<string, unknown>;
g.Image = FakeImage;
g.fetch = async () => ({ ok: true, json: async () => manifest });
console.warn = () => {};

type Art = typeof import("../lib/boss/art.ts");
let n = 0;
async function fresh(): Promise<Art> {
  images = [];
  const url = `../lib/boss/art.ts?${++n}`;
  return (await import(url)) as Art;
}
const flush = () => new Promise<void>((ok) => setImmediate(ok));
const open = () => images.filter((i) => i.onload);
/** finish downloads until none is in flight; returns the files in start order */
async function drain(fail: (file: string) => boolean = () => false) {
  await flush();
  while (open().length) {
    assert.ok(open().length <= 6, "more than 6 downloads at once");
    const i = open()[0];
    if (fail(i.file)) i.onerror!();
    else i.onload!();
    await flush();
  }
  return images.map((i) => i.file);
}
const later = (f: string) => /_p3(_L)?\.webp$|_c\.webp$/.test(f);

test("what this fight needs loads first, six at a time", async () => {
  const art = await fresh();
  const done = art.preloadBossArt("epic");
  await flush();
  assert.equal(open().length, 6);
  const order = await drain();
  await done;
  const total = art.bossArtProgress("epic").total;
  const first = order.slice(0, total);
  assert.ok(first.every((f) => !later(f)));
  for (const f of ["boss/idle.webp", "boss/slam_L.webp", "fx/slash_epic.webp", manifest.blades.epic.file, "arena/floor_a.webp"]) assert.ok(first.includes(f), f);
  assert.ok(!first.includes("fx/slash_rare.webp"));
  for (const f of ["boss/idle_p3.webp", "arena/floor_c.webp", "fx/slash_rare.webp"]) assert.ok(order.includes(f), f);
  assert.equal(new Set(order).size, order.length);
  assert.equal(art.bossArtProgress("epic").ready, true);
});

test("a weapon asked for later jumps the background queue", async () => {
  const art = await fresh();
  void art.preloadBossArt();
  await flush();
  void art.preloadBossArt("mythical");
  const order = await drain();
  assert.ok(order.indexOf("fx/slash_mythical.webp") < order.indexOf("fx/slash_rare.webp"));
});

test("a stalled image is dropped after 8 s and tried once more", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const art = await fresh();
    void art.preloadBossArt("epic");
    await flush();
    const stuck = images.slice(0, 6);
    mock.timers.tick(8000);
    await flush();
    assert.ok(stuck.every((i) => i.src === "" && !i.onload));
    assert.equal(open().length, 6);
    assert.deepEqual(open().map((i) => i.file), stuck.map((i) => i.file));
    mock.timers.tick(8000);
    await flush();
    assert.equal(images.filter((i) => i.file === stuck[0].file).length, 2);
  } finally {
    mock.timers.reset();
  }
});

test("the wait ends at 12 s when nothing arrives", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const art = await fresh();
    let done = false;
    void art.preloadBossArt("epic").then(() => { done = true; });
    await flush();
    mock.timers.tick(11999);
    await flush();
    assert.equal(done, false);
    mock.timers.tick(1);
    await flush();
    assert.equal(done, true);
  } finally {
    mock.timers.reset();
  }
});

test("pause stops new downloads, resume is repeatable, a pause expires", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const art = await fresh();
    art.pauseArt();
    void art.preloadBossArt("epic");
    await flush();
    assert.equal(images.length, 0);
    art.resumeArt();
    art.resumeArt();
    await flush();
    assert.equal(images.length, 6);
    art.pauseArt();
    open()[0].onload!();
    assert.equal(images.length, 6);
    mock.timers.tick(12000); // the stalled five time out here too; the expired pause lets the next ones start
    await flush();
    assert.ok(images.length > 6);
    assert.ok(open().length <= 6);
  } finally {
    mock.timers.reset();
  }
});

function canvas() {
  const drawn: unknown[] = [];
  let shapes = 0;
  const c = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) =>
      k in t ? t[k] : (...a: unknown[]) => { if (k === "drawImage") drawn.push(a[0]); if (k === "fillRect") shapes++; },
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  return { c: c as unknown as CanvasRenderingContext2D, drawn, shapes: () => shapes };
}
async function poseFor(fail: (f: string) => boolean, anim: string, face: 1 | -1, phase3: boolean) {
  const art = await fresh();
  void art.preloadBossArt("epic");
  await drain(fail);
  const x = canvas();
  art.drawBoss(x.c, anim, 0, 700, 430, face, phase3);
  return { file: (x.drawn[0] as FakeImage | undefined)?.file, shapes: x.shapes() };
}

test("a missing pose falls back and the boss is never invisible", async () => {
  assert.equal((await poseFor(() => false, "slam", -1, true)).file, "boss/slam_p3_L.webp");
  assert.equal((await poseFor((f) => f.includes("_p3"), "slam", -1, true)).file, "boss/slam_L.webp");
  assert.equal((await poseFor((f) => f.startsWith("boss/slam"), "slam", 1, false)).file, "boss/idle.webp");
  const none = await poseFor((f) => f.startsWith("boss/"), "slam", 1, true);
  assert.equal(none.file, undefined);
  assert.ok(none.shapes > 0);
});

test("flag off: everything is requested at once", async () => {
  FLAGS.priorityArt = false;
  try {
    const art = await fresh();
    void art.preloadBossArt();
    await flush();
    assert.ok(images.length > 6);
    assert.equal(images.length, art.bossArtProgress().total);
  } finally {
    FLAGS.priorityArt = true;
  }
});
