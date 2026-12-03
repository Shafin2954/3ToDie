import { describe, expect, it } from "vitest";
import { type Board, type Piece, type Player, SQUARES, VALID, backRankSquare, sqAt, squareName } from "./board";
import { chooseMove } from "./bot";
import {
  type GameState,
  applyMove,
  findKing,
  isInCheck,
  legalMoves,
  newGame,
  canClaimWin,
  claimWin,
  resign,
  standings,
  timeout,
} from "./rules";

let nextId = 1000;
const put = (board: Board, r: number, c: number, type: Piece["type"], owner: Player) => {
  board[sqAt(r, c)] = { id: nextId++, type, owner };
};

function emptyState(turn: Player = 0): GameState {
  const s = newGame();
  s.board = new Array(SQUARES).fill(null);
  s.castling = [[false, false], [false, false], [false, false], [false, false]];
  s.turn = turn;
  return s;
}

/** Places all four kings far from the action so positions stay legal. */
function withKings(s: GameState) {
  put(s.board, 13, 7, "K", 0);
  put(s.board, 7, 0, "K", 1);
  put(s.board, 0, 6, "K", 2);
  put(s.board, 6, 13, "K", 3);
  return s;
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("board", () => {
  it("has 160 playable squares", () => {
    expect(VALID.filter(Boolean)).toHaveLength(160);
  });

  it("sets up 64 pieces with kings on each player's right of the queen", () => {
    const s = newGame();
    expect(s.board.filter(Boolean)).toHaveLength(64);
    expect(squareName(findKing(s.board, 0))).toBe("h1");
    expect(squareName(findKing(s.board, 2))).toBe("g14");
    expect(squareName(findKing(s.board, 1))).toBe("a7");
    expect(squareName(findKing(s.board, 3))).toBe("n8");
  });

  it("gives every player exactly 20 opening moves", () => {
    const s = newGame();
    for (const p of [0, 1, 2, 3] as Player[]) expect(legalMoves(s, p)).toHaveLength(20);
  });
});

describe("pawns", () => {
  it("moves each colour in its own direction", () => {
    let s = newGame();
    s = applyMove(s, { from: sqAt(12, 7), to: sqAt(10, 7) }); // red up
    s = applyMove(s, { from: sqAt(7, 1), to: sqAt(7, 3) }); // blue right
    s = applyMove(s, { from: sqAt(1, 6), to: sqAt(3, 6) }); // yellow down
    s = applyMove(s, { from: sqAt(6, 12), to: sqAt(6, 10) }); // green left
    expect(s.turn).toBe(0);
    expect(s.history.map((h) => h.san)).toEqual(["h2–h4", "b7–d7", "g13–g11", "m8–k8"]);
  });

  it("captures diagonally forward only", () => {
    const s = withKings(emptyState(1));
    put(s.board, 6, 5, "P", 1); // blue pawn, moves right
    put(s.board, 5, 6, "N", 2);
    put(s.board, 7, 6, "N", 3);
    put(s.board, 6, 6, "N", 0); // blocks the push
    const targets = legalMoves(s, 1)
      .filter((m) => m.from === sqAt(6, 5))
      .map((m) => m.to)
      .sort();
    expect(targets).toEqual([sqAt(5, 6), sqAt(7, 6)].sort());
  });

  it("promotes on the eighth rank with a choice of piece", () => {
    const s = withKings(emptyState(0));
    put(s.board, 7, 5, "P", 0); // red pawn one step from row 6 (rank 8 for red)
    const promos = legalMoves(s, 0).filter((m) => m.from === sqAt(7, 5));
    expect(promos.map((m) => m.promotion).sort()).toEqual(["B", "N", "Q", "R"]);
    const after = applyMove(s, { from: sqAt(7, 5), to: sqAt(6, 5), promotion: "N" });
    expect(after.board[sqAt(6, 5)]).toMatchObject({ type: "N", owner: 0, promoted: true });
  });

  it("scores a promoted piece as one point", () => {
    const s = withKings(emptyState(1));
    s.board[sqAt(6, 5)] = { id: 1, type: "Q", owner: 0, promoted: true };
    put(s.board, 6, 3, "R", 1);
    const after = applyMove(s, { from: sqAt(6, 3), to: sqAt(6, 5) });
    expect(after.scores[1]).toBe(1);
  });
});

describe("check and legality", () => {
  it("cannot leave the king attacked by any opponent", () => {
    const s = withKings(emptyState(0));
    put(s.board, 12, 7, "B", 0); // pinned against the king by yellow's rook
    put(s.board, 4, 7, "R", 2);
    expect(legalMoves(s, 0).some((m) => m.from === sqAt(12, 7))).toBe(false);
  });

  it("ignores grey pieces of eliminated players", () => {
    const s = withKings(emptyState(0));
    put(s.board, 4, 7, "R", 2);
    s.alive[2] = false;
    expect(isInCheck(s, 0)).toBe(false);
  });

  it("eliminates a checkmated player on their turn and credits the mater", () => {
    const s = emptyState(3);
    put(s.board, 13, 7, "K", 0); // red king h1
    put(s.board, 12, 6, "P", 0);
    put(s.board, 12, 7, "P", 0);
    put(s.board, 12, 8, "P", 0);
    put(s.board, 7, 0, "K", 1);
    put(s.board, 0, 6, "K", 2);
    put(s.board, 6, 13, "K", 3);
    put(s.board, 9, 10, "R", 3); // drops onto row 13 to mate red
    const after = applyMove(s, { from: sqAt(9, 10), to: sqAt(13, 10) });
    expect(after.alive[0]).toBe(false);
    expect(after.eliminations[0]).toMatchObject({ player: 0, reason: "checkmate", by: 3 });
    expect(after.scores[3]).toBe(20);
    expect(after.turn).toBe(1);
    expect(after.history.at(-1)!.san.endsWith("#")).toBe(true);
  });

  it("lets a later player capture an exposed king", () => {
    const s = withKings(emptyState(1));
    // Player 1 moves a blocker away, exposing player 0's king to player 2's rook.
    put(s.board, 8, 7, "N", 1);
    put(s.board, 3, 7, "R", 2);
    let after = applyMove(s, { from: sqAt(8, 7), to: sqAt(10, 6) });
    expect(after.turn).toBe(2);
    expect(isInCheck(after, 0)).toBe(true);
    after = applyMove(after, { from: sqAt(3, 7), to: sqAt(13, 7) });
    expect(after.alive[0]).toBe(false);
    expect(after.eliminations.at(-1)).toMatchObject({ player: 0, reason: "king captured", by: 2 });
    expect(after.scores[2]).toBe(20);
  });

  it("eliminates a stalemated player and awards them 20 points", () => {
    const s = emptyState(3);
    put(s.board, 13, 3, "K", 0); // red king in the corner of its arm (d1)
    put(s.board, 7, 0, "K", 1);
    put(s.board, 0, 6, "K", 2);
    put(s.board, 6, 13, "K", 3);
    put(s.board, 11, 4, "Q", 2); // covers d2, e2 and e1 without giving check
    // Player 3 plays a quiet move; player 0 then has no safe squares but is not in check.
    const quiet = legalMoves(s, 3).find((m) => m.from === sqAt(6, 13) && m.to === sqAt(5, 13))!;
    expect(quiet).toBeDefined();
    const before = isInCheck(s, 0);
    expect(before).toBe(false);
    const redMoves = legalMoves(s, 0);
    expect(redMoves).toHaveLength(0);
    const after = applyMove(s, quiet);
    expect(after.alive[0]).toBe(false);
    expect(after.eliminations[0].reason).toBe("stalemate");
    expect(after.scores).toEqual([20, 0, 0, 0]);
  });
});

describe("castling", () => {
  function castleSetup() {
    const s = emptyState(0);
    put(s.board, 13, 7, "K", 0);
    put(s.board, 13, 10, "R", 0);
    put(s.board, 13, 3, "R", 0);
    put(s.board, 7, 0, "K", 1);
    put(s.board, 0, 6, "K", 2);
    put(s.board, 6, 13, "K", 3);
    s.castling[0] = [true, true];
    return s;
  }

  it("castles both ways", () => {
    const s = castleSetup();
    const castles = legalMoves(s, 0).filter((m) => m.castle);
    expect(castles.map((m) => m.castle).sort()).toEqual(["K", "Q"]);
    const k = applyMove(s, castles.find((m) => m.castle === "K")!);
    expect(k.board[backRankSquare(0, 6)]?.type).toBe("K");
    expect(k.board[backRankSquare(0, 5)]?.type).toBe("R");
    expect(k.castling[0]).toEqual([false, false]);
    const q = applyMove(s, castles.find((m) => m.castle === "Q")!);
    expect(q.board[backRankSquare(0, 2)]?.type).toBe("K");
    expect(q.board[backRankSquare(0, 3)]?.type).toBe("R");
  });

  it("cannot castle through an attacked square", () => {
    const s = castleSetup();
    put(s.board, 5, 8, "R", 2); // attacks i1 (row 13, col 8)
    expect(legalMoves(s, 0).filter((m) => m.castle).map((m) => m.castle)).toEqual(["Q"]);
  });

  it("cannot castle out of check", () => {
    const s = castleSetup();
    put(s.board, 5, 7, "R", 2);
    expect(legalMoves(s, 0).some((m) => m.castle)).toBe(false);
  });

  it("loses the right when the rook moves", () => {
    let s = castleSetup();
    s = applyMove(s, { from: sqAt(13, 10), to: sqAt(12, 10) });
    expect(s.castling[0]).toEqual([false, true]);
  });
});

describe("resignation and game end", () => {
  it("passes the turn and ends with the last player standing", () => {
    let s = newGame();
    s = resign(s);
    expect(s.alive).toEqual([false, true, true, true]);
    expect(s.turn).toBe(1);
    s = resign(s);
    s = resign(s);
    expect(s.result).toEqual({ kind: "win", winner: 3, reason: "three players out" });
  });

  it("refuses illegal moves", () => {
    const s = newGame();
    expect(() => applyMove(s, { from: sqAt(12, 7), to: sqAt(9, 7) })).toThrow();
    expect(() => applyMove(s, { from: sqAt(1, 6), to: sqAt(2, 6) })).toThrow(); // not yellow's turn
  });
});

describe("Free-for-All scoring (chess.com rules)", () => {
  it("the winner is the player with most points, not the survivor", () => {
    let s = newGame();
    s.scores = [30, 0, 0, 0];
    s = resign(s); // White (30 pts) resigns
    s = resign(s);
    s = resign(s); // Green survives with 0
    expect(s.result).toEqual({ kind: "win", winner: 0, reason: "three players out" });
    expect(standings(s)).toEqual([0, 3, 2, 1]);
  });

  it("breaks ties by survival", () => {
    let s = newGame();
    s = resign(s);
    s = resign(s);
    s = resign(s);
    expect(standings(s)).toEqual([3, 2, 1, 0]);
  });

  it("lets a leader with 21+ points claim the win when two players remain", () => {
    let s = newGame();
    s.scores = [25, 0, 0, 3];
    s = resign(s); // Red out → Blue on move
    s = resign(s); // Blue out → Yellow on move
    expect(canClaimWin(s)).toBe(false); // three players left
    s = resign(s); // ... game ends (Red 25 pts wins on points)
    expect(s.result?.kind).toBe("win");

    let t = newGame();
    t.scores = [0, 2, 0, 24];
    t = resign(t); // Red out, Blue on move
    t = resign(t); // Blue out, Yellow on move
    t.turn = 3; // Green to move, leading Yellow by 24
    expect(canClaimWin(t)).toBe(true);
    const c = claimWin(t);
    expect(c.result).toEqual({ kind: "win", winner: 3, reason: "win claimed" });
    expect(c.scores[2]).toBe(20); // the other remaining player receives 20
    expect(() => claimWin(newGame())).toThrow();
  });

  it("gives every remaining player 10 when the game is drawn by rule", () => {
    const s = withKings(emptyState(0));
    put(s.board, 12, 7, "P", 0);
    put(s.board, 5, 7, "P", 2);
    const after = applyMove(s, { from: sqAt(12, 7), to: sqAt(11, 7) });
    expect(after.result).toBeNull();
    const t = withKings(emptyState(0));
    put(t.board, 12, 8, "P", 1); // the king captures the last non-king piece, leaving only kings
    const done = applyMove(t, { from: sqAt(13, 7), to: sqAt(12, 8) });
    expect(done.result?.reason).toBe("insufficient material");
    expect(done.scores).toEqual([11, 10, 10, 10]);
  });

  it("awards a bonus for checking two kings with one move", () => {
    const s = emptyState(0);
    put(s.board, 13, 3, "K", 0);
    put(s.board, 7, 0, "K", 1);
    put(s.board, 0, 6, "K", 2);
    put(s.board, 6, 13, "K", 3);
    // A rook moving to (7,6) attacks along row 7 to Blue's king and up column 6 to Yellow's king.
    put(s.board, 12, 6, "R", 0);
    const after = applyMove(s, { from: sqAt(12, 6), to: sqAt(7, 6) });
    expect(after.scores[0]).toBe(5);
    const q = emptyState(0);
    put(q.board, 13, 3, "K", 0);
    put(q.board, 7, 0, "K", 1);
    put(q.board, 0, 6, "K", 2);
    put(q.board, 6, 13, "K", 3);
    put(q.board, 12, 6, "Q", 0);
    expect(applyMove(q, { from: sqAt(12, 6), to: sqAt(7, 6) }).scores[0]).toBe(1);
  });
});

describe("clocks", () => {
  const tc = { initial: 60_000, increment: 2_000 };

  it("starts everyone with the same time", () => {
    expect(newGame(tc).clock).toEqual({ remaining: [60_000, 60_000, 60_000, 60_000], increment: 2_000 });
    expect(newGame().clock).toBeNull();
  });

  it("charges the mover and adds the increment", () => {
    const s = applyMove(newGame(tc), { from: sqAt(12, 7), to: sqAt(10, 7) }, 5_000);
    expect(s.clock!.remaining).toEqual([57_000, 60_000, 60_000, 60_000]);
  });

  it("never goes below zero before the increment", () => {
    const s = applyMove(newGame(tc), { from: sqAt(12, 7), to: sqAt(10, 7) }, 999_999);
    expect(s.clock!.remaining[0]).toBe(2_000);
  });

  it("knocks out the player on move when their flag falls", () => {
    const s = timeout(newGame(tc));
    expect(s.alive).toEqual([false, true, true, true]);
    expect(s.eliminations[0]).toMatchObject({ player: 0, reason: "timed out", by: null });
    expect(s.clock!.remaining[0]).toBe(0);
    expect(s.turn).toBe(1);
  });

  it("ignores timeouts in untimed games", () => {
    const s = newGame();
    expect(timeout(s)).toBe(s);
  });

  it("ends the game when the last opponent times out", () => {
    let s = newGame(tc);
    s = timeout(s);
    s = timeout(s);
    s = timeout(s);
    expect(s.result).toEqual({ kind: "win", winner: 3, reason: "three players out" });
  });
});

describe("simulated games", () => {
  function invariants(s: GameState) {
    if (!s.result) {
      expect(s.alive[s.turn]).toBe(true);
      expect(legalMoves(s, s.turn).length).toBeGreaterThan(0);
    }
    for (const p of [0, 1, 2, 3] as Player[]) {
      if (s.alive[p]) expect(findKing(s.board, p)).toBeGreaterThanOrEqual(0);
    }
    for (let i = 0; i < SQUARES; i++) if (!VALID[i]) expect(s.board[i]).toBeNull();
    const ids = s.board.filter(Boolean).map((p) => p!.id);
    expect(new Set(ids).size).toBe(ids.length);
  }

  it("plays 16 random games without breaking invariants", () => {
    for (let g = 0; g < 16; g++) {
      const rand = mulberry32(g + 1);
      let s = newGame();
      let plies = 0;
      while (!s.result && plies < 1500) {
        const moves = legalMoves(s, s.turn);
        const m = moves[Math.floor(rand() * moves.length)];
        s = applyMove(s, m);
        invariants(s);
        plies++;
      }
      // Random games may legitimately run long; at most they hit the quiet-move draw.
      if (!s.result) expect(plies).toBe(1500);
    }
  }, 120_000);

  it("bots finish games", () => {
    for (let g = 0; g < 3; g++) {
      const rand = mulberry32(100 + g);
      let s = newGame();
      let plies = 0;
      while (!s.result && plies < 1200) {
        const m = chooseMove(s, g % 2 ? "hard" : "easy", rand)!;
        expect(m).not.toBeNull();
        s = applyMove(s, m);
        invariants(s);
        plies++;
      }
      expect(s.result).not.toBeNull();
    }
  }, 120_000);
});
