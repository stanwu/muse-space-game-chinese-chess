import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { OneScreen } from "@hatch/space-sdk/client";
import { api } from "./api";
import {
CH,
chooseAiMove,
gameStatus,
initialPieces,
legalTargets,
notationFor,
other,
type Level,
type Move,
type Piece,
type Side,
type Target,
} from "./engine";
import {
BOARD_H,
BOARD_W,
drawScene,
px,
py,
type Particle,
type ViewPiece,
} from "./render";
import { GameAudio } from "./audio";
import { woodTextureUrl } from "./wood";

type Mode = "ai" | "2p";
type LastMove = { fromF: number; fromR: number; toF: number; toR: number };

interface Snapshot {
  pieces: Piece[];
  turn: Side;
  lastMove: LastMove | null;
}

interface HistoryEntry {
  move: Move;
  notation: string;
}

interface Anim {
  p: ViewPiece;
  captured: ViewPiece | null;
  fromF: number;
  fromR: number;
  toF: number;
  toR: number;
  t0: number;
  t: number;
  done: Record<string, boolean>;
  kind: "move" | "fight" | "cannon";
  dur: number;
}

interface Game {
  pieces: ViewPiece[];
  turn: Side;
  selected: ViewPiece | null;
  selMoves: Target[];
  undo: Snapshot[];
  history: HistoryEntry[];
  lastMove: LastMove | null;
  gameOver: boolean;
  result: string | null;
  anim: Anim | null;
  particles: Particle[];
  thinking: boolean;
  aiToken: number;
  mode: Mode;
  level: Level;
  music: boolean;
  sfx: boolean;
  labels: boolean;
  animOn: boolean;
  recordOn: boolean;
  ready: boolean;
  // Set when the saved game was already finished (or invalid) on load and
  // a fresh board was substituted, so the UI can say so and overwrite
  // the stale save.
  autoReset: boolean;
}

function freshGame(): Game {
  return {
    pieces: initialPieces(),
    turn: "red",
    selected: null,
    selMoves: [],
    undo: [],
    history: [],
    lastMove: null,
    gameOver: false,
    result: null,
    anim: null,
    particles: [],
    thinking: false,
    aiToken: 0,
    mode: "ai",
    level: "novice",
    music: false,
    sfx: true,
    labels: true,
    animOn: true,
    recordOn: true,
    ready: false,
    autoReset: false,
  };
}

function plainPieces(pieces: Piece[]): Piece[] {
  return pieces.map((p, i) => ({
    id: i + 1,
    t: p.t,
    s: p.s,
    f: Math.round(p.f),
    r: Math.round(p.r),
  }));
}

function serialize(g: Game): string {
  // Mid-animation, save the pre-move position so a reopen never lands on
  // fractional coordinates or a half-finished capture.
  const pre = g.anim ? g.undo[g.undo.length - 1] : undefined;
  const pieces = pre ? pre.pieces : g.pieces;
  const turn = pre ? pre.turn : g.turn;
  const lastMove = pre ? pre.lastMove : g.lastMove;
  const history = pre ? g.history.slice(0, -1) : g.history;
  const undo = pre ? g.undo.slice(0, -1) : g.undo;
  return JSON.stringify({
    v: 1,
    pieces: plainPieces(pieces),
    turn,
    lastMove,
    undo: undo.slice(-80).map((s) => ({
      pieces: plainPieces(s.pieces),
      turn: s.turn,
      lastMove: s.lastMove,
    })),
    history,
    mode: g.mode,
    level: g.level,
    music: g.music,
    sfx: g.sfx,
    labels: g.labels,
    animOn: g.animOn,
    recordOn: g.recordOn,
    gameOver: g.gameOver,
    result: g.result,
  });
}

function isPieceArray(v: unknown): v is Piece[] {
  return (
    Array.isArray(v) &&
    v.length >= 2 &&
    v.length <= 32 &&
    v.every(
      (p) =>
        typeof p === "object" &&
        p !== null &&
        ["K", "A", "E", "H", "R", "C", "P"].includes((p as Piece).t) &&
        ((p as Piece).s === "red" || (p as Piece).s === "blue") &&
        Number.isInteger((p as Piece).f) &&
        (p as Piece).f >= 0 &&
        (p as Piece).f <= 8 &&
        Number.isInteger((p as Piece).r) &&
        (p as Piece).r >= 0 &&
        (p as Piece).r <= 9,
    )
  );
}

