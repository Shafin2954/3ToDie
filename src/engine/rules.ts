import {
  type Board,
  type Piece,
  type PieceType,
  type Player,
  FORWARD,
  PLAYERS,
  PROMOTION_RANK,
  RIGHT,
  SIZE,
  VALID,
  backRankSquare,
  colOf,
  initialBoard,
  rankFor,
  rowOf,
  squareName,
} from "./board";

export type PromotionType = "Q" | "R" | "B" | "N";
export type Castle = "K" | "Q";

export interface Move {
  from: number;
  to: number;
  promotion?: PromotionType;
  castle?: Castle;
}

export type EliminationReason = "checkmate" | "stalemate" | "resigned" | "king captured" | "timed out";

/** A clock setting, in milliseconds. */
export interface TimeControl {
  initial: number;
  increment: number;
}

export interface Clock {
  /** Time left for each player, as of the start of the current turn. */
  remaining: [number, number, number, number];
  increment: number;
}

export interface Elimination {
  player: Player;
  reason: EliminationReason;
  /** Player credited with the elimination, if any. */
  by: Player | null;
  /** Ply index at which this happened. */
  ply: number;
}

export interface MoveRecord {
  player: Player;
  move: Move;
  piece: PieceType;
  captured: Piece | null;
  san: string;
}

/** Why the game stopped. The winner is always decided by points (Free-for-All rules). */
export type EndReason = "three players out" | "fifty-move rule" | "insufficient material" | "win claimed";

export type GameResult =
  | { kind: "win"; winner: Player; reason: EndReason }
  /** Only when the top players finish level on points and both survived. */
  | { kind: "draw"; reason: EndReason };

export interface GameState {
  board: Board;
  turn: Player;
  alive: [boolean, boolean, boolean, boolean];
  /** Castling rights per player: [kingside, queenside]. */
  castling: [boolean, boolean][];
  scores: [number, number, number, number];
  history: MoveRecord[];
  eliminations: Elimination[];
  /** Plies since the last capture or pawn move. */
  quietPlies: number;
  lastMove: { from: number; to: number } | null;
  result: GameResult | null;
  /** Null when the game is untimed. */
  clock: Clock | null;
}

/** Points for capturing a piece belonging to a player still in the game. */
export const PIECE_POINTS: Record<PieceType, number> = { P: 1, N: 3, B: 5, R: 5, Q: 9, K: 20 };
export const CHECKMATE_POINTS = 20;
/** Being stalemated earns the stalemated player 20 points. */
export const STALEMATE_POINTS = 20;
/** Each player still in the game when it ends in a draw by rule. */
export const DRAW_POINTS = 10;
/** With two players left, a lead of this many points lets the leader claim the win. */
export const CLAIM_LEAD = 21;
/** Checking several kings with one move: [two kings, three kings], by a queen vs by any other piece. */
const MULTI_CHECK = { queen: [1, 5], other: [5, 20] } as const;
/** Fifty moves for each of four players. */
export const QUIET_PLY_LIMIT = 200;

export function pointsFor(piece: Piece): number {
  if (piece.promoted) return 1;
  return PIECE_POINTS[piece.type];
}

export function newGame(timeControl: TimeControl | null = null): GameState {
  return {
    clock: timeControl
      ? {
          remaining: [timeControl.initial, timeControl.initial, timeControl.initial, timeControl.initial],
          increment: timeControl.increment,
        }
      : null,
    board: initialBoard(),
    turn: 0,
    alive: [true, true, true, true],
    castling: PLAYERS.map(() => [true, true] as [boolean, boolean]),
    scores: [0, 0, 0, 0],
    history: [],
    eliminations: [],
    quietPlies: 0,
    lastMove: null,
    result: null,
  };
}

// ─── Geometry helpers ────────────────────────────────────────────────────────

const KNIGHT_STEPS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1],
] as const;
const KING_STEPS = [
  [-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1],
] as const;
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const;

/** Square reached by stepping (dr, dc) from `sq`, or -1 if off the board. */
function step(sq: number, dr: number, dc: number): number {
  const r = rowOf(sq) + dr;
  const c = colOf(sq) + dc;
  if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) return -1;
  const t = r * SIZE + c;
  return VALID[t] ? t : -1;
}

