// Xiangqi rules engine, Chinese notation, opening book and AI.
// Pure logic, no DOM: the UI keeps piece objects for animation, the engine
// works on a flat 90-cell board (index = r*9+f, f 0..8 left-to-right as
// displayed, r 0 = blue back rank, r 9 = red back rank).
// Cell code: signed piece type, +red / -blue. Types: K1 A2 E3 H4 R5 C6 P7.

export type Side = "red" | "blue";
export type PieceType = "K" | "A" | "E" | "H" | "R" | "C" | "P";
export type Level = "novice" | "easy" | "medium" | "hard";

export interface Piece {
  id: number;
  t: PieceType;
  s: Side;
  f: number;
  r: number;
}

export interface Move {
  fromF: number;
  fromR: number;
  toF: number;
  toR: number;
}

export interface Target {
  f: number;
  r: number;
  capture: Piece | null;
}

const TYPE_CODE: Record<PieceType, number> = { K: 1, A: 2, E: 3, H: 4, R: 5, C: 6, P: 7 };
const CODE_TYPE: PieceType[] = ["K", "K", "A", "E", "H", "R", "C", "P"];

export const CH: Record<Side, Record<PieceType, string>> = {
  blue: { K: "將", A: "士", E: "象", H: "馬", R: "車", C: "炮", P: "卒" },
  red: { K: "帥", A: "仕", E: "相", H: "傌", R: "俥", C: "炮", P: "兵" },
};

export function other(side: Side): Side {
  return side === "red" ? "blue" : "red";
}

let nextId = 1;
export function initialPieces(): Piece[] {
  const p: Piece[] = [];
  const back: PieceType[] = ["R", "H", "E", "A", "K", "A", "E", "H", "R"];
  back.forEach((t, i) => {
    p.push({ id: nextId++, t, s: "blue", f: i, r: 0 });
    p.push({ id: nextId++, t, s: "red", f: i, r: 9 });
  });
  for (const f of [1, 7]) {
    p.push({ id: nextId++, t: "C", s: "blue", f, r: 2 });
    p.push({ id: nextId++, t: "C", s: "red", f, r: 7 });
  }
  for (const f of [0, 2, 4, 6, 8]) {
    p.push({ id: nextId++, t: "P", s: "blue", f, r: 3 });
    p.push({ id: nextId++, t: "P", s: "red", f, r: 6 });
  }
  return p;
}

export function boardFromPieces(pieces: Piece[]): Int8Array {
  const b = new Int8Array(90);
  for (const p of pieces) {
    b[p.r * 9 + p.f] = TYPE_CODE[p.t] * (p.s === "red" ? 1 : -1);
  }
  return b;
}

function inPalace(side: Side, f: number, r: number): boolean {
  return f >= 3 && f <= 5 && (side === "blue" ? r <= 2 : r >= 7);
}

