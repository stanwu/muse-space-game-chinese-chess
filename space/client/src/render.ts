// Canvas rendering, ported from the approved sample: grass board, rocks,
// flowing river, original pixel-art characters, ellipse move markers drawn
// on top of every piece (gold = move, red = capture, no inner dot).
// Internal resolution 360x400, scaled up pixelated by CSS.

import { CH, type Piece, type Side, type Target } from "./engine";

export const BOARD_W = 360;
export const BOARD_H = 400;
export const X0 = 20;
export const Y0 = 36;
export const DX = 40;
export const DY = 37;

export function px(f: number): number {
  return X0 + f * DX;
}
export function py(r: number): number {
  return Y0 + r * DY;
}

// A piece as drawn: f/r may be fractional mid-animation.
export interface ViewPiece extends Piece {
  fall?: number;
  hop?: number;
  recoil?: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  c: string;
}

export interface AnimView {
  kind: "move" | "fight" | "cannon";
  t: number;
  fromF: number;
  fromR: number;
  toF: number;
  toR: number;
  moverSide: Side;
}

export interface Scene {
  pieces: ViewPiece[];
  selected: ViewPiece | null;
  selMoves: Target[];
  lastMove: { fromF: number; fromR: number; toF: number; toR: number } | null;
  anim: AnimView | null;
  particles: Particle[];
  labels: boolean;
}

const COL: Record<Side, { m: string; l: string; d: string }> = {
  blue: { m: "#2456a6", l: "#6fa8dc", d: "#16345f" },
  red: { m: "#b3312c", l: "#e06a55", d: "#701d1d" },
};

type Ctx = CanvasRenderingContext2D;

function R(ctx: Ctx, x: number, y: number, w: number, h: number, c: string): void {
  ctx.fillStyle = c;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}
function circ(ctx: Ctx, x: number, y: number, r: number, c: string): void {
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 7);
  ctx.fill();
}
function ell(ctx: Ctx, x: number, y: number, rx: number, ry: number, c: string): void {
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, 7);
  ctx.fill();
}

