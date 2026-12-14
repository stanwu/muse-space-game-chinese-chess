// Procedural realistic wood texture, generated once on a low-resolution
// canvas (230px wide) and upscaled with image-rendering: pixelated, so
// the grain keeps the same pixel-art granularity as the board texture.
// Horizontal planks, sine-warped flowing grain (coarse + fine layers),
// hash-noise fibre speckle, elliptical knot rings with dark cores,
// dark seams with a lit top edge per plank. No vertical butt joints:
// planks run the full tile width so the background has no vertical
// lines anywhere, only the horizontal plank seams.

const TEX_W = 230;
const PLANK_H = 56;
const PLANKS = 10;
const TEX_H = PLANK_H * PLANKS;

// Five-stop wood palette, deep brown to pale wood.
const PALETTE: [number, number, number][] = [
  [74, 44, 20],
  [110, 66, 32],
  [150, 98, 52],
  [185, 134, 80],
  [214, 168, 108],
];

// Knots: centre x/y in texture pixels, radii rx/ry.
const KNOTS: [number, number, number, number][] = [
  [42, 86, 12, 7],
  [176, 142, 10, 6],
  [98, 254, 13, 8],
  [206, 320, 9, 6],
  [54, 404, 11, 7],
  [152, 488, 12, 7],
  [118, 30, 9, 5],
];

function hash(x: number, y: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function paletteAt(t: number): [number, number, number] {
  const c = Math.max(0, Math.min(1, t)) * (PALETTE.length - 1);
  const i = Math.min(PALETTE.length - 2, Math.floor(c));
  const f = c - i;
  const a = PALETTE[i] ?? PALETTE[0] ?? [74, 44, 20];
  const b = PALETTE[i + 1] ?? a;
  return [
    a[0] + (b[0] - a[0]) * f,
    a[1] + (b[1] - a[1]) * f,
    a[2] + (b[2] - a[2]) * f,
  ];
}

let cached: string | null = null;

export function woodTextureUrl(): string {
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(TEX_W, TEX_H);
  const data = img.data;
  const TAU = Math.PI * 2;

  for (let y = 0; y < TEX_H; y++) {
    const plank = Math.floor(y / PLANK_H);
    const py = y % PLANK_H;
    // Each plank gets its own tone.
    const plankTone = (hash(plank, 7) - 0.5) * 0.16;
    for (let x = 0; x < TEX_W; x++) {
      // Grain lines bend and flow: warp is periodic in x (whole cycles
      // across the texture width) so the tile repeats seamlessly.
      const warp =
        3.4 * Math.sin((TAU * 2 * x) / TEX_W + plank * 1.7) +
        1.7 * Math.sin((TAU * 5 * x) / TEX_W + plank * 0.6 + py * 0.03) +
        0.8 * Math.sin((TAU * 11 * x) / TEX_W + plank * 2.9);
      const g = py + warp;

      // Coarse growth bands plus a fine grain layer; sharpened sines
      // give thin dark lines instead of even stripes.
      const coarse = Math.pow(0.5 + 0.5 * Math.sin(g * 0.52 + plank * 2.3), 1.6);
      const fine = Math.pow(
        0.5 + 0.5 * Math.sin(g * 2.05 + Math.sin((TAU * 3 * x) / TEX_W) * 1.4),
        3,
      );
      // Fibre speckle: per-pixel noise plus short horizontal streaks.
      const speckle = (hash(x, y) - 0.5) * 0.09;
      const streak = (hash(Math.floor(x / 7), y * 3 + plank) - 0.5) * 0.07;

      let t = 0.52 + plankTone + (coarse - 0.42) * 0.42 - fine * 0.16 + speckle + streak;

      // Knots: elliptical annual rings around a dark core.
      for (const [kx, ky, rx, ry] of KNOTS) {
        const dx = (x - kx) / rx;
        const dy = (y - ky) / ry;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < 2.7) {
          const fall = 1 - d / 2.7;
          const ring = 0.5 + 0.5 * Math.sin(d * 10.5 + 0.6);
          t -= fall * (0.1 + ring * 0.24);
          if (d < 0.5) t = Math.min(t, 0.05 + d * 0.35);
        }
      }

      let [r, gg, b] = paletteAt(t);

      // Plank seam: dark gap, lit top edge, shaded bottom edge.
      if (py === 0 || py === PLANK_H - 1) {
        r *= 0.4; gg *= 0.4; b *= 0.4;
      } else if (py === 1) {
        r = Math.min(255, r * 1.22); gg = Math.min(255, gg * 1.22); b = Math.min(255, b * 1.22);
      } else if (py === PLANK_H - 2) {
        r *= 0.78; gg *= 0.78; b *= 0.78;
      }

      const o = (y * TEX_W + x) * 4;
      data[o] = r;
      data[o + 1] = gg;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  cached = canvas.toDataURL("image/png");
  return cached;
}