export function findKing(board: Board, p: Player): number {
  for (let i = 0; i < board.length; i++) {
    const pc = board[i];
    if (pc && pc.type === "K" && pc.owner === p) return i;
  }
  return -1;
}

/** Is `sq` attacked by any piece whose owner satisfies `by`? */
export function isAttacked(board: Board, sq: number, by: (owner: Player) => boolean): boolean {
  for (const [dr, dc] of KNIGHT_STEPS) {
    const t = step(sq, dr, dc);
    if (t < 0) continue;
    const pc = board[t];
    if (pc && pc.type === "N" && by(pc.owner)) return true;
  }
  for (const [dr, dc] of KING_STEPS) {
    const t = step(sq, dr, dc);
    if (t < 0) continue;
    const pc = board[t];
    if (pc && pc.type === "K" && by(pc.owner)) return true;
  }
  for (const [dr, dc] of ROOK_DIRS) {
    let t = step(sq, dr, dc);
    while (t >= 0) {
      const pc = board[t];
      if (pc) {
        if ((pc.type === "R" || pc.type === "Q") && by(pc.owner)) return true;
        break;
      }
      t = step(t, dr, dc);
    }
  }
  for (const [dr, dc] of BISHOP_DIRS) {
    let t = step(sq, dr, dc);
    while (t >= 0) {
      const pc = board[t];
      if (pc) {
        if ((pc.type === "B" || pc.type === "Q") && by(pc.owner)) return true;
        break;
      }
      t = step(t, dr, dc);
    }
  }
  // A pawn of player q on `src` attacks src + forward ± right.
  for (const q of PLAYERS) {
    if (!by(q)) continue;
    const [fr, fc] = FORWARD[q];
    const [rr, rc] = RIGHT[q];
    for (const s of [1, -1]) {
      const src = step(sq, -fr - rr * s, -fc - rc * s);
      if (src < 0) continue;
      const pc = board[src];
      if (pc && pc.type === "P" && pc.owner === q) return true;
    }
  }
  return false;
}

/** Which live opponents attack `sq`? */
export function attackersOf(
  board: Board,
  sq: number,
  p: Player,
  alive: readonly boolean[],
): Player[] {
  return PLAYERS.filter((q) => q !== p && alive[q] && isAttacked(board, sq, (o) => o === q));
}

export function isInCheck(state: GameState, p: Player): boolean {
  const k = findKing(state.board, p);
  if (k < 0) return false;
  return isAttacked(state.board, k, (o) => o !== p && state.alive[o]);
}

// ─── Move generation ─────────────────────────────────────────────────────────

const PROMOTIONS: PromotionType[] = ["Q", "R", "B", "N"];

function pushPawnMove(out: Move[], p: Player, from: number, to: number) {
  if (rankFor(p, to) === PROMOTION_RANK) {
    for (const promotion of PROMOTIONS) out.push({ from, to, promotion });
  } else {
    out.push({ from, to });
  }
}

/** Moves that obey piece movement but may leave the mover's king in check. Excludes castling. */
function pseudoMovesFrom(board: Board, from: number): Move[] {
  const pc = board[from];
  if (!pc) return [];
  const p = pc.owner;
  const out: Move[] = [];
  const canLand = (t: number) => {
    const target = board[t];
    return !target || target.owner !== p;
  };

  switch (pc.type) {
    case "P": {
      const [fr, fc] = FORWARD[p];
      const [rr, rc] = RIGHT[p];
      const one = step(from, fr, fc);
      if (one >= 0 && !board[one]) {
        pushPawnMove(out, p, from, one);
        if (rankFor(p, from) === 1) {
          const two = step(one, fr, fc);
          if (two >= 0 && !board[two]) pushPawnMove(out, p, from, two);
        }
      }
      for (const s of [1, -1]) {
        const t = step(from, fr + rr * s, fc + rc * s);
        if (t < 0) continue;
        const target = board[t];
        if (target && target.owner !== p) pushPawnMove(out, p, from, t);
      }
      break;
    }
    case "N":
      for (const [dr, dc] of KNIGHT_STEPS) {
        const t = step(from, dr, dc);
        if (t >= 0 && canLand(t)) out.push({ from, to: t });
      }
      break;
    case "K":
      for (const [dr, dc] of KING_STEPS) {
        const t = step(from, dr, dc);
        if (t >= 0 && canLand(t)) out.push({ from, to: t });
      }
      break;
    default: {
      const dirs =
        pc.type === "R" ? ROOK_DIRS : pc.type === "B" ? BISHOP_DIRS : [...ROOK_DIRS, ...BISHOP_DIRS];
      for (const [dr, dc] of dirs) {
        let t = step(from, dr, dc);
        while (t >= 0) {
          const target = board[t];
          if (target) {
            if (target.owner !== p) out.push({ from, to: t });
            break;
          }
          out.push({ from, to: t });
          t = step(t, dr, dc);
        }
      }
    }
  }
  return out;
}

