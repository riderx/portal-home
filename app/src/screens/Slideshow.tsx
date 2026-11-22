// Full-bleed slideshow: photos + family notes, crossfade, slow Ken Burns (off with reduced motion),
// "1 year ago today" memories, offline photo cache. Mismatched aspect ratios are shown whole
// ("contain") over a blurred copy so faces are never cropped.
import { useEffect, useMemo, useRef, useState } from "react";
import { hubUrl } from "../lib/api";
import { photoSrc } from "../lib/cache";
import { useT } from "../lib/i18n";
import { useStore } from "../lib/store";
import { zonedParts } from "../lib/time";
import type { FeedItem } from "../types";

export interface Slide {
  key: string;
  item: FeedItem;
  src: string;
  fit: "cover" | "contain";
  kb: number;
  memoryYears: number;
  isNew: boolean;
}

const reducedMotion = () => {
  try {
    return !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};

/** Years since this photo was taken if it was taken on (about) this day in a past year, else 0. */
export function memoryYears(item: FeedItem, now: number, tz: string): number {
  const when = item.takenAt || 0;
  if (!when || now - when < 300 * 86400000) return 0;
  const a = zonedParts(when, tz);
  const b = zonedParts(now, tz);
  const dayA = Date.UTC(2000, a.month - 1, a.day);
  const dayB = Date.UTC(2000, b.month - 1, b.day);
  if (Math.abs(dayA - dayB) > 1 * 86400000) return 0;
  return Math.max(1, b.year - a.year);
}

function shuffle<T>(a: T[]): T[] {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

/** New items first, then today's memories, then everything else shuffled. */
export function buildPlaylist(feed: FeedItem[], now: number, tz: string): FeedItem[] {
  const usable = feed.filter((i) => (i.kind === "photo" && i.url) || (i.kind === "note" && i.text));
  const fresh = usable.filter((i) => now - i.createdAt < 72 * 3600000);
  const mem = usable.filter((i) => !fresh.includes(i) && memoryYears(i, now, tz) > 0);
  const rest = shuffle(usable.filter((i) => !fresh.includes(i) && !mem.includes(i)));
  return [...fresh, ...mem, ...rest];
}

function loadImage(src: string, timeoutMs = 12000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const to = window.setTimeout(() => reject(new Error("timeout")), timeoutMs);
    img.onload = () => {
      clearTimeout(to);
      const dec = (img as any).decode;
      if (typeof dec === "function") dec.call(img).then(() => resolve(img), () => resolve(img));
      else resolve(img);
    };
    img.onerror = () => {
      clearTimeout(to);
      reject(new Error("load error"));
    };
    img.src = src;
  });
}

