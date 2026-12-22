import type { Follower } from "../../lib/over/train.ts";
import { TILE_SIZE } from "./sprites.ts";
import type { Canvas2D } from "./sprites.ts";

const POP_MS = 260;
const LEG_H = 3;

/**
 * Draw a speech-bubble follower creature with tiny legs and eyes in world space.
 * Busted lies turn red and cracked; newly spawned lies pop in with squash/stretch.
 */
export function drawFollower(
  ctx: Canvas2D,
  follower: Follower,
  px: number,
  py: number,
  nowMs: number,
): void {
  let sx = 1;
  let sy = 1;
  const age = nowMs - follower.bornAtMs;
  if (age >= 0 && age < POP_MS) {
    const t = age / POP_MS;
    const wobble = Math.sin(t * Math.PI) * (1 - t);
    const grow = 0.5 + 0.5 * t;
    sx = grow * (1 + 0.32 * wobble);
    sy = grow * (1 - 0.32 * wobble);
  }

  const bodyW = Math.max(6, Math.round((TILE_SIZE - 3) * sx));
  const bodyH = Math.max(5, Math.round((TILE_SIZE - 7) * sy));
  const legH = Math.max(1, Math.round(LEG_H * sy));
  const cx = px + TILE_SIZE / 2;
  const footY = py + TILE_SIZE - 1;
  const left = Math.round(cx - bodyW / 2);
  const top = Math.round(footY - legH - bodyH);

  const fill = follower.busted ? "#ef4444" : "#fff8e7";
  const border = follower.busted ? "#7f1d1d" : "#2f2a3a";
  const eye = follower.busted ? "#450a0a" : "#1e1b2e";

  ctx.save();
  ctx.lineWidth = 1;

  // Tiny alternating legs
  const stride = Math.floor(nowMs / 140) % 2;
  ctx.fillStyle = border;
  ctx.fillRect(Math.round(cx - 4), footY - legH, 2, stride === 0 ? legH : Math.max(1, legH - 1));
  ctx.fillRect(Math.round(cx + 2), footY - legH, 2, stride === 1 ? legH : Math.max(1, legH - 1));

  // Speech-bubble tail
  ctx.beginPath();
  ctx.moveTo(left + 2, footY - legH);
  ctx.lineTo(left - 1, footY - 1);
  ctx.lineTo(left + 5, footY - legH);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.stroke();

  // Bubble body
  ctx.fillStyle = fill;
  ctx.fillRect(left, top, bodyW, bodyH);
  ctx.strokeStyle = border;
  ctx.strokeRect(left, top, bodyW, bodyH);

  // Jagged cracks when busted
  if (follower.busted) {
    ctx.beginPath();
    ctx.moveTo(left + 2, top + 2);
    ctx.lineTo(Math.round(cx - 1), top + Math.round(bodyH * 0.55));
    ctx.lineTo(left + 3, top + bodyH - 1);
    ctx.moveTo(left + bodyW - 3, top + 1);
    ctx.lineTo(Math.round(cx + 1), top + Math.round(bodyH * 0.5));
    ctx.lineTo(left + bodyW - 2, top + bodyH - 2);
    ctx.strokeStyle = border;
    ctx.stroke();
  }

  // Tiny eyes
  const eyeY = top + Math.max(2, Math.floor(bodyH * 0.35));
  ctx.fillStyle = eye;
  ctx.fillRect(Math.round(cx - 3), eyeY, 2, 2);
  ctx.fillRect(Math.round(cx + 1), eyeY, 2, 2);

  ctx.restore();
}

/** Draw the follower's exact-words quote and optional +N overflow badge in screen space. */
export function drawFollowerLabel(
  ctx: Canvas2D,
  cx: number,
  cy: number,
  quote: string,
  busted: boolean,
  extraCount = 0,
): void {
  ctx.save();
  ctx.font = "bold 10px ui-monospace, Menlo, Consolas, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const text = extraCount > 0 ? `${quote} +${extraCount}` : quote;
  const w = Math.ceil(ctx.measureText(text).width) + 10;
  const h = 16;
  const x = Math.round(cx - w / 2);
  const y = Math.round(cy - h / 2);

  ctx.fillStyle = busted ? "rgba(127, 29, 29, 0.9)" : "rgba(15, 23, 42, 0.86)";
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = busted ? "#fca5a5" : "#475569";
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = busted ? "#fee2e2" : "#f8fafc";
  ctx.fillText(text, cx, cy);
  ctx.restore();
}