// Pseudo-legal targets for the piece on (f,r): movement rules only,
// including the flying-generals capture. Own-general safety is checked
// separately in legalTargets / move generation.
function pseudoTargets(b: Int8Array, f: number, r: number, out: number[]): void {
  const code = b[r * 9 + f] ?? 0;
  if (code === 0) return;
  const side: Side = code > 0 ? "red" : "blue";
  const t = CODE_TYPE[Math.abs(code)] ?? "P";
  const add = (tf: number, tr: number) => {
    if (tf < 0 || tf > 8 || tr < 0 || tr > 9) return;
    const q = b[tr * 9 + tf] ?? 0;
    if (q === 0 || (q > 0) !== (code > 0)) out.push(tr * 9 + tf);
  };
  const dirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  if (t === "R" || t === "C") {
    for (const [df, dr] of dirs) {
      let screens = 0;
      for (let i = 1; i < 10; i++) {
        const tf = f + df * i;
        const tr = r + dr * i;
        if (tf < 0 || tf > 8 || tr < 0 || tr > 9) break;
        const q = b[tr * 9 + tf] ?? 0;
        if (t === "R") {
          if (q === 0) add(tf, tr);
          else {
            if ((q > 0) !== (code > 0)) add(tf, tr);
            break;
          }
        } else {
          if (q === 0) {
            if (screens === 0) add(tf, tr);
          } else if (screens === 0) screens = 1;
          else {
            if ((q > 0) !== (code > 0)) add(tf, tr);
            break;
          }
        }
      }
    }
  } else if (t === "H") {
    const offs: [number, number, number, number][] = [
      [1, 2, 0, 1],
      [-1, 2, 0, 1],
      [1, -2, 0, -1],
      [-1, -2, 0, -1],
      [2, 1, 1, 0],
      [2, -1, 1, 0],
      [-2, 1, -1, 0],
      [-2, -1, -1, 0],
    ];
    for (const [df, dr, lf, lr] of offs) {
      // Hobbling the horse's leg: the orthogonally adjacent point must be empty.
      if ((b[(r + lr) * 9 + (f + lf)] ?? 0) === 0) add(f + df, r + dr);
    }
  } else if (t === "E") {
    for (const [df, dr] of [
      [2, 2],
      [2, -2],
      [-2, 2],
      [-2, -2],
    ] as [number, number][]) {
      const tf = f + df;
      const tr = r + dr;
      if (side === "red" && tr < 5) continue; // elephants never cross the river
      if (side === "blue" && tr > 4) continue;
      // Blocking the elephant's eye: the diagonal midpoint must be empty.
      if ((b[(r + dr / 2) * 9 + (f + df / 2)] ?? 0) === 0) add(tf, tr);
    }
  } else if (t === "A") {
    for (const [df, dr] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as [number, number][]) {
      if (inPalace(side, f + df, r + dr)) add(f + df, r + dr);
    }
  } else if (t === "K") {
    for (const [df, dr] of dirs) {
      if (inPalace(side, f + df, r + dr)) add(f + df, r + dr);
    }
    // Flying generals: the two generals may not face each other on an open file.
    const step = side === "red" ? -1 : 1;
    for (let tr = r + step; tr >= 0 && tr <= 9; tr += step) {
      const q = b[tr * 9 + f] ?? 0;
      if (q !== 0) {
        if (Math.abs(q) === 1 && (q > 0) !== (code > 0)) add(f, tr);
        break;
      }
    }
  } else {
    const fwd = side === "red" ? -1 : 1;
    add(f, r + fwd);
    const crossed = side === "red" ? r <= 4 : r >= 5;
    if (crossed) {
      add(f - 1, r);
      add(f + 1, r);
    }
  }
}

export function isInCheck(b: Int8Array, side: Side): boolean {
  let kf = -1;
  let kr = -1;
  const kCode = side === "red" ? 1 : -1;
  for (let i = 0; i < 90; i++) {
    if (b[i] === kCode) {
      kf = i % 9;
      kr = (i / 9) | 0;
      break;
    }
  }
  if (kf < 0) return true;
  const targets: number[] = [];
  for (let i = 0; i < 90; i++) {
    const q = b[i] ?? 0;
    if (q !== 0 && (q > 0) !== (side === "red")) {
      targets.length = 0;
      pseudoTargets(b, i % 9, (i / 9) | 0, targets);
      if (targets.includes(kr * 9 + kf)) return true;
    }
  }
  return false;
}

// Fully legal targets for one piece: pseudo-legal minus moves that leave
// the own general in check (including facing generals).
export function legalTargets(pieces: Piece[], piece: Piece): Target[] {
  const b = boardFromPieces(pieces);
  const from = piece.r * 9 + piece.f;
  const pseudo: number[] = [];
  pseudoTargets(b, piece.f, piece.r, pseudo);
  const out: Target[] = [];
  for (const to of pseudo) {
    const captured = b[to] ?? 0;
    b[to] = b[from] ?? 0;
    b[from] = 0;
    const ok = !isInCheck(b, piece.s);
    b[from] = b[to] ?? 0;
    b[to] = captured;
    if (ok) {
      const tf = to % 9;
      const tr = (to / 9) | 0;
      out.push({
        f: tf,
        r: tr,
        capture: pieces.find((q) => q.f === tf && q.r === tr) ?? null,
      });
    }
  }
  return out;
}