export function useSlideshow(feed: FeedItem[], opts: { paused?: boolean; filterSender?: string | null; manual?: boolean }) {
  const slideSeconds = useStore((s) => s.settings.slideSeconds) || 12;
  const tz = useStore((s) => s.settings.timezone);
  const [layers, setLayers] = useState<[Slide | null, Slide | null]>([null, null]);
  const [front, setFront] = useState(0);
  const queue = useRef<FeedItem[]>([]);
  const index = useRef(0);
  const timer = useRef<number | null>(null);
  const busy = useRef(false);
  const frontRef = useRef(0);
  frontRef.current = front;
  const history = useRef<FeedItem[]>([]);

  const filtered = useMemo(() => {
    if (!opts.filterSender) return feed;
    const f = opts.filterSender.toLowerCase();
    const m = feed.filter((i) => (i.sender || "").toLowerCase().includes(f));
    return m.length ? m : feed;
  }, [feed, opts.filterSender]);
  const filteredRef = useRef(filtered);
  filteredRef.current = filtered;
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const prepare = async (item: FeedItem): Promise<Slide | null> => {
    const now = Date.now();
    const base = { key: item.id + ":" + now, item, kb: Math.floor(Math.random() * 4), memoryYears: memoryYears(item, now, tz), isNew: now - item.createdAt < 24 * 3600000 };
    if (item.kind === "note") return { ...base, src: "", fit: "cover" };
    const net = hubUrl(item.url);
    try {
      const src = await photoSrc(item, net);
      const img = await loadImage(src);
      const ra = img.naturalWidth / Math.max(1, img.naturalHeight);
      const rs = window.innerWidth / Math.max(1, window.innerHeight);
      const mismatch = Math.max(ra / rs, rs / ra);
      return { ...base, src, fit: mismatch > 1.3 ? "contain" : "cover" };
    } catch {
      return null;
    }
  };

  const nextItem = (dir: 1 | -1): FeedItem | null => {
    const list = filteredRef.current;
    if (!list.length) return null;
    if (optsRef.current.manual) {
      const cur = layersRef.current[frontRef.current]?.item;
      let i = cur ? list.findIndex((x) => x.id === cur.id) : -1;
      i = i < 0 ? 0 : (i + dir + list.length) % list.length;
      return list[i];
    }
    if (dir === -1 && history.current.length > 1) {
      history.current.pop();
      return history.current.pop() || null;
    }
    if (index.current >= queue.current.length) {
      queue.current = buildPlaylist(list, Date.now(), tz);
      index.current = 0;
    }
    return queue.current[index.current++] || null;
  };

  const show = async (dir: 1 | -1 = 1, attempts = 0) => {
    if (busy.current) return;
    busy.current = true;
    const item = nextItem(dir);
    if (!item) {
      busy.current = false;
      return;
    }
    const slide = await prepare(item);
    busy.current = false;
    if (!slide) {
      if (attempts < 5) return show(dir, attempts + 1); // skip broken photo
      return;
    }
    history.current.push(item);
    if (history.current.length > 50) history.current.shift();
    const back = 1 - frontRef.current;
    setLayers((l) => {
      const n: [Slide | null, Slide | null] = [l[0], l[1]];
      n[back] = slide;
      return n;
    });
    // let the new layer mount at opacity 0, then fade it in
    requestAnimationFrame(() => requestAnimationFrame(() => setFront(back)));
    schedule(item.kind === "note" ? 1.5 : 1);
  };

  const schedule = (mult: number) => {
    if (timer.current != null) clearTimeout(timer.current);
    timer.current = null;
    if (optsRef.current.manual || optsRef.current.paused) return;
    timer.current = window.setTimeout(() => void show(1), Math.max(5, slideSeconds) * 1000 * mult);
  };

  // start / restart when the feed or filter changes
  useEffect(() => {
    queue.current = [];
    index.current = 0;
    void show(1);
    return () => {
      if (timer.current != null) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered.length + ":" + (filtered[0] ? filtered[0].id : ""), opts.filterSender]);

  useEffect(() => {
    if (opts.paused) {
      if (timer.current != null) clearTimeout(timer.current);
    } else schedule(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts.paused]);

  return {
    layers,
    front,
    current: layers[front],
    next: () => void show(1),
    prev: () => void show(-1),
    slideSeconds,
    empty: filtered.length === 0,
  };
}

export function SlideLayers({ layers, front, slideSeconds }: { layers: [Slide | null, Slide | null]; front: number; slideSeconds: number }) {
  const T = useT();
  const motion = !reducedMotion();
  return (
    <div className="slides" aria-hidden="true">
      {layers.map((sl, i) =>
        sl ? (
          <div key={sl.key} className={`slide ${i === front ? "is-front" : ""}`}>
            {sl.item.kind === "note" ? (
              <div className="note-wrap">
                <div className="note-card">
                  <p className="note-text">{sl.item.text}</p>
                  {sl.item.sender && <p className="note-sign">{T.noteFrom(sl.item.sender)}</p>}
                </div>
              </div>
            ) : (
              <>
                {sl.fit === "contain" && <div className="slide-blur" style={{ backgroundImage: `url("${sl.src}")` }} />}
                <div
                  className={`slide-img fit-${sl.fit} ${motion && i === front ? `kb kb${sl.kb}` : ""}`}
                  style={{ backgroundImage: `url("${sl.src}")`, animationDuration: `${slideSeconds + 4}s` }}
                />
              </>
            )}
          </div>
        ) : null,
      )}
    </div>
  );
}
