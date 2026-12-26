# 3ToDie — four-player chess

A polished, single-page four-player chess game for the browser. Play pass-and-play with friends on one screen, take on bots, or mix both.

## Features

- **160-square cross board** — Red, Blue, Yellow and Green by default, clockwise turn order. Eight colour themes, each a full set of board and army colours: RGBY (default), Classic, Vintage, Jewel, Pastel, Terracotta, Rose & Sage, Dusk. Each was measured so the armies stay distinct and visible on their board.
- **Complete rules engine** — check, checkmate, stalemate, castling on both sides, promotion (with piece choice) on the 8th rank, king capture, grey "dead" armies, scoring, fifty-move and insufficient-material draws.
- **Bots** — easy and hard, running locally.
- **Design** — classic flat cburnett pieces in each player's colour, smooth move animations, click *or* drag to move, board that rotates to face the player on move, synthesized sound effects, responsive, with an edge-to-edge board on phones.
- **Time control** — no clock, 1|1, 3|2, 5|3, 10|5 or 15|10 (minutes | seconds added per move). Running out of time knocks you out. Online, the host's clock is authoritative.
- **Online multiplayer** — host a room, share the link, friends are seated as they arrive; open seats are filled by bots.
- **Review** earlier positions with ‹ › (or ← →, or click a move), resign (with confirm), pause for all-bot games, and automatic save/resume across reloads. There is no undo.

## Online play (no server of our own)

The site is plain static files; online games need no backend to run or pay for.

- **Messages travel through public [Nostr](https://nostr.com) relays**: ordinary WebSockets on port 443, so they work on mobile data, school and office Wi-Fi, anywhere a website loads. Every message goes to six independently run relays at once, and a room keeps working while two browsers share any one of them.
- **They are encrypted and signed.** The key comes from the room code, so anyone with the code can join and read the room, and nobody else can. Each player's id is their public key, so nobody can move for someone else. Messages are sent as "ephemeral" events, which relays pass on without storing.
- **A direct WebRTC link is used when one can be made**, only to shave off latency. Nothing depends on it.
- The **host's browser is the referee**: it checks every move with the same rules engine, runs the bots and keeps the clocks.
- **Lost messages repair themselves**: the host numbers every change, guests notice gaps and ask for a fresh copy, and moves are re-sent until acknowledged (`src/net/online.ts`).
- Invite links look like `https://…/#/room/ABC123`. Guests are seated automatically, and may arrive before the host does. Anyone who reloads gets their seat back; a host who reloads reopens the same room.
- **If the host leaves mid-game, the game goes on.** Every browser holds the whole game, so another player's takes over as referee: at once if the host pressed Leave, within seconds if they closed the page, after about 20 seconds if they vanished. If the old host returns they are a guest, in their old seat.
- While a player is away a bot moves for them, until they're back. In the lobby nobody takes over: the room waits for its host.
- A game does need at least one browser open. If everyone leaves, it stops until the last host reopens the page.

Build-time options:

| Variable | Purpose |
|---|---|
| `VITE_RELAYS` | Comma-separated `wss://` relays to use instead of the built-in six |
| `VITE_TURN_URLS`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL` | Optional TURN server for direct links (not needed) |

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
npm test           # rules, simulated full games, online play over a lossy network
npm run build      # type-check + production build into dist/
```

Piece artwork: the "cburnett" set by Colin M.L. Burnett (Wikimedia Commons), used under the BSD license and recoloured per player — see `LICENSES/cburnett-pieces.txt`.

Built with React 19, TypeScript and Vite. The rules engine (`src/engine`) is framework-free and fully unit-tested.