// Packed moves for search: from*90+to.
function genLegalPacked(b: Int8Array, side: Side): number[] {
  const moves: number[] = [];
  const pseudo: number[] = [];
  for (let from = 0; from < 90; from++) {
    const q = b[from] ?? 0;
    if (q === 0 || (q > 0) !== (side === "red")) continue;
    pseudo.length = 0;
    pseudoTargets(b, from % 9, (from / 9) | 0, pseudo);
    for (const to of pseudo) {
      const captured = b[to] ?? 0;
      if (Math.abs(captured) === 1) continue; // never actually capture the general
      b[to] = q;
      b[from] = 0;
      const ok = !isInCheck(b, side);
      b[from] = q;
      b[to] = captured;
      if (ok) moves.push(from * 90 + to);
    }
  }
  return moves;
}

export function allLegalMoves(pieces: Piece[], side: Side): Move[] {
  return genLegalPacked(boardFromPieces(pieces), side).map(unpack);
}

function unpack(m: number): Move {
  const from = (m / 90) | 0;
  const to = m % 90;
  return { fromF: from % 9, fromR: (from / 9) | 0, toF: to % 9, toR: (to / 9) | 0 };
}

export interface GameStatus {
  over: boolean;
  check: boolean;
  winner: Side | null;
}

// Status for the side to move: no legal moves loses, whether checkmated
// (in check) or stalemated (困斃, also a loss in xiangqi).
export function gameStatus(pieces: Piece[], sideToMove: Side): GameStatus {
  const b = boardFromPieces(pieces);
  const check = isInCheck(b, sideToMove);
  const hasMove = genLegalPacked(b, sideToMove).length > 0;
  return {
    over: !hasMove,
    check,
    winner: hasMove ? null : other(sideToMove),
  };
}

// ---------- Chinese notation (炮二平五) ----------

const CN_NUM = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"];

function fileNumber(side: Side, f: number): number {
  // Files are numbered from each player's own right-hand side.
  return side === "red" ? 9 - f : f + 1;
}

function numeral(side: Side, n: number): string {
  return side === "red" ? (CN_NUM[n] ?? String(n)) : String(n);
}

export function notationFor(pieces: Piece[], move: Move): string {
  const piece = pieces.find((p) => p.f === move.fromF && p.r === move.fromR);
  if (!piece) return "";
  const side = piece.s;
  const name = CH[side][piece.t];
  // Two or more identical pieces on the same file: 前/中/後 replaces the
  // file number (front = closer to the opponent).
  const sameFile = pieces
    .filter((p) => p.s === side && p.t === piece.t && p.f === piece.f)
    .sort((a, b2) => (side === "red" ? a.r - b2.r : b2.r - a.r));
  let head: string;
  if (sameFile.length > 1) {
    const idx = sameFile.findIndex((p) => p.id === piece.id);
    const tag = idx === 0 ? "前" : idx === sameFile.length - 1 ? "後" : "中";
    head = tag + name;
  } else {
    head = name + numeral(side, fileNumber(side, piece.f));
  }
  let dir: string;
  if (move.toR === move.fromR) dir = "平";
  else if (side === "red" ? move.toR < move.fromR : move.toR > move.fromR) dir = "進";
  else dir = "退";
  let tail: string;
  if (dir === "平" || piece.t === "H" || piece.t === "E" || piece.t === "A") {
    tail = numeral(side, fileNumber(side, move.toF));
  } else {
    tail = numeral(side, Math.abs(move.toR - move.fromR));
  }
  return head + dir + tail;
}

// ---------- Opening book ----------
// Traditional opening lines, encoded by hand as coordinate moves
// [fromF, fromR, toF, toR]. Every step is validated against the rules
// engine in tests before delivery.

type PackedLine = [number, number, number, number][];

export interface Opening {
  name: string;
  moves: Move[];
}

function line(name: string, raw: PackedLine): Opening {
  return {
    name,
    moves: raw.map(([fromF, fromR, toF, toR]) => ({ fromF, fromR, toF, toR })),
  };
}