function castlingMoves(state: GameState, p: Player): Move[] {
  const { board, alive } = state;
  const kingSq = backRankSquare(p, 4);
  const king = board[kingSq];
  if (!king || king.type !== "K" || king.owner !== p) return [];
  const enemy = (o: Player) => o !== p && alive[o];
  const [kingside, queenside] = state.castling[p];
  if (!kingside && !queenside) return [];
  if (isAttacked(board, kingSq, enemy)) return [];
  const out: Move[] = [];
  const isOwnRook = (sq: number) => {
    const pc = board[sq];
    return !!pc && pc.type === "R" && pc.owner === p;
  };
  if (kingside) {
    const f = backRankSquare(p, 5);
    const g = backRankSquare(p, 6);
    if (
      isOwnRook(backRankSquare(p, 7)) &&
      !board[f] &&
      !board[g] &&
      !isAttacked(board, f, enemy) &&
      !isAttacked(board, g, enemy)
    ) {
      out.push({ from: kingSq, to: g, castle: "K" });
    }
  }
  if (queenside) {
    const b = backRankSquare(p, 1);
    const c = backRankSquare(p, 2);
    const d = backRankSquare(p, 3);
    if (
      isOwnRook(backRankSquare(p, 0)) &&
      !board[b] &&
      !board[c] &&
      !board[d] &&
      !isAttacked(board, d, enemy) &&
      !isAttacked(board, c, enemy)
    ) {
      out.push({ from: kingSq, to: c, castle: "Q" });
    }
  }
  return out;
}

/** Plays a move on a copy of the board (no rule bookkeeping). */
function playOnBoard(board: Board, move: Move): Board {
  const next = board.slice();
  const pc = next[move.from]!;
  next[move.from] = null;
  next[move.to] = move.promotion ? { ...pc, type: move.promotion, promoted: true } : pc;
  if (move.castle) {
    const p = pc.owner;
    const rookFrom = backRankSquare(p, move.castle === "K" ? 7 : 0);
    const rookTo = backRankSquare(p, move.castle === "K" ? 5 : 3);
    next[rookTo] = next[rookFrom];
    next[rookFrom] = null;
  }
  return next;
}

/** Would this (pseudo-legal) move leave the mover's own king attacked? */
function leavesKingSafe(state: GameState, p: Player, move: Move): boolean {
  const captured = state.board[move.to];
  // Capturing a king knocks that player out at once, so their pieces stop attacking.
  const knockedOut = captured && captured.type === "K" ? captured.owner : -1;
  const next = playOnBoard(state.board, move);
  const k = findKing(next, p);
  if (k < 0) return false;
  return !isAttacked(next, k, (o) => o !== p && o !== knockedOut && state.alive[o]);
}

/** All legal moves for player `p` in this position. */
export function legalMoves(state: GameState, p: Player): Move[] {
  if (!state.alive[p]) return [];
  const out: Move[] = [];
  for (let sq = 0; sq < state.board.length; sq++) {
    const pc = state.board[sq];
    if (!pc || pc.owner !== p) continue;
    for (const m of pseudoMovesFrom(state.board, sq)) {
      if (leavesKingSafe(state, p, m)) out.push(m);
    }
  }
  for (const m of castlingMoves(state, p)) {
    if (leavesKingSafe(state, p, m)) out.push(m);
  }
  return out;
}

export function legalMovesFrom(state: GameState, from: number): Move[] {
  const pc = state.board[from];
  if (!pc || pc.owner !== state.turn || state.result) return [];
  return legalMoves(state, state.turn).filter((m) => m.from === from);
}

// ─── Turn flow ───────────────────────────────────────────────────────────────

