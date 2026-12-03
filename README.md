# 3ToDie — four-player chess

A polished, single-page four-player chess game for the browser. Play pass-and-play with friends on one screen, take on bots, or mix both.

## Features

- **160-square cross board** — Red, Blue, Yellow and Green by default, clockwise turn order. Eight colour themes, each a full set of board and army colours: RGBY (default), Classic, Vintage, Jewel, Pastel, Terracotta, Rose & Sage, Dusk. Each was measured so the armies stay distinct and visible on their board.
- **Complete rules engine** — check, checkmate, stalemate, castling on both sides, promotion (with piece choice) on the 8th rank, king capture, grey "dead" armies, scoring, fifty-move and insufficient-material draws.
- **Bots** — easy and hard, running locally.
- **Design** — classic flat cburnett pieces in each player's colour, smooth move animations, click *or* drag to move, board that rotates to face the player on move, per-player ambient glow, synthesized sound effects, responsive, with an edge-to-edge board on phones.
- **Time control** — no clock, 1|1, 3|2, 5|3, 10|5 or 15|10 (minutes | seconds added per move). Running out of time knocks you out. Online, the host's clock is authoritative.
- **Online multiplayer** — host a room, share the link, friends take seats; open seats are filled by bots.
- **Review** earlier positions with ‹ › (or ← →, or click a move), resign (with confirm), pause for all-bot games, and automatic save/resume across reloads. There is no undo.

## Online play (no server needed)

Online games run entirely in the players' browsers, so the site stays a plain static site:

- Browsers connect **directly to each other** over WebRTC using [PeerJS](https://peerjs.com). The free public PeerJS broker only introduces the browsers; moves never pass through it.
- The **host's browser is the referee**: it checks every move with the same rules engine, runs the bots, and relays positions to everyone.
- Invite links look like `https://…/#/room/ABC123`. Guests who reload rejoin automatically and keep their seat; a host who reloads reopens the same room.
- If a player drops mid-game the host sees **Hand to bot**. If the host closes the tab, the game pauses until they come back (their game is saved in the browser).
- A small share of networks (strict corporate firewalls, some VPNs) block direct connections. PeerJS falls back to its public relay, which covers most of these cases.

To use your own PeerJS server instead of the public one, build with
`VITE_PEER_HOST=…`, `VITE_PEER_PORT=…`, `VITE_PEER_PATH=…`, `VITE_PEER_SECURE=true|false`.

## Hosting on GitHub Pages

The build is fully static (relative asset paths, hash-based room links), so any static host works.

1. Push the repo to GitHub. A workflow (`.github/workflows/`) tests, builds and deploys on every push to `main`.
2. In the repo go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. The site appears at `https://<user>.github.io/<repo>/`.

GitHub Pages is free for public repos; private repos need a paid GitHub plan.

## Rules summary

Free-for-All rules as on chess.com: **the player with the most points wins.**

| | |
|---|---|
| Game end | When three players are out. With two left, a player 21+ points ahead can claim the win (the other gets 20). A fifty-move or kings-only draw ends the game and gives every remaining player 10. |
| Elimination | No legal move on your turn: checkmated if in check, otherwise stalemated. An exposed king can be captured. Resigning or running out of time also knocks you out. |
| Grey pieces | Eliminated players' pieces stay as inert obstacles, captured for 0 points. |
| Scoring | P 1 · N 3 · B 5 · R 5 · Q 9 · promoted piece 1 · checkmate or king capture 20 · being stalemated 20 (to the stalemated player) · checking two kings 5 (1 with a queen), three kings 20 (5 with a queen). |
| Ties | Broken by survival: whoever stayed in longer places higher. |
| Differences from chess.com | No en passant; promotion offers a choice of piece (all promoted pieces score 1); a resigned king turns grey instead of wandering randomly. |

## Development

```bash
npm install
npm run dev        # local dev server
npm test           # engine tests (rules + simulated full games)
npm run build      # type-check + production build into dist/
```

Piece artwork: the "cburnett" set by Colin M.L. Burnett (Wikimedia Commons), used under the BSD license and recoloured per player — see `LICENSES/cburnett-pieces.txt`.

Built with React 19, TypeScript and Vite. The rules engine (`src/engine`) is framework-free and fully unit-tested.