export const OPENINGS: Opening[] = [
  line("中炮對屏風馬", [
    [7, 7, 4, 7], [7, 0, 6, 2], [7, 9, 6, 7], [1, 0, 2, 2],
    [8, 9, 7, 9], [8, 0, 7, 0], [7, 9, 7, 3], [6, 3, 6, 4],
    [1, 7, 3, 7], [7, 2, 8, 2], [1, 9, 2, 7], [0, 0, 1, 0],
    [0, 9, 1, 9], [2, 0, 4, 2], [6, 6, 6, 5], [3, 0, 4, 1],
  ]),
  line("順炮", [
    [7, 7, 4, 7], [7, 2, 4, 2], [7, 9, 6, 7], [7, 0, 6, 2],
    [8, 9, 7, 9], [8, 0, 7, 0], [7, 9, 7, 3], [1, 0, 2, 2],
    [7, 3, 6, 3], [4, 2, 3, 2], [1, 9, 2, 7], [2, 0, 4, 2],
    [0, 9, 1, 9], [3, 0, 4, 1], [6, 6, 6, 5], [7, 0, 7, 4],
  ]),
  line("列炮", [
    [7, 7, 4, 7], [1, 2, 4, 2], [7, 9, 6, 7], [1, 0, 2, 2],
    [8, 9, 7, 9], [0, 0, 1, 0], [7, 9, 7, 3], [7, 0, 6, 2],
    [1, 7, 3, 7], [6, 3, 6, 4], [1, 9, 2, 7], [8, 0, 7, 0],
    [0, 9, 1, 9], [3, 0, 4, 1], [6, 6, 6, 5], [6, 2, 5, 4],
  ]),
  line("飛相局", [
    [6, 9, 4, 7], [7, 2, 4, 2], [7, 9, 6, 7], [7, 0, 6, 2],
    [8, 9, 7, 9], [8, 0, 7, 0], [1, 7, 3, 7], [1, 0, 2, 2],
    [1, 9, 2, 7], [0, 0, 1, 0], [0, 9, 1, 9], [3, 0, 4, 1],
    [2, 6, 2, 5], [2, 3, 2, 4], [5, 9, 4, 8], [2, 2, 3, 4],
  ]),
  line("起馬局", [
    [7, 9, 6, 7], [6, 3, 6, 4], [1, 7, 3, 7], [7, 0, 6, 2],
    [1, 9, 2, 7], [8, 0, 7, 0], [0, 9, 1, 9], [1, 2, 3, 2],
    [1, 9, 1, 5], [1, 0, 2, 2], [7, 7, 7, 5], [2, 0, 4, 2],
    [6, 6, 6, 5], [3, 0, 4, 1],
  ]),
  line("仙人指路", [
    [2, 6, 2, 5], [7, 2, 4, 2], [1, 9, 2, 7], [7, 0, 6, 2],
    [6, 9, 4, 7], [8, 0, 7, 0], [7, 9, 6, 7], [1, 0, 2, 2],
    [8, 9, 7, 9], [0, 0, 1, 0], [0, 9, 1, 9], [3, 0, 4, 1],
    [6, 6, 6, 5], [6, 3, 6, 4],
  ]),
];

function sameMove(a: Move, b: Move): boolean {
  return a.fromF === b.fromF && a.fromR === b.fromR && a.toF === b.toF && a.toR === b.toR;
}

// Name of the opening line the played history still matches, if any.
export function openingName(history: Move[]): string | null {
  if (history.length === 0) return null;
  let best: string | null = null;
  let bestLen = 0;
  for (const op of OPENINGS) {
    const n = Math.min(history.length, op.moves.length);
    let match = true;
    for (let i = 0; i < n; i++) {
      const h = history[i];
      const m = op.moves[i];
      if (!h || !m || !sameMove(h, m)) {
        match = false;
        break;
      }
    }
    if (match && history.length <= op.moves.length && n > bestLen) {
      best = op.name;
      bestLen = n;
    }
  }
  return best;
}

