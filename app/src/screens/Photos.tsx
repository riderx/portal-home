import { Button } from "../components/Button";
import { useT } from "../lib/i18n";
import { go, useStore } from "../lib/store";
import { SlideLayers, useSlideshow } from "./Slideshow";

/** Browse photos one at a time with three big buttons. No swiping needed. */
export function Photos() {
  const T = useT();
  const feed = useStore((s) => s.feed);
  const sender = useStore((s) => s.photosSender);
  const photos = feed.filter((i) => i.kind === "photo" || i.kind === "note");
  const show = useSlideshow(photos, { manual: true, filterSender: sender });
  const cur = show.current;
  return (
    <div className="screen photos">
      <SlideLayers layers={show.layers} front={show.front} slideSeconds={show.slideSeconds} />
      <div className="shade-bottom is-dock" />
      {show.empty && (
        <div className="home-empty">
          <p className="home-empty-sub">{T.noPhotos}</p>
        </div>
      )}
      {cur && (
        <div className="caption-block is-raised">
          {cur.memoryYears > 0 && <div className="pill pill-memory">{T.yearsAgo(cur.memoryYears)}</div>}
          {cur.item.kind === "photo" && cur.item.caption && <p className="caption">{cur.item.caption}</p>}
          {cur.item.kind === "photo" && cur.item.sender && <p className="caption-from">{T.from(cur.item.sender)}</p>}
        </div>
      )}
      <nav className="bar bar-bottom bar-3">
        <Button icon="prev" label={T.previous} onPress={show.prev} disabled={show.empty} />
        <Button icon="home" label={T.home} tone="accent" onPress={() => go("home")} />
        <Button icon="next" label={T.next} onPress={show.next} disabled={show.empty} />
      </nav>
    </div>
  );
}
