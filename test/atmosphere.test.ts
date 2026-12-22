import { test } from "node:test";
import assert from "node:assert/strict";
import { drawAtmosphere, type AtmosphereCanvas } from "../components/over/atmosphere.ts";

type DrawLog = {
  rects: Array<{ x: number; y: number; w: number; h: number; fillStyle: string; alpha: number }>;
  arcs: Array<{ x: number; y: number; radius: number; fillStyle: string; alpha: number }>;
  saves: number;
  restores: number;
};

function makeMockCtx(): { ctx: AtmosphereCanvas; log: DrawLog } {
  const log: DrawLog = {
    rects: [],
    arcs: [],
    saves: 0,
    restores: 0,
  };
  const ctx: AtmosphereCanvas = {
    fillStyle: "#000",
    globalAlpha: 1,
    fillRect(x: number, y: number, w: number, h: number) {
      log.rects.push({
        x,
        y,
        w,
        h,
        fillStyle: String(this.fillStyle),
        alpha: this.globalAlpha,
      });
    },
    beginPath() {},
    arc(x: number, y: number, radius: number) {
      log.arcs.push({
        x,
        y,
        radius,
        fillStyle: String(this.fillStyle),
        alpha: this.globalAlpha,
      });
    },
    fill() {},
    save() {
      log.saves += 1;
    },
    restore() {
      log.restores += 1;
    },
  };
  return { ctx, log };
}

test("drawAtmosphere shifts from morning to golden hour to purple night while keeping text readable", () => {
  const morning = makeMockCtx();
  const golden = makeMockCtx();
  const night = makeMockCtx();

  drawAtmosphere(morning.ctx, { minute: 600, mapId: "campus", width: 800, height: 520 });
  drawAtmosphere(golden.ctx, { minute: 990, mapId: "campus", width: 800, height: 520 });
  drawAtmosphere(night.ctx, { minute: 1200, mapId: "campus", width: 800, height: 520 });

  assert.notEqual(morning.log.rects[0].fillStyle, golden.log.rects[0].fillStyle);
  assert.notEqual(golden.log.rects[0].fillStyle, night.log.rects[0].fillStyle);
  assert.ok(morning.log.rects[0].alpha < golden.log.rects[0].alpha);
  assert.ok(golden.log.rects[0].alpha < night.log.rects[0].alpha);
  assert.ok(night.log.rects[0].alpha <= 0.4, "night tint must stay readable");
});

test("campus at night draws lit windows and glowing lamps, while indoors uses a softer tint only", () => {
  const campus = makeMockCtx();
  const hostel = makeMockCtx();

  drawAtmosphere(campus.ctx, { minute: 1200, mapId: "campus", width: 800, height: 520 });
  drawAtmosphere(hostel.ctx, { minute: 1200, mapId: "hostel", width: 800, height: 520 });

  assert.ok(campus.log.arcs.length > 0, "campus night should draw glowing lamp arcs");
  assert.ok(campus.log.rects.length > 1, "campus night should draw lit windows");
  assert.equal(hostel.log.arcs.length, 0, "indoors should not draw campus lamps");
  assert.equal(hostel.log.rects.length, 1, "indoors should only draw the soft tint");
  assert.ok(hostel.log.rects[0].alpha < campus.log.rects[0].alpha, "indoors tint should be softer");
});

test("drawAtmosphere balances save/restore and handles invalid dimensions safely", () => {
  const ok = makeMockCtx();
  drawAtmosphere(ok.ctx, { minute: -30, mapId: "classroom", width: 800, height: 520 });
  assert.equal(ok.log.saves, ok.log.restores);
  assert.ok(ok.log.saves >= 1);

  const zero = makeMockCtx();
  assert.doesNotThrow(() => {
    drawAtmosphere(zero.ctx, { minute: 600, mapId: "campus", width: 0, height: 520 });
    drawAtmosphere(zero.ctx, { minute: Number.NaN, mapId: "campus", width: 800, height: -10 });
  });
  assert.equal(zero.log.rects.length, 0);
});