function bookMove(history: Move[], level: Level): Move | null {
  // How many blue book moves each level is willing to play before it
  // leaves the book and searches (novice also deviates at random).
  const maxBookMoves: Record<Level, number> = { novice: 2, easy: 4, medium: 7, hard: 99 };
  const deviateChance: Record<Level, number> = { novice: 0.55, easy: 0.2, medium: 0, hard: 0 };
  const blueMovesPlayed = Math.floor(history.length / 2);
  if (blueMovesPlayed >= maxBookMoves[level]) return null;
  if (Math.random() < deviateChance[level]) return null;
  const candidates: Move[] = [];
  for (const op of OPENINGS) {
    if (history.length >= op.moves.length) continue;
    let match = true;
    for (let i = 0; i < history.length; i++) {
      const h = history[i];
      const m = op.moves[i];
      if (!h || !m || !sameMove(h, m)) {
        match = false;
        break;
      }
    }
    if (match) {
      const next = op.moves[history.length];
      if (next) candidates.push(next);
    }
  }
  if (candidates.length === 0) return null;
  return candidates[(Math.random() * candidates.length) | 0] ?? null;
}

// ---------- Evaluation & search ----------

const VALUE = [0, 100000, 120, 120, 285, 600, 300, 60];

function positional(code: number, f: number, r: number): number {
  const t = Math.abs(code);
  const red = code > 0;
  const adv = red ? 9 - r : r; // advancement toward the opponent
  const center = 4 - Math.abs(f - 4);
  switch (t) {
    case 7: {
      const crossed = red ? r <= 4 : r >= 5;
      return crossed ? 70 + adv * 6 + center * 5 : adv * 2;
    }
    case 4:
      return center * 6 + adv * 2;
    case 6:
      return center * 5 + (adv >= 5 ? 12 : 0);
    case 5:
      return center * 3 + adv;
    case 2:
    case 3:
      return 6;
    default:
      return 0;
  }
}

// Static evaluation from red's perspective.
function evaluate(b: Int8Array): number {
  let score = 0;
  for (let i = 0; i < 90; i++) {
    const q = b[i] ?? 0;
    if (q === 0) continue;
    const v = (VALUE[Math.abs(q)] ?? 0) + positional(q, i % 9, (i / 9) | 0);
    score += q > 0 ? v : -v;
  }
  return score;
}

const MATE = 90000;

interface SearchState {
  nodes: number;
  deadline: number;
  aborted: boolean;
}

function orderMoves(b: Int8Array, moves: number[]): void {
  moves.sort((a, c) => captureScore(b, c) - captureScore(b, a));
}

function captureScore(b: Int8Array, m: number): number {
  const victim = Math.abs(b[m % 90] ?? 0);
  if (victim === 0) return 0;
  const attacker = Math.abs(b[(m / 90) | 0] ?? 0);
  return (VALUE[victim] ?? 0) * 10 - (VALUE[attacker] ?? 0) / 10;
}