function restore(g: Game, raw: string | null): void {
  if (!raw) return;
  try {
    const s = JSON.parse(raw) as Record<string, unknown>;
    if (!isPieceArray(s.pieces)) return;
    g.pieces = plainPieces(s.pieces);
    g.turn = s.turn === "blue" ? "blue" : "red";
    g.lastMove = (s.lastMove as LastMove | null) ?? null;
    g.undo = Array.isArray(s.undo)
      ? (s.undo as Snapshot[])
          .filter((snap) => snap && isPieceArray(snap.pieces))
          .map((snap) => ({
            pieces: plainPieces(snap.pieces),
            turn: snap.turn === "blue" ? "blue" : "red",
            lastMove: snap.lastMove ?? null,
          }))
      : [];
    g.history = Array.isArray(s.history)
      ? (s.history as HistoryEntry[]).filter(
          (h) => h && h.move && typeof h.notation === "string",
        )
      : [];
    g.mode = s.mode === "2p" ? "2p" : "ai";
    g.level = (["novice", "easy", "medium", "hard"] as Level[]).includes(s.level as Level)
      ? (s.level as Level)
      : "novice";
    g.music = s.music === true;
    g.sfx = s.sfx !== false;
    g.labels = s.labels !== false;
    g.animOn = s.animOn !== false;
    g.recordOn = s.recordOn !== false;
    g.gameOver = s.gameOver === true;
    g.result = typeof s.result === "string" ? s.result : null;
    // A finished game must never come back as a dead board: the WIN
    // overlay belongs to the moment of winning, not to every reopen.
    // If the save is a finished, terminal or structurally invalid
    // position, start a fresh game instead, keeping mode, level and
    // settings. The caller overwrites the stale save.
    const redKings = g.pieces.filter((p) => p.t === "K" && p.s === "red").length;
    const blueKings = g.pieces.filter((p) => p.t === "K" && p.s === "blue").length;
    const squares = new Set(g.pieces.map((p) => p.r * 9 + p.f));
    const structurallyValid =
      redKings === 1 && blueKings === 1 && squares.size === g.pieces.length;
    const terminal =
      structurallyValid && gameStatus(g.pieces, g.turn).over;
    if (g.gameOver || !structurallyValid || terminal) {
      g.pieces = initialPieces();
      g.turn = "red";
      g.selected = null;
      g.selMoves = [];
      g.undo = [];
      g.history = [];
      g.lastMove = null;
      g.gameOver = false;
      g.result = null;
      g.autoReset = true;
    }
  } catch {
    /* corrupted save: start fresh */
  }
}

const LEVEL_LABEL: Record<Level, string> = {
  novice: "NOVICE",
  easy: "EASY",
  medium: "MEDIUM",
  hard: "HARD",
};

function sideName(s: Side): string {
  return s === "red" ? "RED" : "BLUE";
}

// Confetti/star burst for the WIN overlay — deterministic spread so the
// burst looks the same every win.
const WIN_PARTICLES = Array.from({ length: 34 }, (_, i) => {
  const angle = (i / 34) * Math.PI * 2 + (i % 5) * 0.13;
  const dist = 84 + ((i * 37) % 96);
  return {
    dx: Math.round(Math.cos(angle) * dist),
    dy: Math.round(Math.sin(angle) * dist * 0.78 - 26),
    rot: (i * 47) % 360,
    delay: (i % 7) * 0.045,
    star: i % 3 === 0,
    color: ["#ffd23f", "#e0453a", "#ffffff", "#7ec850", "#f4a259"][i % 5] ?? "#ffd23f",
  };
});