function rocks(ctx: Ctx): void {
  for (let i = 0; i < 11; i++) {
    const y = 14 + i * 37;
    for (const [x, yy] of [
      [-4, y],
      [349, y + 16],
    ] as [number, number][]) {
      ctx.fillStyle = "#6d7278";
      ctx.beginPath();
      ctx.moveTo(x, yy + 16);
      ctx.lineTo(x + 5, yy);
      ctx.lineTo(x + 13, yy + 5);
      ctx.lineTo(x + 15, yy + 16);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#8b9096";
      ctx.beginPath();
      ctx.moveTo(x + 5, yy);
      ctx.lineTo(x + 13, yy + 5);
      ctx.lineTo(x + 8, yy + 9);
      ctx.lineTo(x + 3, yy + 7);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function river(ctx: Ctx, now: number): void {
  const ry = (py(4) + py(5)) / 2;
  R(ctx, 0, ry - 13, 360, 26, "#3d7ea6");
  R(ctx, 0, ry - 13, 360, 4, "#2f6484");
  R(ctx, 0, ry + 9, 360, 4, "#2f6484");
  // Drifting depth bands.
  const band = (now / 90) % 72;
  for (let b = -1; b < 6; b++) R(ctx, b * 72 + band, ry - 9, 34, 18, "rgba(38,92,124,.45)");
  // Flowing wave crests, left to right, two rows at different speeds.
  const crestRow = (speed: number, yOff: number, amp: number, color: string, width: number) => {
    const off = (now / speed) % 36;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let w = -1; w < 12; w++) {
      const cx = w * 36 + off;
      ctx.arc(cx, ry + yOff + Math.sin(now / 500 + w) * amp, 10, Math.PI * 1.08, Math.PI * 1.92);
    }
    ctx.stroke();
  };
  crestRow(46, -4, 1.2, "rgba(165,216,238,.9)", 2);
  crestRow(70, 5, 1, "rgba(121,184,212,.75)", 2);
  // Foam sparkles carried by the current.
  for (let i = 0; i < 26; i++) {
    const fx = ((i * 53 + now / 16) % 384) - 12;
    const fy = ry - 9 + ((i * 29) % 19) + Math.sin(now / 420 + i * 1.7) * 1.2;
    const a = 0.25 + 0.55 * Math.abs(Math.sin(now / 600 + i * 2.3));
    ctx.fillStyle = `rgba(230,246,252,${a.toFixed(2)})`;
    ctx.fillRect(Math.round(fx), Math.round(fy), 3, 2);
  }
  // Current streaks.
  ctx.strokeStyle = "rgba(210,238,248,.5)";
  ctx.lineWidth = 1.5;
  for (let s = 0; s < 7; s++) {
    const sx = ((s * 97 + now / 11) % 420) - 30;
    const sy = ry - 8 + ((s * 5) % 17);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + 16, sy);
    ctx.stroke();
  }
  ctx.fillStyle = "#e9e2c8";
  ctx.font = "bold 15px serif";
  ctx.textAlign = "center";
  ctx.fillText("楚 河", 88, ry + 5);
  ctx.fillText("漢 界", 272, ry + 5);
}

function board(ctx: Ctx, now: number): void {
  R(ctx, 0, 0, 360, 400, "#4a7c3a");
  for (let i = 0; i < 260; i++) {
    R(ctx, (i * 73) % 360, (i * 131) % 400, 7, 4, i % 3 ? "#558a42" : "#406e33");
  }
  for (let j = 0; j < 40; j++) R(ctx, (j * 97) % 360, (j * 57) % 400, 3, 6, "#679c4e");
  river(ctx, now);
  ctx.strokeStyle = "#2c2418";
  ctx.lineWidth = 2;
  ctx.strokeRect(px(0), py(0), DX * 8, DY * 9);
  for (let f = 1; f < 8; f++) {
    ctx.beginPath();
    ctx.moveTo(px(f), py(0));
    ctx.lineTo(px(f), py(4));
    ctx.moveTo(px(f), py(5));
    ctx.lineTo(px(f), py(9));
    ctx.stroke();
  }
  for (let r = 1; r < 9; r++) {
    ctx.beginPath();
    ctx.moveTo(px(0), py(r));
    ctx.lineTo(px(8), py(r));
    ctx.stroke();
  }
  for (const d of [
    [3, 0, 5, 2],
    [5, 0, 3, 2],
    [3, 7, 5, 9],
    [5, 7, 3, 9],
  ] as [number, number, number, number][]) {
    ctx.beginPath();
    ctx.moveTo(px(d[0]), py(d[1]));
    ctx.lineTo(px(d[2]), py(d[3]));
    ctx.stroke();
  }
  rocks(ctx);
}

function head(ctx: Ctx, c: { m: string; l: string; d: string }, hat: string): void {
  R(ctx, -5, -29, 10, 11, "#f0c297");
  R(ctx, -3, -24, 2, 2, "#201812");
  R(ctx, 2, -24, 2, 2, "#201812");
  R(ctx, -2, -19, 4, 1, "#8a5638");
  if (hat === "crown") {
    R(ctx, -8, -37, 16, 7, "#2c2418");
    R(ctx, -8, -31, 16, 2, "#e8b93e");
    for (let i = -6; i <= 6; i += 4) {
      R(ctx, i, -30, 1, 7, "#e8b93e");
      circ(ctx, i, -22, 1.6, "#e8b93e");
    }
    R(ctx, -4, -18, 8, 7, "#e8e2d4");
  } else if (hat === "wing") {
    R(ctx, -6, -35, 12, 6, "#2c2418");
    R(ctx, -13, -34, 7, 3, "#2c2418");
    R(ctx, 6, -34, 7, 3, "#2c2418");
    R(ctx, -6, -30, 12, 2, "#e8b93e");
  } else if (hat === "helm") {
    R(ctx, -7, -34, 14, 7, c.d);
    R(ctx, -7, -28, 14, 2, "#e8b93e");
    R(ctx, -1, -39, 3, 6, c.l);
  } else {
    R(ctx, -6, -34, 12, 5, c.d);
    R(ctx, -6, -30, 12, 2, "#e8b93e");
  }
}

function robe(ctx: Ctx, c: { m: string; l: string; d: string }, w: number): void {
  R(ctx, -w / 2, -18, w, 17, c.m);
  R(ctx, -w / 2 - 2, -7, w + 4, 6, c.d);
  R(ctx, -w / 2, -13, w, 3, "#e8b93e");
  R(ctx, -2, -18, 4, 17, c.l);
}

function drawPiece(ctx: Ctx, p: ViewPiece, now: number, labels: boolean): void {
  const x = px(p.f);
  const y = py(p.r);
  const c = COL[p.s];
  const bob =
    p.t === "C" || p.t === "R" ? 0 : Math.round(Math.sin(now / 450 + p.f * 1.7 + p.r) * 1);
  ctx.save();
  ctx.translate(x, y + bob);
  if (p.fall) {
    ctx.globalAlpha = Math.max(0, 1 - p.fall * 0.85);
    ctx.rotate(p.fall * 1.35 * (p.s === "blue" ? 1 : -1));
    ctx.translate(0, p.fall * 4);
  }
  if (p.recoil) ctx.translate(0, p.recoil * 3);
  ell(ctx, 0, 4, 15, 5, "rgba(0,0,0,.28)");
  ell(ctx, 0, 2, 14, 5, c.d);
  ell(ctx, 0, 0, 13, 4, c.m);
  const flip = p.s === "blue" ? -1 : 1;
  if (p.t === "K") {
    robe(ctx, c, 24);
    head(ctx, c, "crown");
    R(ctx, -15, -17, 5, 13, c.l);
    R(ctx, 10, -17, 5, 13, c.l);
  } else if (p.t === "A") {
    robe(ctx, c, 20);
    head(ctx, c, "wing");
    ctx.save();
    ctx.rotate(-0.6);
    R(ctx, 9, -26, 3, 17, "#7a4a26");
    R(ctx, 5, -31, 11, 7, "#8a5a30");
    ctx.restore();
  } else if (p.t === "E") {
    robe(ctx, c, 23);
    ell(ctx, -11, -25, 6, 8, "#9aa0a4");
    ell(ctx, 11, -25, 6, 8, "#9aa0a4");
    head(ctx, c, "cap");
    R(ctx, -2, -20, 4, 12, "#9aa0a4");
    R(ctx, -3, -9, 6, 3, "#7c8388");
  } else if (p.t === "P") {
    robe(ctx, c, 18);
    head(ctx, c, "helm");
    R(ctx, 10, -38, 2, 36, "#7a4a26");
    ctx.fillStyle = "#cfd6da";
    ctx.beginPath();
    ctx.moveTo(9, -38);
    ctx.lineTo(14, -38);
    ctx.lineTo(11, -45);
    ctx.closePath();
    ctx.fill();
    R(ctx, -14, -17, 8, 13, c.l);
    R(ctx, -12, -15, 4, 9, "#e8b93e");
  } else if (p.t === "H") {
    ctx.save();
    ctx.scale(flip, 1);
    R(ctx, -13, -15, 25, 10, "#7a4a26");
    R(ctx, 8, -22, 9, 12, "#8a5a30");
    R(ctx, 14, -24, 6, 5, "#7a4a26");
    R(ctx, 6, -25, 5, 7, "#3a2818");
    R(ctx, -11, -6, 4, 8, "#6b3f20");
    R(ctx, 7, -6, 4, 8, "#6b3f20");
    R(ctx, -16, -18, 4, 12, "#3a2818");
    R(ctx, -5, -18, 11, 5, c.m);
    R(ctx, -4, -29, 9, 12, c.m);
    R(ctx, -4, -24, 9, 3, "#e8b93e");
    ctx.restore();
    ctx.save();
    ctx.translate(0, -11);
    head(ctx, c, "helm");
    ctx.restore();
    R(ctx, 11, -40, 2, 30, "#7a4a26");
  } else if (p.t === "R") {
    circ(ctx, -10, -2, 6, "#4a3018");
    circ(ctx, 10, -2, 6, "#4a3018");
    circ(ctx, -10, -2, 2, "#e8b93e");
    circ(ctx, 10, -2, 2, "#e8b93e");
    R(ctx, -13, -17, 26, 14, c.m);
    R(ctx, -13, -17, 26, 3, "#e8b93e");
    R(ctx, -2, -34, 3, 18, "#4a3018");
    ctx.fillStyle = c.l;
    ctx.beginPath();
    ctx.moveTo(1, -34);
    ctx.lineTo(15, -30);
    ctx.lineTo(1, -25);
    ctx.closePath();
    ctx.fill();
    ctx.save();
    ctx.translate(0, 4);
    head(ctx, c, "helm");
    ctx.restore();
  } else if (p.t === "C") {
    circ(ctx, -10, -2, 6, "#4a3018");
    circ(ctx, 10, -2, 6, "#4a3018");
    circ(ctx, -10, -2, 2, "#e8b93e");
    circ(ctx, 10, -2, 2, "#e8b93e");
    R(ctx, -12, -13, 24, 10, c.m);
    R(ctx, -12, -13, 24, 3, "#e8b93e");
    ctx.save();
    ctx.translate(0, -11);
    ctx.rotate(p.s === "red" ? -1.15 : 1.15);
    R(ctx, 0, -4, 24, 8, "#3c4147");
    R(ctx, 17, -5, 5, 10, "#22262b");
    R(ctx, 5, -5, 3, 10, "#e8b93e");
    ctx.restore();
    ctx.save();
    ctx.translate(-9, 7);
    ctx.scale(0.72, 0.72);
    head(ctx, c, "helm");
    ctx.restore();
  }
  ctx.restore();
  if (labels && !p.fall) {
    circ(ctx, x + 11, y + 3, 7.5, "#f2e8ce");
    ctx.strokeStyle = c.d;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x + 11, y + 3, 7.5, 0, 7);
    ctx.stroke();
    ctx.fillStyle = c.d;
    ctx.font = "bold 9px serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(CH[p.s][p.t], x + 11, y + 3.5);
    ctx.textBaseline = "alphabetic";
  }
}

