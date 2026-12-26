// Targets for two bars + the final attack. node scripts/twotargets.ts [seeds] [off] [build] [numbers as JSON]
// Seconds exclude typing. "off" = the single-bar fight, for comparing win rates.
// Seeds are shared out over worker threads; the result does not depend on how many.
// JSON tries numbers without editing them: {"P":{},"BOSS":{},"TWO":{},"ULT":{},"tiers":[{"gap":1},{},{}],"hearts":[3,4,5],"chai":[0,1,2]}
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { BAR_TIERS } from "../lib/boss/ai.ts";
import { BOSS, CHAI_BY_FOOD, HEARTS_BY_FOOD, P, TWO, ULT } from "../lib/boss/contract.ts";
import { BOSS_FLAGS } from "../lib/boss/flags.ts";
import { BUILDS, play, playExpert, playMasher } from "./humanbot.ts";
import { TYPING_S } from "./bossbot.ts";

type Row = { build: string; seed: number; one: number | null; fourth: boolean; expert?: number | null; masher: boolean };
type Job = { off: boolean; tweak: string; items: [string, number][] };

function run(job: Job): Row[] {
  if (job.off) BOSS_FLAGS.TWO_BARS = false;
  const t = JSON.parse(job.tweak);
  Object.assign(P, t.P); Object.assign(BOSS, t.BOSS); Object.assign(TWO, t.TWO); Object.assign(ULT, t.ULT);
  Object.assign(HEARTS_BY_FOOD, t.hearts); Object.assign(CHAI_BY_FOOD, t.chai);
  (t.tiers ?? []).forEach((x: object, i: number) => Object.assign(BAR_TIERS[i], x));
  return job.items.map(([build, seed]) => {
    const setup = { ...BUILDS.find((b) => b[0] === build)![1], seed };
    const r = play(setup);
    return {
      build, seed, one: r.oneLife === null ? null : r.fightOnly, fourth: r.byFourth,
      expert: seed <= 40 && process.env.EXPERT !== "0" ? playExpert(setup) : undefined, masher: playMasher(setup) !== null,
    };
  });
}

if (!isMainThread) parentPort!.postMessage(run(workerData as Job));
else {
  const seeds = Number(process.argv[2] ?? 200);
  const off = process.argv[3] === "off";
  const only = process.argv[4] && process.argv[4] !== "all" ? process.argv[4] : undefined;
  const builds = BUILDS.map((b) => b[0] as string).filter((b) => !only || b === only);
  const n = Math.min(8, availableParallelism());
  const jobs: Job[] = Array.from({ length: n }, () => ({ off, tweak: process.argv[5] ?? "{}", items: [] }));
  let k = 0;
  for (const b of builds) for (let seed = 1; seed <= seeds; seed++) jobs[k++ % n].items.push([b, seed]);
  const rows = (await Promise.all(jobs.map((workerData) => new Promise<Row[]>((ok, no) => {
    new Worker(new URL(import.meta.url), { workerData }).once("message", ok).once("error", no);
  })))).flat();
  const pct = (a: number, d: number) => `${(100 * a / d).toFixed(1)}%`;
  const mean = (a: number[]) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : "-");
  for (const name of builds) {
    const rs = rows.filter((r) => r.build === name);
    const one = rs.map((r) => r.one).filter((t): t is number => t !== null).sort((a, b) => a - b);
    const q = (p: number) => (one.length ? one[Math.floor(p * (one.length - 1))].toFixed(1) : "-");
    const tried = rs.filter((r) => r.expert !== undefined);
    const exp = tried.map((r) => r.expert).filter((t): t is number => t != null).map((t) => t - 2 * TYPING_S);
    console.log(`${name.padEnd(8)} one life ${pct(one.length, seeds)} mean ${mean(one)}s (p10 ${q(0.1)} p90 ${q(0.9)}) | by 4th ${pct(rs.filter((r) => r.fourth).length, seeds)} | masher ${pct(rs.filter((r) => r.masher).length, seeds)} | expert ${exp.length}/${tried.length} min ${exp.length ? Math.min(...exp).toFixed(1) : "-"}s mean ${mean(exp)}s`);
  }
}
