/**
 * Timers that keep time in a background tab. Browsers slow a hidden page's own timers to
 * as little as one tick a minute, which would stall a host's bots, clocks and heartbeat
 * as soon as they looked at another tab. Worker timers are not slowed down.
 */
type Entry = { fn: () => void; repeat: boolean };

const entries = new Map<number, Entry>();
let nextId = 1;
let worker: Worker | null | undefined;

const SOURCE = `const h=new Map();onmessage=({data:[op,id,ms]})=>{
if(op==="t")h.set(id,setTimeout(()=>{h.delete(id);postMessage(id)},ms));
else if(op==="i")h.set(id,setInterval(()=>postMessage(id),ms));
else{clearTimeout(h.get(id));clearInterval(h.get(id));h.delete(id)}}`;

function fire(id: number) {
  const e = entries.get(id);
  if (!e) return;
  if (!e.repeat) entries.delete(id);
  e.fn();
}

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([SOURCE], { type: "text/javascript" })));
    worker.onmessage = (e: MessageEvent<number>) => fire(e.data);
  } catch {
    worker = null;
  }
  return worker;
}

const native = new Map<number, ReturnType<typeof setTimeout>>();

function start(fn: () => void, ms: number, repeat: boolean): number {
  const id = nextId++;
  entries.set(id, { fn, repeat });
  const w = getWorker();
  if (w) w.postMessage([repeat ? "i" : "t", id, ms]);
  else native.set(id, repeat ? setInterval(() => fire(id), ms) : setTimeout(() => fire(id), ms));
  return id;
}

export const setTimer = (fn: () => void, ms: number) => start(fn, ms, false);
export const setTicker = (fn: () => void, ms: number) => start(fn, ms, true);

export function clearTimer(id: number) {
  if (!entries.delete(id)) return;
  worker?.postMessage(["c", id]);
  clearTimeout(native.get(id));
  native.delete(id);
}
