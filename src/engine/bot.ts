import { type Board, type Player, PLAYERS, PROMOTION_RANK, colOf, rankFor, rowOf } from "./board";
import {
  type GameState,
  type Move,
  applyMove,
  isAttacked,
  isInCheck,
  legalMoves,
  pointsFor,
} from "./rules";

export type BotLevel = "easy" | "hard";

const VALUE = { P: 1, N: 3, B: 3.2, R: 5, Q: 9, K: 0 } as const;

/** Material the player risks: own pieces attacked by live opponents, discounted when defended. */
function exposure(board: Board, p: Player, alive: readonly boolean[]): number {
  const enemy = (o: Player) => o !== p && alive[o];
  const friend = (o: Player) => o === p;
  let risk = 0;
  for (let sq = 0; sq < board.length; sq++) {
    const pc = board[sq];
    if (!pc || pc.owner !== p || pc.type === "K") continue;
    if (!isAttacked(board, sq, enemy)) continue;
    const v = VALUE[pc.type];
    risk += isAttacked(board, sq, friend) ? Math.max(0, v - 2.5) * 0.6 : v;
  }
  return risk;
}

/** Small positional nudges so bots develop and push toward the centre. */
function positional(state: GameState, move: Move, p: Player): number {
  const pc = state.board[move.from]!;
  const r = rowOf(move.to);
  const c = colOf(move.to);
  const centre = -(Math.abs(r - 6.5) + Math.abs(c - 6.5)) / 13; // −1 … 0
  const centreFrom = -(Math.abs(rowOf(move.from) - 6.5) + Math.abs(colOf(move.from) - 6.5)) / 13;
  let score = 0;
  switch (pc.type) {
    case "N":
    case "B":
      score += (centre - centreFrom) * 0.8;
      if (rankFor(p, move.from) === 0) score += 0.25; // develop
      break;
    case "P":
      score += 0.08 * (rankFor(p, move.to) - rankFor(p, move.from));
      if (rankFor(p, move.to) === PROMOTION_RANK) score += 0.5;
      break;
    case "Q":
      if (state.history.length < 24) score -= 0.15; // don't rush the queen out
      break;
    case "K":
      score += move.castle ? 0.6 : -0.4;
      break;
  }
  return score;
}

function scoreMove(state: GameState, move: Move, level: BotLevel): number {
  const p = state.turn;
  const target = state.board[move.to];
  let score = 0;

  if (target) {
    if (state.alive[target.owner]) {
      score += target.type === "K" ? 1000 : pointsFor(target) * 1.1 + VALUE[target.type] * 0.4;
    } else {
      score += 0.15; // clearing grey debris is mildly useful
    }
  }
  if (move.promotion) score += move.promotion === "Q" ? 1.5 : move.promotion === "N" ? 0.4 : 0.2;

  const next = applyMove(state, move);
  if (!next.alive[p]) return -1e6; // should not happen; legal moves keep the king safe

  // Knocking players out is the goal.
  const knocked = next.eliminations.length - state.eliminations.length;
  score += knocked * 60;
  if (next.result?.kind === "win" && next.result.winner === p) score += 1e5;

  const risk = exposure(next.board, p, next.alive);
  score -= risk * (level === "hard" ? 0.95 : 0.55);

  // Giving check is attractive, especially to the next player (who must react).
  for (const q of PLAYERS) {
    if (q !== p && next.alive[q] && isInCheck(next, q)) score += q === next.turn ? 0.5 : 0.25;
  }

  // Hard bots also look at what the next player can do to them.
  if (level === "hard" && !next.result && next.turn !== p) {
    let worst = 0;
    for (const reply of legalMoves(next, next.turn)) {
      const victim = next.board[reply.to];
      if (victim && victim.owner === p) {
        const loss = victim.type === "K" ? 500 : VALUE[victim.type];
        if (loss > worst) worst = loss;
      }
    }
    score -= worst * 0.35;
  }

  return score + positional(state, move, p);
}

/** Chooses a move for the player on turn. Returns null only if there is none. */
export function chooseMove(state: GameState, level: BotLevel, rand: () => number = Math.random): Move | null {
  const moves = legalMoves(state, state.turn);
  if (moves.length === 0) return null;
  const noise = level === "hard" ? 0.25 : 1.4;
  let best = moves[0];
  let bestScore = -Infinity;
  for (const m of moves) {
    const s = scoreMove(state, m, level) + rand() * noise;
    if (s > bestScore) {
      bestScore = s;
      best = m;
    }
  }
  return best;
}
