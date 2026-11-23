// Full-bleed slideshow: photos, videos (muted autoplay) + family notes, crossfade, slow Ken Burns (off with
// reduced motion), "1 year ago today" memories, offline photo cache. A photo much narrower than the screen
// (portrait on the landscape Portal) is shown as a collage with 1-2 other photos of the same shape, so the
// screen is filled; when there is no partner it is shown whole ("contain") over a blurred copy.
import { useEffect, useMemo, useRef, useState } from "react";
import { hubUrl } from "../lib/api";
import { photoSrc, videoSrc } from "../lib/cache";
import { useT } from "../lib/i18n";
import { useStore } from "../lib/store";
import { Avatar } from "../components/Avatar";
import { zonedParts } from "../lib/time";
import type { FeedItem } from "../types";

export interface Tile {
  item: FeedItem;
  src: string;
}

export interface Slide {
  key: string;
  item: FeedItem;
  src: string;
  fit: "cover" | "contain";
  /** 2-3 photos side by side when one alone cannot fill the screen. */
  tiles?: Tile[];
  /** Muted autoplay video (item.videoUrl). */
  video?: string | null;
  seconds?: number;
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
  // Text messages leave the frame once read or answered (still available by voice); photos always stay.
  const usable = feed.filter((i) => (i.kind === "photo" && i.url) || (i.kind === "note" && i.text && !i.read));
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

  const screenRatio = () => window.innerWidth / Math.max(1, window.innerHeight);
  /** How many photos of this shape fit side by side (1 = it fills the screen well enough alone). */
  const tilesFor = (ratio: number) => {
    const rs = screenRatio();
    if (ratio / rs > 0.77) return 1;
    return Math.max(2, Math.min(3, Math.round(rs / ratio)));
  };
  const knownRatio = (i: FeedItem) => (i.width && i.height ? i.width / i.height : 0);

  /** Take up to `count` upcoming photos of a similar shape out of the play queue. */
  const takeCompanions = (ratio: number, count: number): FeedItem[] => {
    const got: FeedItem[] = [];
    const q = queue.current;
    for (let k = index.current; k < Math.min(q.length, index.current + 30) && got.length < count; k++) {
      const c = q[k];
      const r = knownRatio(c);
      if (c.kind !== "photo" || c.videoUrl || !c.url || !r) continue;
      if (r / ratio < 0.7 || r / ratio > 1.4) continue;
      got.push(c);
      q.splice(k, 1);
      k--;
    }
    return got;
  };

  const loadTile = async (item: FeedItem): Promise<{ src: string; ratio: number } | null> => {
    try {
      const src = await photoSrc(item, hubUrl(item.url));
      const img = await loadImage(src);
      return { src, ratio: img.naturalWidth / Math.max(1, img.naturalHeight) };
    } catch {
      return null;
    }
  };

  const prepare = async (item: FeedItem): Promise<Slide | null> => {
    const now = Date.now();
    const base = { key: item.id + ":" + now, item, kb: Math.floor(Math.random() * 4), memoryYears: memoryYears(item, now, tz), isNew: now - item.createdAt < 24 * 3600000 };
    if (item.kind === "note") return { ...base, src: "", fit: "cover" };
    const first = await loadTile(item);
    if (!first) return null;
    const rs = screenRatio();
    const mismatch = Math.max(first.ratio / rs, rs / first.ratio);
    if (item.videoUrl) {
      const secs = Math.min(45, Math.max(slideSeconds, (item.durationMs || 0) / 1000 + 0.5));
      let video: string | null = null;
      try {
        video = await videoSrc(item, item.videoUrl);
      } catch {
        video = null; // show the poster as a photo instead
      }
      return { ...base, src: first.src, fit: mismatch > 1.15 ? "contain" : "cover", video, seconds: video ? secs : slideSeconds };
    }
    const n = optsRef.current.manual ? 1 : tilesFor(first.ratio);
    if (n > 1) {
      const tiles: Tile[] = [{ item, src: first.src }];
      for (const c of takeCompanions(first.ratio, n - 1)) {
        const t = await loadTile(c);
        if (t) tiles.push({ item: c, src: t.src });
      }
      if (tiles.length > 1) return { ...base, src: first.src, fit: "cover", tiles, seconds: slideSeconds * 1.4 };
    }
    return { ...base, src: first.src, fit: mismatch > 1.3 ? "contain" : "cover" };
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
      schedule(15); // network trouble: try again soon instead of stopping for good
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
    schedule(slide.seconds || (item.kind === "note" ? 1.5 : 1) * slideSeconds);
  };

  const schedule = (seconds: number) => {
    if (timer.current != null) clearTimeout(timer.current);
    timer.current = null;
    if (optsRef.current.manual || optsRef.current.paused) return;
    timer.current = window.setTimeout(() => void show(1), Math.max(5, seconds) * 1000);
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
    // also restart when a message gets read/answered, so it leaves the screen right away
  }, [filtered.length + ":" + (filtered[0] ? filtered[0].id : "") + ":" + filtered.filter((i) => i.read).length, opts.filterSender]);

  useEffect(() => {
    if (opts.paused) {
      if (timer.current != null) clearTimeout(timer.current);
    } else schedule(layersRef.current[frontRef.current]?.seconds || slideSeconds);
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
                  {sl.item.sender && <NoteSign sender={sl.item.sender} label={T.noteFrom(sl.item.sender)} />}
                </div>
              </div>
            ) : sl.tiles && sl.tiles.length > 1 ? (
              <div className="slide-grid">
                {sl.tiles.map((t, k) => (
                  <div key={t.item.id} className="slide-tile">
                    <div
                      className={`slide-img fit-cover ${motion && i === front ? `kb kb${(sl.kb + k) % 4}` : ""}`}
                      style={{ backgroundImage: `url("${t.src}")`, animationDuration: `${(sl.seconds || slideSeconds) + 4}s` }}
                    />
                  </div>
                ))}
              </div>
            ) : sl.video ? (
              <>
                {sl.fit === "contain" && <div className="slide-blur" style={{ backgroundImage: `url("${sl.src}")` }} />}
                <SlideVideo src={sl.video} poster={sl.src} fit={sl.fit} playing={i === front} />
              </>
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

/** Muted, inline autoplay. 720p stream, falls back to 360p, then to the poster image. */
function SlideVideo({ src, poster, fit, playing }: { src: string; poster: string; fit: "cover" | "contain"; playing: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [url, setUrl] = useState(src);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = true; // the attribute alone is not reliable in React
    if (playing) v.play().catch(() => undefined);
    else v.pause();
  }, [playing, url]);
  return (
    <video
      ref={ref}
      className={`slide-video fit-${fit}`}
      src={url}
      poster={poster}
      muted
      autoPlay
      playsInline
      preload="auto"
      onError={() => {
        if (url.endsWith("=m22")) setUrl(url.replace(/=m22$/, "=m18"));
      }}
    />
  );
}

/** "— Martin" under a family note, with the sender's photo when we know them. */
function NoteSign({ sender, label }: { sender: string; label: string }) {
  const c = useStore((s) => s.contacts.find((x) => x.name.toLowerCase() === sender.toLowerCase()) || null);
  return (
    <div className="note-from">
      {c && <Avatar contact={c} size="calc(var(--avatar) * 0.8)" />}
      <p className="note-sign">{label}</p>
    </div>
  );
}