export function nextAlive(alive: readonly boolean[], from: Player): Player {
  for (let i = 1; i <= 4; i++) {
    const q = ((from + i) % 4) as Player;
    if (alive[q]) return q;
  }
  return from;
}

const aliveCount = (s: GameState) => s.alive.filter(Boolean).length;

function eliminate(s: GameState, p: Player, reason: EliminationReason, by: Player | null) {
  s.alive[p] = false;
  s.castling[p] = [false, false];
  s.eliminations.push({ player: p, reason, by, ply: s.history.length });
}

function onlyKingsRemain(s: GameState): boolean {
  for (const pc of s.board) {
    if (pc && s.alive[pc.owner] && pc.type !== "K") return false;
  }
  return true;
}

/**
 * Hands the turn to the next live player after `from`, eliminating any player
 * who has no legal moves when their turn arrives, and detects the end of the game.
 */
function passTurn(s: GameState, from: Player) {
  let next = nextAlive(s.alive, from);
  for (;;) {
    if (aliveCount(s) <= 1) {
      finish(s, "three players out");
      return;
    }
    if (s.quietPlies >= QUIET_PLY_LIMIT || onlyKingsRemain(s)) {
      for (const p of PLAYERS) if (s.alive[p]) s.scores[p] += DRAW_POINTS;
      finish(s, s.quietPlies >= QUIET_PLY_LIMIT ? "fifty-move rule" : "insufficient material");
      return;
    }
    if (legalMoves(s, next).length > 0) {
      s.turn = next;
      return;
    }
    const king = findKing(s.board, next);
    const attackers = king >= 0 ? attackersOf(s.board, king, next, s.alive) : [];
    if (attackers.length > 0) {
      // Credit the attacker who moved most recently (closest before `next` in turn order).
      let mater = attackers[0];
      for (let i = 1; i <= 3; i++) {
        const q = ((next - i + 4) % 4) as Player;
        if (attackers.includes(q)) {
          mater = q;
          break;
        }
      }
      s.scores[mater] += CHECKMATE_POINTS;
      eliminate(s, next, "checkmate", mater);
    } else {
      s.scores[next] += STALEMATE_POINTS;
      eliminate(s, next, "stalemate", null);
    }
    next = nextAlive(s.alive, next);
  }
}

/**
 * Final placings: most points first. Ties are broken by survival — a player still in
 * the game ranks above one who was knocked out, and later knock-outs rank above earlier ones.
 */
export function standings(s: GameState): Player[] {
  const outAt = (p: Player) => {
    const i = s.eliminations.findIndex((e) => e.player === p);
    return i < 0 ? Infinity : i;
  };
  return [...PLAYERS].sort((a, b) => s.scores[b] - s.scores[a] || outAt(b) - outAt(a));
}

function finish(s: GameState, reason: EndReason) {
  const order = standings(s);
  const [a, b] = order;
  const tied = s.scores[a] === s.scores[b] && s.alive[a] && s.alive[b];
  s.result = tied ? { kind: "draw", reason } : { kind: "win", winner: a, reason };
  if (!tied) s.turn = a;
}

/** Two players left and the one on move leads by at least CLAIM_LEAD points. */
export function canClaimWin(s: GameState): boolean {
  if (s.result || aliveCount(s) !== 2) return false;
  const other = nextAlive(s.alive, s.turn);
  return s.scores[s.turn] - s.scores[other] >= CLAIM_LEAD;
}

/** The leader ends the game; the other remaining player receives 20 points (official FFA rule). */
export function claimWin(state: GameState): GameState {
  if (!canClaimWin(state)) throw new Error("A win can't be claimed now");
  const s = cloneState(state);
  s.scores[nextAlive(s.alive, s.turn)] += CHECKMATE_POINTS;
  finish(s, "win claimed");
  return s;
}

function cloneState(state: GameState): GameState {
  return {
    ...state,
    board: state.board.slice(),
    alive: [...state.alive] as GameState["alive"],
    castling: state.castling.map((c) => [...c] as [boolean, boolean]),
    scores: [...state.scores] as GameState["scores"],
    history: state.history.slice(),
    eliminations: state.eliminations.slice(),
    clock: state.clock
      ? { ...state.clock, remaining: [...state.clock.remaining] as Clock["remaining"] }
      : null,
  };
}