export function App() {
  const gameRef = useRef<Game>(freshGame());
  const audioRef = useRef<GameAudio>(new GameAudio());
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedRef = useRef(false);

  const [status, setStatus] = useState("LOADING...");
  const [mode, setMode] = useState<Mode>("ai");
  const [level, setLevel] = useState<Level>("novice");
  const [music, setMusic] = useState(false);
  const [sfx, setSfx] = useState(true);
  const [labels, setLabels] = useState(true);
  const [animOn, setAnimOn] = useState(true);
  const [canUndo, setCanUndo] = useState(false);
  const [winSide, setWinSide] = useState<Side | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [boardSize, setBoardSize] = useState(() => {
    const w = Math.min(540, Math.max(280, window.innerWidth - 16));
    return { w, h: (w * BOARD_H) / BOARD_W };
  });

  const save = useMutation({
    mutationFn: (state: string) => api.saveGame({ state }),
    onSuccess: () => setSaveError(false),
    onError: () => setSaveError(true),
  });
  const saveMutate = save.mutate;

  const scheduleSave = () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveMutate(serialize(gameRef.current));
    }, 250);
  };

  const syncUi = (nextStatus?: string) => {
    const g = gameRef.current;
    if (nextStatus !== undefined) setStatus(nextStatus);
    setMode(g.mode);
    setLevel(g.level);
    setMusic(g.music);
    setSfx(g.sfx);
    setLabels(g.labels);
    setAnimOn(g.animOn);
    setCanUndo(g.undo.length > 0 && !g.anim && !g.thinking);
  };

  const turnStatus = (): string => {
    const g = gameRef.current;
    if (g.gameOver && g.result) return g.result;
    return `${sideName(g.turn)} TO MOVE - TAP A PIECE`;
  };

  // ---- move execution ----
  const finishMove = () => {
    const g = gameRef.current;
    const anim = g.anim;
    if (!anim) return;
    const p = anim.p;
    p.f = anim.toF;
    p.r = anim.toR;
    p.hop = 0;
    p.recoil = 0;
    if (anim.captured) {
      g.pieces = g.pieces.filter((q) => q !== anim.captured);
    }
    g.lastMove = { fromF: anim.fromF, fromR: anim.fromR, toF: anim.toF, toR: anim.toR };
    const mover = p.s;
    g.anim = null;
    g.turn = other(mover);
    const st = gameStatus(g.pieces, g.turn);
    if (st.over) {
      g.gameOver = true;
      g.result = `${sideName(mover)} WINS - ${st.check ? "CHECKMATE" : "STALEMATE"}`;
      // 8-bit clear jingle + big WIN overlay for a win (either side
      // in 2P); losing to the AI gets the short, low closing phrase.
      if (g.mode === "2p" || mover === "red") {
        audioRef.current.win();
        setWinSide(mover);
      } else {
        audioRef.current.lose();
      }
      syncUi(g.result);
    } else if (st.check) {
      audioRef.current.check();
      syncUi(`CHECK - ${sideName(g.turn)} TO MOVE`);
    } else {
      syncUi(turnStatus());
    }
    scheduleSave();
    maybeAiMove();
  };

  const startMove = (piece: ViewPiece, target: Target) => {
    const g = gameRef.current;
    const audio = audioRef.current;
    audio.unlock();
    g.undo.push({
      pieces: plainPieces(g.pieces),
      turn: g.turn,
      lastMove: g.lastMove,
    });
    if (g.undo.length > 80) g.undo.shift();
    const move: Move = { fromF: piece.f, fromR: piece.r, toF: target.f, toR: target.r };
    g.history.push({ move, notation: notationFor(g.pieces, move) });
    g.selected = null;
    g.selMoves = [];
    const captured = (target.capture as ViewPiece | null) ?? null;
    const kind = captured && piece.t === "C" ? "cannon" : captured ? "fight" : "move";
    const dist = Math.abs(target.f - piece.f) + Math.abs(target.r - piece.r);
    g.anim = {
      p: piece,
      captured,
      fromF: piece.f,
      fromR: piece.r,
      toF: target.f,
      toR: target.r,
      t0: performance.now(),
      t: 0,
      done: {},
      kind,
      dur: kind === "cannon" ? 1.8 : kind === "fight" ? 1.0 : Math.min(0.85, 0.32 + dist * 0.11),
    };
    if (!g.animOn) {
      if (kind === "cannon") audio.cannonSeq();
      else if (kind === "fight") audio.capture();
      else {
        audio.step();
        setTimeout(() => audio.thud(), 160);
      }
      finishMove();
      return;
    }
    if (kind === "cannon") audio.aim();
    else audio.step();
    syncUi(
      `${sideName(piece.s)} ${CH[piece.s][piece.t]}${captured ? " CAPTURES" : " MOVES"}`,
    );
  };

  const maybeAiMove = () => {
    const g = gameRef.current;
    if (!g.ready || g.mode !== "ai" || g.turn !== "blue" || g.gameOver || g.anim) return;
    const token = ++g.aiToken;
    g.thinking = true;
    syncUi("BLUE THINKING...");
    setTimeout(() => {
      if (token !== g.aiToken || g.mode !== "ai" || g.turn !== "blue" || g.gameOver) {
        g.thinking = false;
        syncUi(turnStatus());
        return;
      }
      try {
        const move = chooseAiMove(
          g.pieces,
          "blue",
          g.level,
          g.history.map((h) => h.move),
        );
        g.thinking = false;
        if (!move) {
          syncUi(turnStatus());
          return;
        }
        const piece = g.pieces.find((p) => p.f === move.fromF && p.r === move.fromR);
        if (!piece) {
          syncUi(turnStatus());
          return;
        }
        const capture =
          g.pieces.find((p) => p.f === move.toF && p.r === move.toR) ?? null;
        startMove(piece, { f: move.toF, r: move.toR, capture });
      } catch {
        // Never leave the player locked out on BLUE THINKING: hand the
        // turn back in 2P terms and point at the escape hatch.
        g.thinking = false;
        g.anim = null;
        syncUi("BLUE COULD NOT MOVE - TAP RESET OR UNDO");
      }
    }, 380);
  };

  // ---- animation update (ported timings from the sample) ----
  const updateAnim = (now: number) => {
    const g = gameRef.current;
    const anim = g.anim;
    if (!anim) return;
    const audio = audioRef.current;
    const t = (now - anim.t0) / 1000;
    anim.t = t;
    const p = anim.p;
    const ease = (k: number) => {
      const c = Math.max(0, Math.min(1, k));
      return c * c * (3 - 2 * c);
    };
    const once = (key: string, atT: number, fn: () => void) => {
      if (t >= atT && !anim.done[key]) {
        anim.done[key] = true;
        fn();
      }
    };
    if (anim.kind === "move") {
      const k = ease(t / anim.dur);
      p.f = anim.fromF + (anim.toF - anim.fromF) * k;
      p.r = anim.fromR + (anim.toR - anim.fromR) * k;
      p.hop = p.t === "H" ? Math.sin(k * Math.PI) * 13 : Math.sin(k * Math.PI * 4) * 2;
      if (t >= anim.dur) {
        audio.thud();
        finishMove();
      }
    } else if (anim.kind === "fight") {
      const k = ease(t / 0.45);
      p.f = anim.fromF + (anim.toF - anim.fromF) * k;
      p.r = anim.fromR + (anim.toR - anim.fromR) * k;
      p.hop = p.t === "H" ? Math.sin(k * Math.PI) * 13 : 0;
      once("slash", 0.45, () => audio.capture());
      if (anim.captured) {
        anim.captured.fall = t < 0.45 ? 0 : Math.min(1, (t - 0.45) / 0.5);
      }
      if (t >= anim.dur) finishMove();
    } else {
      once("fire", 0.25, () => audio.fire());
      once("hit", 0.85, () => {
        audio.boom();
        setTimeout(() => audio.scream(), 80);
        for (let i = 0; i < 42; i++) {
          const a = Math.random() * 6.28;
          const v = 30 + Math.random() * 90;
          g.particles.push({
            x: px(anim.toF),
            y: py(anim.toR) - 14,
            vx: Math.cos(a) * v,
            vy: Math.sin(a) * v - 50,
            life: 1,
            c: ["#f4c542", "#e06a35", "#5a4632", "#f2e8ce"][i % 4] ?? "#f4c542",
          });
        }
      });
      p.recoil = t > 0.25 && t < 0.55 ? Math.sin(((t - 0.25) / 0.3) * Math.PI) : 0;
      if (anim.captured) {
        anim.captured.fall = t < 0.85 ? 0 : Math.min(1, (t - 0.85) / 0.5);
      }
      if (t > 1.15) {
        const k = ease((t - 1.15) / 0.6);
        p.f = anim.fromF + (anim.toF - anim.fromF) * k;
        p.r = anim.fromR + (anim.toR - anim.fromR) * k;
        p.hop = Math.sin(k * Math.PI) * 12;
      }
      if (t >= anim.dur) {
        audio.thud();
        finishMove();
      }
    }
  };

  // ---- input ----
  const selectPiece = (p: ViewPiece) => {
    const g = gameRef.current;
    g.selected = p;
    g.selMoves = legalTargets(g.pieces, p);
    audioRef.current.motif(p.t);
    syncUi(`${sideName(g.turn)} ${CH[p.s][p.t]} SELECTED - TAP AN ELLIPSE`);
  };

  const ringDist = (x: number, y: number, m: Target): number => {
    const dx = (x - px(m.f)) / 24;
    const dy = (y - (py(m.r) + 1)) / 17;
    return Math.sqrt(dx * dx + dy * dy);
  };

  const handleTap = (x: number, y: number) => {
    const g = gameRef.current;
    const audio = audioRef.current;
    audio.unlock();
    setWinSide(null);
    if (!g.ready) return;
    if (g.anim || g.thinking) {
      setStatus(g.thinking ? "BLUE THINKING..." : "WAIT - PIECE IS MOVING");
      return;
    }
    if (g.gameOver) {
      setStatus("GAME OVER - TAP RESET FOR A NEW GAME");
      return;
    }
    if (g.mode === "ai" && g.turn === "blue") return;
    const dist = (x2: number, y2: number) => Math.hypot(x - x2, y - y2);
    let nearOwn: ViewPiece | null = null;
    let nearOwnD = Infinity;
    let nearAny: ViewPiece | null = null;
    let nearAnyD = Infinity;
    for (const p of g.pieces) {
      const d = dist(px(p.f), py(p.r) - 12);
      if (d < nearAnyD) {
        nearAnyD = d;
        nearAny = p;
      }
      if (p.s === g.turn && d < nearOwnD) {
        nearOwnD = d;
        nearOwn = p;
      }
    }
    if (nearOwn && nearOwnD <= 17) {
      if (g.selected === nearOwn) {
        g.selected = null;
        g.selMoves = [];
        audio.click();
        syncUi(turnStatus());
        return;
      }
      selectPiece(nearOwn);
      return;
    }
    if (g.selected) {
      let best: Target | null = null;
      let bestD = Infinity;
      for (const m of g.selMoves) {
        const d = ringDist(x, y, m);
        if (d < bestD) {
          bestD = d;
          best = m;
        }
      }
      if (best && bestD <= 1.9) {
        startMove(g.selected, best);
        return;
      }
    }
    if (nearOwn && nearOwnD <= 50) {
      selectPiece(nearOwn);
      return;
    }
    if (nearAny && nearAnyD <= 34 && nearAny.s !== g.turn) {
      audio.click();
      setStatus(`${sideName(nearAny.s)} PIECE - ${sideName(g.turn)} MOVES FIRST`);
      return;
    }
    g.selected = null;
    g.selMoves = [];
    audio.click();
    syncUi(turnStatus());
  };

  const evtPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * BOARD_W) / rect.width,
      y: ((e.clientY - rect.top) * BOARD_H) / rect.height,
    };
  };
  const downInfo = useRef<{ x: number; y: number } | null>(null);

  // ---- controls ----
  const onMode = (nextMode: Mode, nextLevel: Level) => {
    const g = gameRef.current;
    audioRef.current.unlock();
    audioRef.current.stopFanfare();
    setWinSide(null);
    g.mode = nextMode;
    g.level = nextLevel;
    g.selected = null;
    g.selMoves = [];
    if (nextMode === "2p" && g.thinking) {
      g.aiToken++;
      g.thinking = false;
    }
    audioRef.current.click();
    syncUi(turnStatus());
    scheduleSave();
    maybeAiMove();
  };

  const onUndo = () => {
    const g = gameRef.current;
    if (g.anim || g.thinking || g.undo.length === 0) return;
    g.aiToken++;
    // AI mode takes back the AI reply and the player's move (one step when
    // the player just delivered mate and blue never replied).
    const pops = g.mode === "ai" ? (g.turn === "red" ? 2 : 1) : 1;
    let snap: Snapshot | undefined;
    let popped = 0;
    while (popped < pops && g.undo.length > 0) {
      snap = g.undo.pop();
      popped++;
    }
    if (!snap) return;
    g.pieces = snap.pieces;
    g.turn = snap.turn;
    g.lastMove = snap.lastMove;
    g.history = g.history.slice(0, Math.max(0, g.history.length - popped));
    g.selected = null;
    g.selMoves = [];
    g.gameOver = false;
    g.result = null;
    g.particles = [];
    audioRef.current.stopFanfare();
    setWinSide(null);
    audioRef.current.click();
    syncUi(turnStatus());
    scheduleSave();
    maybeAiMove();
  };

  const onReset = () => {
    const g = gameRef.current;
    // RESET is the escape hatch: it works in every state, including
    // mid-animation, while the AI is thinking, and under the WIN
    // overlay, so the player can never be stuck on a dead board.
    audioRef.current.stopFanfare();
    setWinSide(null);
    g.aiToken++;
    g.thinking = false;
    g.anim = null;
    g.autoReset = false;
    g.pieces = initialPieces();
    g.turn = "red";
    g.selected = null;
    g.selMoves = [];
    g.undo = [];
    g.history = [];
    g.lastMove = null;
    g.gameOver = false;
    g.result = null;
    g.particles = [];
    audioRef.current.click();
    syncUi(turnStatus());
    scheduleSave();
  };

  const onMusic = () => {
    const g = gameRef.current;
    const audio = audioRef.current;
    audio.unlock();
    g.music = !g.music;
    if (g.music) audio.musicStart();
    else audio.musicStop();
    syncUi();
    scheduleSave();
  };
  const onSfx = () => {
    const g = gameRef.current;
    g.sfx = !g.sfx;
    audioRef.current.sfxOn = g.sfx;
    if (!g.sfx) audioRef.current.stopFanfare();
    if (g.sfx) audioRef.current.click();
    syncUi();
    scheduleSave();
  };
  const onLabels = () => {
    const g = gameRef.current;
    g.labels = !g.labels;
    audioRef.current.click();
    syncUi();
    scheduleSave();
  };
  const onAnim = () => {
    const g = gameRef.current;
    g.animOn = !g.animOn;
    audioRef.current.click();
    syncUi();
    scheduleSave();
  };

  // First gesture anywhere: unlock audio, and start music if the saved
  // setting says it was on (autoplay rules require a gesture).
  const onFirstGesture = () => {
    const g = gameRef.current;
    const audio = audioRef.current;
    audio.unlock();
    if (g.music && !audio.musicOn) audio.musicStart();
  };

  // ---- load saved game ----
  const load = useQuery({
    queryKey: ["xiangqi-save"],
    queryFn: () => api.loadGame({}),
    staleTime: Infinity,
  });

  useEffect(() => {
    if (loadedRef.current) return;
    if (load.isPending) return;
    loadedRef.current = true;
    const g = gameRef.current;
    restore(g, load.data?.state ?? null);
    g.ready = true;
    audioRef.current.sfxOn = g.sfx;
    syncUi(
      g.autoReset ? "NEW GAME - RED TO MOVE - TAP A PIECE" : turnStatus(),
    );
    // Overwrite the finished/invalid save with the fresh board so the
    // dead position cannot come back on the next open.
    if (g.autoReset) scheduleSave();
    maybeAiMove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load.isPending, load.data]);

  // ---- draw loop ----
  useEffect(() => {
    let raf = 0;
    const frame = () => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        const g = gameRef.current;
        const now = performance.now();
        updateAnim(now);
        g.particles = g.particles.filter((p) => p.life > 0);
        for (const p of g.particles) {
          p.x += p.vx / 60;
          p.y += p.vy / 60;
          p.vy += 190 / 60;
          p.life -= 0.022;
        }
        drawScene(
          ctx,
          {
            pieces: g.pieces,
            selected: g.selected,
            selMoves: g.selMoves,
            lastMove: g.lastMove,
            anim: g.anim
              ? {
                  kind: g.anim.kind,
                  t: g.anim.t,
                  fromF: g.anim.fromF,
                  fromR: g.anim.fromR,
                  toF: g.anim.toF,
                  toR: g.anim.toR,
                  moverSide: g.anim.p.s,
                }
              : null,
            particles: g.particles,
            labels: g.labels,
          },
          now,
        );
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- board sizing: largest 360x400 box that fits the fill area ----
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => {
      const rect = wrap.getBoundingClientRect();
      const w = Math.min(540, rect.width, (rect.height * BOARD_W) / BOARD_H);
      if (w > 0) setBoardSize({ w, h: (w * BOARD_H) / BOARD_W });
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);


  // Flush the save when the page is hidden/closed.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "hidden" && gameRef.current.ready) {
        saveMutate(serialize(gameRef.current));
      }
    };
    document.addEventListener("visibilitychange", flush);
    return () => document.removeEventListener("visibilitychange", flush);
  }, [saveMutate]);

  // Realistic wood texture, generated once (module-cached) and upscaled
  // pixelated; the same tile covers the page column and, via the body,
  // the area outside it on wide screens.
  const woodUrl = useMemo(() => woodTextureUrl(), []);
  useEffect(() => {
    if (!woodUrl) return;
    // Paint the tile on every full-viewport layer (html, body and the
    // space root containers, whose solid fallback colour would otherwise
    // cover the body) so the grain runs edge to edge on wide screens.
    // The game column itself stays transparent, keeping the grain
    // seamless across its edges.
    const layers = [
      document.documentElement,
      document.body,
      ...Array.from(
        document.querySelectorAll<HTMLElement>(
          "[data-generated-space-root], .hatch-space-root",
        ),
      ),
    ];
    for (const el of layers) {
      el.style.backgroundImage = `url(${woodUrl})`;
      el.style.backgroundSize = "690px auto";
      el.style.imageRendering = "pixelated";
    }
    return () => {
      for (const el of layers) {
        el.style.backgroundImage = "";
        el.style.backgroundSize = "";
        el.style.imageRendering = "";
      }
    };
  }, [woodUrl]);

  const modeLabel = mode === "ai" ? `VS AI · ${LEVEL_LABEL[level]}` : "2 PLAYERS";

  const modeButton = (label: string, active: boolean, onClick: () => void) => (
    <button
      key={label}
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`px-btn min-h-10 flex-1 px-1 font-mono text-[11px] font-extrabold tracking-wide ${
        active ? "px-btn-on" : ""
      }`}
    >
      {label}
    </button>
  );

  const toggleButton = (label: string, onClick: () => void, disabled = false, on = false) => (
    <button
      key={label}
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`px-btn min-h-10 flex-1 px-1 font-mono text-[11px] font-extrabold tracking-wide ${on ? "px-btn-on" : ""}`}
    >
      {label}
    </button>
  );


  return (
    <OneScreen
      maxWidth="36rem"
      className="wood-bg px-2 pb-2"
      style={{ backgroundColor: woodUrl ? "transparent" : undefined }}
    >
      <div
        className="flex items-baseline justify-between px-1 pb-1.5 pt-1 font-mono"
        onPointerDownCapture={onFirstGesture}
      >
        <span className="wood-title text-[17px] font-extrabold tracking-[0.14em]">
          XIANGQI
        </span>
        <span className="wood-title text-[10px] font-bold tracking-[0.12em]">
          {modeLabel}
        </span>
      </div>

      <OneScreen.Fill>
        <div
          ref={wrapRef}
          className="relative flex h-full w-full items-center justify-center"
        >
          <canvas
            ref={canvasRef}
            width={BOARD_W}
            height={BOARD_H}
            role="button"
            aria-label="Xiangqi board. Tap a red piece, then tap a gold ellipse to move or a red ellipse to capture."
            className="board-frame block cursor-pointer select-none rounded-[4px] bg-[#4a7c3a] [image-rendering:pixelated] [touch-action:none] [-webkit-tap-highlight-color:transparent]"
            style={{ width: boardSize.w, height: boardSize.h }}
            onPointerDown={(e) => {
              e.preventDefault();
              onFirstGesture();
              const p = evtPos(e);
              downInfo.current = p;
              handleTap(p.x, p.y);
            }}
            onPointerUp={(e) => {
              e.preventDefault();
              const g = gameRef.current;
              if (!downInfo.current || !g.selected || g.anim) return;
              const p = evtPos(e);
              if (Math.hypot(p.x - downInfo.current.x, p.y - downInfo.current.y) > 12) {
                let best: Target | null = null;
                let bestD = Infinity;
                for (const m of g.selMoves) {
                  const d = ringDist(p.x, p.y, m);
                  if (d < bestD) {
                    bestD = d;
                    best = m;
                  }
                }
                if (best && bestD <= 1.9) startMove(g.selected, best);
              }
              downInfo.current = null;
            }}
          />
          {winSide && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"
            >
              {WIN_PARTICLES.map((pt, i) => (
                <span
                  key={i}
                  className={`win-particle ${pt.star ? "win-star" : ""}`}
                  style={
                    {
                      background: pt.color,
                      "--dx": `${pt.dx}px`,
                      "--dy": `${pt.dy}px`,
                      "--rot": `${pt.rot}deg`,
                      animationDelay: `${pt.delay}s`,
                    } as React.CSSProperties
                  }
                />
              ))}
              <div className="win-pop font-mono text-[92px] font-black leading-none tracking-[0.04em] text-[#ffd23f] [text-shadow:4px_0_0_#b3312c,-4px_0_0_#b3312c,0_4px_0_#b3312c,0_-4px_0_#b3312c,4px_4px_0_#701d1d,8px_8px_0_rgba(0,0,0,0.35)]">
                WIN
              </div>
              <div className="win-pop mt-3 font-mono text-[15px] font-extrabold tracking-[0.3em] text-white [animation-delay:0.12s] [text-shadow:2px_2px_0_#701d1d]">
                {sideName(winSide)} WINS
              </div>
            </div>
          )}
        </div>
      </OneScreen.Fill>

      <div
        role="status"
        className="wood-plaque mb-1.5 mt-2 flex min-h-8 items-center justify-center rounded-[4px] px-2 py-1 text-center font-mono text-[11px] font-bold tracking-[0.08em]"
      >
        {status}
        {saveError ? " · SAVE FAILED" : ""}
      </div>

      <div className="flex gap-1.5 pb-1.5" onPointerDownCapture={onFirstGesture}>
        {modeButton("2P", mode === "2p", () => onMode("2p", level))}
        {(Object.keys(LEVEL_LABEL) as Level[]).map((lv) =>
          modeButton(LEVEL_LABEL[lv], mode === "ai" && level === lv, () =>
            onMode("ai", lv),
          ),
        )}
      </div>
      <div className="flex gap-1.5 pb-1.5" onPointerDownCapture={onFirstGesture}>
        {toggleButton("UNDO", onUndo, !canUndo)}
        {toggleButton("RESET", onReset)}
      </div>
      <div className="flex gap-1.5" onPointerDownCapture={onFirstGesture}>
        {toggleButton(music ? "MUSIC ON" : "MUSIC OFF", onMusic, false, music)}
        {toggleButton(sfx ? "SFX ON" : "SFX OFF", onSfx, false, sfx)}
        {toggleButton(labels ? "LABELS ON" : "LABELS OFF", onLabels, false, labels)}
        {toggleButton(animOn ? "ANIM ON" : "ANIM OFF", onAnim, false, animOn)}
      </div>

    </OneScreen>
  );
}
