import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseMove } from "../engine/bot";
import { current } from "../game/store";
import type { RelayEvent } from "./crypto";
import { createIdentity, roomKeys, seal, unseal } from "./crypto";
import { setBusFactory } from "./mesh";
import { type AnyRoom, ClientRoom, HostRoom, decodeAction, encodeAction, normalizeCode } from "./online";

/** An in-memory relay that can lose, delay, reorder and repeat messages, or go down. */
const net = { loss: 0, delay: 20, jitter: 0, repeat: 0 };
let nodes: { topic: string; get: (e: RelayEvent) => void; status: () => void; up: boolean; mute?: boolean }[] = [];
/** Like some real relays, new subscribers get the last few messages again. */
let recent: { topic: string; e: RelayEvent }[] = [];
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

setBusFactory((topic, get, status) => {
  const node: (typeof nodes)[number] = { topic, get, status, up: false };
  nodes.push(node);
  setTimeout(() => {
    node.up = true;
    status();
    for (const r of recent) if (r.topic === topic) get(r.e);
  }, 50);
  return {
    ready: () => node.up,
    kick: () => {},
    close: () => {
      nodes = nodes.filter((n) => n !== node);
    },
    publish(e) {
      if (!node.up || node.mute) return;
      recent = [...recent.slice(-30), { topic, e }];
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
const track = <T extends AnyRoom>(r: T): T => {
  rooms.push(r);
  const follow = (at: AnyRoom) => {
    at.onReplace = (next) => {
      rooms[rooms.indexOf(at)] = next;
      follow(next);
    };
  };
  follow(r);
  return r;
};
const node = (r: AnyRoom) => nodes.filter((n) => n.topic === nodes[0].topic)[rooms.indexOf(r)];
const cut = (n: (typeof nodes)[number], up: boolean) => {
  n.up = up;
  n.status();
};
const hosts = () => rooms.filter((r) => r.view.role === "host");
const party = async () => {
  const host = track(new HostRoom("Ann"));
  for (const n of ["Bob", "Cat", "Dan"]) track(new ClientRoom(host.view.code, n));
  await wait(1500);
  host.start();
  await wait(1000);
};
const playFor = async (seconds: number) => {
  for (let i = 0; i < seconds; i++) {
    await wait(1000);
    const h = hosts().filter((r) => r.view.settled && r.view.status === "online");
    if (h.length === 1) playOne([h[0], ...rooms.filter((r) => r !== h[0] && r.view.status === "online")]);
  }
};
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
  const actor = seat.kind === "human" ? all.find((r) => r.view.myId === seat.owner) : host;
  if (!actor) return; // away
  const mine = actor.view.session;
  if (!mine || mine.actions.length !== s.actions.length || state.result) return;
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

  it("doesn't mistake news about others for being let in", async () => {
    const host = track(new HostRoom("Ann"));
    await wait(200);
    const cat = track(new ClientRoom(host.view.code, "Cat"));
    node(cat).mute = true; // the host can't hear Cat yet, but Cat hears the room
    track(new ClientRoom(host.view.code, "Bob"));
    await wait(1500);
    expect(host.view.members).toHaveLength(2);
    expect(cat.view.status).toBe("connecting");
    node(cat).mute = false;
    await wait(3000);
    expect(cat.view.status).toBe("online");
    expect(host.view.members).toHaveLength(3);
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

  it("plays on without a host who vanished, and gives them their seat back", async () => {
    await party();
    const ann = rooms[0].view.myId;
    const old = node(rooms[0]);
    await playFor(6);
    const before = plies(rooms[0]);
    cut(old, false);
    await playFor(90);
    const now = hosts().filter((r) => r.view.myId !== ann);
    expect(now).toHaveLength(1);
    expect(plies(now[0])).toBeGreaterThan(before + 15); // Ann's turns included
    expect(plies(rooms[0])).toBe(before); // held while offline
    cut(old, true);
    await playFor(10);
    expect(rooms[0].view).toMatchObject({ role: "client", status: "online", myId: ann });
    expect(rooms[0].mine(0)).toBe(true);
    expect(hosts()).toHaveLength(1);
    await wait(3000);
    for (const r of rooms) expect(r.view.session!.actions).toEqual(hosts()[0].view.session!.actions);
  }, 30_000);

  it("hands over at once when the host leaves on purpose, again and again", async () => {
    await party();
    for (let left = 3; left >= 1; left--) {
      const h = hosts()[0];
      rooms = rooms.filter((r) => r !== h);
      h.leave();
      await wait(3000);
      expect(hosts()).toHaveLength(1);
      expect(rooms).toHaveLength(left);
      const n = plies(hosts()[0]);
      await playFor(12);
      expect(plies(hosts()[0])).toBeGreaterThan(n + 2);
    }
  }, 30_000);

  it("ends up with one host even when everyone loses touch", async () => {
    Object.assign(net, { loss: 0.3, delay: 60, jitter: 500 });
    await party();
    await wait(10_000);
    net.loss = 1;
    await wait(60_000); // each believes the others are gone
    expect(hosts().length).toBeGreaterThan(1);
    net.loss = 0.2;
    await wait(40_000);
    net.loss = 0;
    await wait(15_000);
    expect(hosts()).toHaveLength(1);
    expect(rooms.every((r) => r.view.status === "online")).toBe(true);
    for (const r of rooms) expect(r.view.session!.actions).toEqual(hosts()[0].view.session!.actions);
  }, 30_000);

  it("keeps the host while a guest's own connection drops", async () => {
    await party();
    const bob = node(rooms[1]);
    cut(bob, false);
    await wait(60_000);
    cut(bob, true);
    await wait(8000);
    expect(hosts()).toEqual([rooms[0]]);
    expect(rooms[1].view.status).toBe("online");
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