function drawRings(ctx: Ctx, scene: Scene, now: number): void {
  if (!scene.selected) return;
  const pulse = Math.sin(now / 160) * 1.4;
  for (const m of scene.selMoves) {
    const x = px(m.f);
    const y = py(m.r) + 1;
    const rx = 20 + pulse;
    const ry = 11 + pulse * 0.55;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, 7);
    ctx.fillStyle = m.capture ? "rgba(255,70,55,.18)" : "rgba(255,214,80,.18)";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(20,30,16,.65)";
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, 7);
    ctx.lineWidth = 3;
    ctx.strokeStyle = m.capture ? "#ff5a4e" : "#ffe27a";
    ctx.stroke();
  }
}

export function drawScene(ctx: Ctx, scene: Scene, now: number): void {
  const anim = scene.anim;
  const shake =
    anim && anim.kind === "cannon" && anim.t > 0.85 && anim.t < 1.1
      ? Math.round(Math.sin(now / 18) * 2)
      : 0;
  ctx.save();
  ctx.translate(shake, 0);
  board(ctx, now);
  if (scene.lastMove && !anim) {
    circ(ctx, px(scene.lastMove.fromF), py(scene.lastMove.fromR), 4, "rgba(244,197,66,.8)");
  }
  const sorted = [...scene.pieces].sort((a, b) => {
    const af = a.fall ? 0 : 1;
    const bf = b.fall ? 0 : 1;
    return af - bf || a.r - b.r;
  });
  for (const p of sorted) {
    if (p.hop) {
      ctx.save();
      ctx.translate(0, -p.hop);
      drawPiece(ctx, p, now, scene.labels);
      ctx.restore();
    } else {
      drawPiece(ctx, p, now, scene.labels);
    }
  }
  if (scene.selected) {
    ctx.strokeStyle = "#ffe27a";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(px(scene.selected.f), py(scene.selected.r) + 2, 19, 7, 0, 0, 7);
    ctx.stroke();
  }
  // Ellipses last: they sit on top of every piece, so a destination behind
  // another character stays visible and tappable.
  drawRings(ctx, scene, now);
  if (anim && anim.kind === "fight" && anim.t > 0.45 && anim.t < 0.68) {
    ctx.strokeStyle = "#fff3c4";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(px(anim.toF) - 14, py(anim.toR) - 34);
    ctx.lineTo(px(anim.toF) + 14, py(anim.toR) - 6);
    ctx.moveTo(px(anim.toF) + 12, py(anim.toR) - 36);
    ctx.lineTo(px(anim.toF) - 10, py(anim.toR) - 10);
    ctx.stroke();
  }
  if (anim && anim.kind === "cannon" && anim.t > 0.25 && anim.t < 0.85) {
    const k = (anim.t - 0.25) / 0.6;
    const sx = px(anim.fromF) + (anim.moverSide === "red" ? 8 : -8);
    const sy = py(anim.fromR) + (anim.moverSide === "red" ? -30 : 6);
    const ex = px(anim.toF);
    const ey = py(anim.toR) - 16;
    const bx = sx + (ex - sx) * k;
    const by = sy + (ey - sy) * k - Math.sin(k * Math.PI) * 80;
    circ(ctx, bx, by, 5, "#22262b");
    circ(ctx, bx - 2, by - 2, 1.6, "#cfd6da");
    for (let s = 1; s <= 4; s++) {
      const kk = Math.max(0, k - s * 0.04);
      circ(
        ctx,
        sx + (ex - sx) * kk,
        sy + (ey - sy) * kk - Math.sin(kk * Math.PI) * 80,
        3 - s * 0.4,
        "rgba(240,230,210,.45)",
      );
    }
    if (anim.t < 0.42) {
      circ(ctx, sx, sy, 10, "#f4c542");
      circ(ctx, sx, sy, 5, "#fff3c4");
    }
  }
  for (const p of scene.particles) {
    if (p.life <= 0) continue;
    ctx.globalAlpha = Math.max(0, p.life);
    R(ctx, p.x, p.y, 4, 4, p.c);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}
