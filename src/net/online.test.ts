import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseMove } from "../engine/bot";
import { current } from "../game/store";
import type { RelayEvent } from "./crypto";
import { createIdentity, roomKeys, seal, unseal } from "./crypto";
import { setBusFactory } from "./mesh";
import { type AnyRoom, ClientRoom, HostRoom, decodeAction, encodeAction, normalizeCode } from "./online";

/** An in-memory relay that can lose, delay, reorder and repeat messages, or go down. */
const net = { loss: 0, delay: 20, jitter: 0, repeat: 0 };
let nodes: { topic: string; get: (e: RelayEvent) => void; status: () => void; up: boolean }[] = [];
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

setBusFactory((topic, get, status) => {
  const node = { topic, get, status, up: false };
  nodes.push(node);
  setTimeout(() => {
    node.up = true;
    status();
  }, 50);
  return {
    ready: () => node.up,
    kick: () => {},
    close: () => {
      nodes = nodes.filter((n) => n !== node);
    },
    publish(e) {
      if (!node.up) return;
      for (const n of nodes) {
        if (n.topic !== topic) continue;
        for (let i = 0; i < (rnd() < net.repeat ? 2 : 1); i++) {
          if (rnd() >= net.loss) setTimeout(() => n.up && n.get(e), net.delay + rnd() * net.jitter);
        }
      }
    },
  };
});

let rooms: AnyRoom[] = [];
const track = <T extends AnyRoom>(r: T): T => (rooms.push(r), r);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const plies = (r: AnyRoom) => r.view.session?.actions.length ?? -1;

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(net, { loss: 0, delay: 20, jitter: 0, repeat: 0 });
  seed = 7;
});
afterEach(async () => {
  for (const r of rooms) r.leave();
  rooms = [];
  await wait(1000);
  vi.useRealTimers();
});

/** Whoever is on move plays; bots are run by the host, as in the app. */
function playOne(all: AnyRoom[]) {
  const host = all[0];
  const s = host.view.session!;
  const state = current(s);
  const seat = s.seats[state.turn];
  const actor = seat.kind === "human" ? all.find((r) => r.view.myId === seat.owner)! : host;
  const mine = actor.view.session!;
  if (mine.actions.length !== s.actions.length || state.result) return;
  const move = chooseMove(current(mine), "easy");
  if (move) actor.submit({ type: "move", move }, mine.actions.length);
}

describe("online rooms", () => {
  it("pairs a guest within a second and seats them", async () => {
    const host = track(new HostRoom("Ann"));
    const guest = track(new ClientRoom(host.view.code, "Bob"));
    await wait(1000);
    expect(guest.view.status).toBe("online");
    expect(host.view.members.map((m) => m.name)).toEqual(["Ann", "Bob"]);
    expect(guest.view.slots[1]).toEqual({ kind: "player", owner: guest.view.myId });
  });

  it("lets a guest arrive long before the host", async () => {
    const guest = track(new ClientRoom("ABC234", "Bob"));
    await wait(5 * 60_000);
    expect(guest.view).toMatchObject({ status: "connecting", stage: "host-away" });
    const host = track(new HostRoom("Ann", { code: "ABC234" }));
    await wait(3000);
    expect(guest.view.status).toBe("online");
    expect(host.view.members).toHaveLength(2);
  });

  it("plays in step over a very bad network", async () => {
    Object.assign(net, { loss: 0.35, delay: 80, jitter: 900, repeat: 0.3 });
    const host = track(new HostRoom("Ann"));
    const guests = ["Bob", "Cat", "Dan"].map((n) => track(new ClientRoom(host.view.code, n)));
    const all = [host, ...guests];
    await wait(30_000);
    expect(all.every((r) => r.view.status === "online")).toBe(true);
    expect(host.view.slots.every((s) => s.kind === "player")).toBe(true);
    host.start();
    for (let i = 0; i < 150; i++) {
      await wait(1000);
      playOne(all);
    }
    expect(plies(host)).toBeGreaterThan(20);
    net.loss = 0;
    await wait(15_000);
    for (const g of guests) expect(g.view.session!.actions).toEqual(host.view.session!.actions);
  }, 30_000);

  it("notices a dropped guest, keeps the seat, and resumes", async () => {
    const host = track(new HostRoom("Ann"));
    const guest = track(new ClientRoom(host.view.code, "Bob"));
    await wait(1000);
    host.start();
    await wait(500);
    const node = nodes[1];
    node.up = false;
    node.status();
    await wait(40_000);
    expect(host.view.members[1].connected).toBe(false);
    expect(guest.view.status).toBe("reconnecting");
    playOne([host, guest]);
    node.up = true;
    node.status();
    await wait(4000);
    expect(guest.view.status).toBe("online");
    expect(plies(guest)).toBe(1);
    expect(host.view.members[1].connected).toBe(true);
    expect(host.view.session!.seats[1].owner).toBe(guest.view.myId);
  });

  it("refuses moves for someone else's army and puts the guest right", async () => {
    const host = track(new HostRoom("Ann"));
    const guest = track(new ClientRoom(host.view.code, "Bob"));
    await wait(1000);
    host.start();
    await wait(500);
    const move = chooseMove(current(guest.view.session!), "easy")!;
    guest.submit({ type: "move", move }, 0); // it is Ann's turn
    expect(plies(guest)).toBe(1);
    await wait(3000);
    expect(plies(host)).toBe(0);
    expect(plies(guest)).toBe(0);
  });

  it("tells guests when the host closes the room", async () => {
    const host = track(new HostRoom("Ann"));
    const guest = track(new ClientRoom(host.view.code, "Bob"));
    await wait(1000);
    host.leave();
    await wait(500);
    expect(guest.view.status).toBe("closed");
  });
});

describe("messages", () => {
  it("can only be read with the room code, and not altered", () => {
    const me = createIdentity();
    const keys = roomKeys("ABC234");
    const e = seal({ hi: 1 }, keys, me, Date.now());
    expect(unseal(e, keys)).toEqual({ hi: 1 });
    expect(unseal(e, roomKeys("ABC235"))).toBeNull();
    expect(unseal({ ...e, pubkey: createIdentity().id }, keys)).toBeNull();
  });

  it("round-trips actions", () => {
    for (const a of [
      { type: "move" as const, move: { from: 3, to: 9, promotion: "Q" as const }, elapsed: 120 },
      { type: "move" as const, move: { from: 0, to: 9 } },
      { type: "resign" as const },
      { type: "claim" as const },
    ])
      expect(decodeAction(encodeAction(a))).toEqual(a);
  });

  it("accepts a pasted invite link as a code", () => {
    expect(normalizeCode("https://x.io/3ToDie/#/room/abc234")).toBe("ABC234");
  });
});