/** Charges the player on move for `elapsed` ms and adds their increment. */
function chargeClock(s: GameState, p: Player, elapsed: number) {
  if (!s.clock) return;
  const spent = Math.max(0, Math.round(elapsed));
  s.clock.remaining[p] = Math.max(0, s.clock.remaining[p] - spent) + s.clock.increment;
}

const sameMove = (a: Move, b: Move) =>
  a.from === b.from && a.to === b.to && (a.promotion ?? null) === (b.promotion ?? null);

/**
 * Plays a move for the player on turn. Throws if the move is illegal, so callers
 * should only pass moves taken from `legalMoves`.
 */
export function applyMove(state: GameState, move: Move, elapsed = 0): GameState {
  if (state.result) throw new Error("The game is over");
  const p = state.turn;
  const legal = legalMoves(state, p).find((m) => sameMove(m, move));
  if (!legal) throw new Error(`Illegal move ${squareName(move.from)}-${squareName(move.to)}`);

  const s = cloneState(state);
  chargeClock(s, p, elapsed);
  const piece = state.board[legal.from]!;
  const captured = state.board[legal.to];
  s.board = playOnBoard(state.board, legal);

  // Castling rights: a king move forfeits both; a rook leaving or being taken from its corner forfeits that side.
  if (piece.type === "K") s.castling[p] = [false, false];
  for (const q of PLAYERS) {
    for (const [side, idx] of [[0, 7], [1, 0]] as const) {
      const corner = backRankSquare(q, idx);
      if (legal.from === corner || legal.to === corner) s.castling[q][side] = false;
    }
  }

  if (captured && state.alive[captured.owner]) s.scores[p] += pointsFor(captured);
  s.quietPlies = captured || piece.type === "P" ? 0 : state.quietPlies + 1;
  s.lastMove = { from: legal.from, to: legal.to };

  const elimsBefore = s.eliminations.length;
  if (captured && captured.type === "K" && state.alive[captured.owner]) {
    eliminate(s, captured.owner, "king captured", p);
  }

  // Checking two or three kings with one move earns a bonus.
  const checked = PLAYERS.filter((q) => {
    if (q === p || !s.alive[q]) return false;
    const k = findKing(s.board, q);
    return k >= 0 && isAttacked(s.board, k, (o) => o === p);
  }).length;
  if (checked >= 2) {
    const table = s.board[legal.to]?.type === "Q" ? MULTI_CHECK.queen : MULTI_CHECK.other;
    s.scores[p] += table[Math.min(checked, 3) - 2];
  }

  const record: MoveRecord = { player: p, move: legal, piece: piece.type, captured, san: "" };
  s.history.push(record);
  passTurn(s, p);

  // Annotate: '#' if this move knocked someone out by mate or capture, '+' if it leaves a live king in check.
  const newElims = s.eliminations.slice(elimsBefore);
  let suffix = "";
  if (newElims.some((e) => e.reason === "checkmate" || e.reason === "king captured")) suffix = "#";
  else if (PLAYERS.some((q) => q !== p && s.alive[q] && isInCheck(s, q))) suffix = "+";
  record.san = formatMove(piece, legal, captured) + suffix;
  return s;
}

/** The player on turn resigns. Their pieces stay on the board as inert grey pieces. */
export function resign(state: GameState): GameState {
  if (state.result) return state;
  const s = cloneState(state);
  eliminate(s, state.turn, "resigned", null);
  passTurn(s, state.turn);
  return s;
}

/** The player on turn has run out of time and is knocked out. */
export function timeout(state: GameState): GameState {
  if (state.result || !state.clock) return state;
  const s = cloneState(state);
  s.clock!.remaining[state.turn] = 0;
  eliminate(s, state.turn, "timed out", null);
  passTurn(s, state.turn);
  return s;
}

function formatMove(piece: Piece, move: Move, captured: Piece | null): string {
  if (move.castle) return move.castle === "K" ? "O-O" : "O-O-O";
  const letter = piece.type === "P" ? "" : piece.type;
  const sep = captured ? "×" : "–";
  const promo = move.promotion ? `=${move.promotion}` : "";
  return `${letter}${squareName(move.from)}${sep}${squareName(move.to)}${promo}`;
}