function negamax(
  b: Int8Array,
  side: Side,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  st: SearchState,
): number {
  if ((++st.nodes & 2047) === 0 && performance.now() > st.deadline) {
    st.aborted = true;
    return 0;
  }
  if (depth === 0) {
    const e = evaluate(b);
    return side === "red" ? e : -e;
  }
  const moves = genLegalPacked(b, side);
  if (moves.length === 0) return -MATE + ply; // checkmate or stalemate: side to move loses
  orderMoves(b, moves);
  let best = -Infinity;
  for (const m of moves) {
    const from = (m / 90) | 0;
    const to = m % 90;
    const captured = b[to] ?? 0;
    b[to] = b[from] ?? 0;
    b[from] = 0;
    const score = -negamax(b, other(side), depth - 1, -beta, -alpha, ply + 1, st);
    b[from] = b[to] ?? 0;
    b[to] = captured;
    if (st.aborted) return 0;
    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

// Score every legal move at the given depth (iterative deepening under a
// time budget so the hard level never freezes the page).
function scoreMoves(
  b: Int8Array,
  side: Side,
  maxDepth: number,
  budgetMs: number,
): { move: number; score: number }[] {
  const rootMoves = genLegalPacked(b, side);
  orderMoves(b, rootMoves);
  let scored = rootMoves.map((move) => ({ move, score: 0 }));
  const deadline = performance.now() + budgetMs;
  for (let depth = 1; depth <= maxDepth; depth++) {
    const st: SearchState = { nodes: 0, deadline, aborted: false };
    const next: { move: number; score: number }[] = [];
    let alpha = -Infinity;
    // Search in previous iteration's best-first order for better pruning.
    const ordered = [...scored].sort((a, c) => c.score - a.score);
    for (const { move } of ordered) {
      const from = (move / 90) | 0;
      const to = move % 90;
      const captured = b[to] ?? 0;
      b[to] = b[from] ?? 0;
      b[from] = 0;
      // Full window at the root so every move gets an exact score; the
      // noise/slip models below rely on scores being comparable.
      const score = -negamax(b, other(side), depth - 1, -Infinity, Infinity, 1, st);
      b[from] = b[to] ?? 0;
      b[to] = captured;
      if (st.aborted) break;
      next.push({ move, score });
      if (score > alpha) alpha = score;
    }
    if (st.aborted || next.length < rootMoves.length) break;
    scored = next;
    if (performance.now() > deadline) break;
  }
  return scored.sort((a, c) => c.score - a.score);
}

function pickWeighted<T>(items: T[], weights: number[]): T | null {
  let total = 0;
  for (const w of weights) total += w;
  let roll = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    roll -= weights[i] ?? 0;
    if (roll <= 0) return items[i] ?? null;
  }
  return items[items.length - 1] ?? null;
}

// Choose the AI move for `side`. Levels differ in search depth AND in how
// often/how badly they blunder, so the low levels are genuinely weak:
// novice looks one ply, grabs captures greedily and often just plays a
// random move; easy looks two plies with occasional slips; medium is a
// clean depth-3 alpha-beta; hard depth 4 under a time budget.
export function chooseAiMove(
  pieces: Piece[],
  side: Side,
  level: Level,
  history: Move[],
): Move | null {
  const b = boardFromPieces(pieces);
  const legal = genLegalPacked(b, side);
  if (legal.length === 0) return null;

  const book = bookMove(history, level);
  if (book) {
    const packed = (book.fromR * 9 + book.fromF) * 90 + (book.toR * 9 + book.toF);
    if (legal.includes(packed)) return book;
  }

  if (level === "novice") {
    // Frequently just plays something, biased toward captures.
    if (Math.random() < 0.35) {
      const weights = legal.map((m) => ((b[m % 90] ?? 0) !== 0 ? 4 : 1));
      const m = pickWeighted(legal, weights);
      if (m !== null) return unpack(m);
    }
    // One-ply greed: immediate material, captures overvalued, big noise.
    // It does not see recaptures, mate threats or hanging pieces.
    let best: number | null = null;
    let bestScore = -Infinity;
    for (const m of legal) {
      const from = (m / 90) | 0;
      const to = m % 90;
      const captured = b[to] ?? 0;
      b[to] = b[from] ?? 0;
      b[from] = 0;
      const e = evaluate(b);
      b[from] = b[to] ?? 0;
      b[to] = captured;
      let score = side === "red" ? e : -e;
      if (captured !== 0) score += (VALUE[Math.abs(captured)] ?? 0) * 0.7;
      score += (Math.random() * 2 - 1) * 240;
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best === null ? null : unpack(best);
  }

  const config: Record<Exclude<Level, "novice">, { depth: number; budget: number; noise: number; slipChance: number; slipPool: number }> = {
    easy: { depth: 2, budget: 400, noise: 60, slipChance: 0.15, slipPool: 4 },
    medium: { depth: 3, budget: 900, noise: 6, slipChance: 0, slipPool: 1 },
    hard: { depth: 4, budget: 1200, noise: 0, slipChance: 0, slipPool: 1 },
  };
  const cfg = config[level];
  const scored = scoreMoves(b, side, cfg.depth, cfg.budget);
  if (scored.length === 0) return null;
  if (cfg.slipChance > 0 && Math.random() < cfg.slipChance && scored.length > 1) {
    const pool = scored.slice(0, Math.min(cfg.slipPool, scored.length));
    const pick = pool[(Math.random() * pool.length) | 0];
    if (pick) return unpack(pick.move);
  }
  let best = scored[0];
  let bestScore = -Infinity;
  for (const s of scored) {
    const noisy = s.score + (cfg.noise > 0 ? (Math.random() * 2 - 1) * cfg.noise : Math.random() * 0.5);
    if (noisy > bestScore) {
      bestScore = noisy;
      best = s;
    }
  }
  return best ? unpack(best.move) : null;
}
