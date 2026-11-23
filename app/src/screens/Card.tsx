// Visual shown next to a spoken answer (assistant tool show_card). Large, high-contrast, readable from 2 m.
// Weather cards fetch their own data (Open-Meteo, no key) for where the Portal is.
import { type ReactElement, useEffect, useState } from "react";
import { Icon } from "../components/Icon";
import { locale } from "../lib/i18n";
import { useStore } from "../lib/store";
import { kindOf, openMeteo } from "../lib/weather";
import qrcode from "qrcode-generator";
import type { Card } from "../types";

interface Day {
  date: string;
  code: number;
  min: number;
  max: number;
  rain: number;
}
interface Hour {
  time: string;
  temp: number;
  code: number;
}

function useForecast(kind: Card["kind"]) {
  const { lat, lon } = useStore((s) => s.settings);
  const [days, setDays] = useState<Day[] | null>(null);
  const [hours, setHours] = useState<Hour[] | null>(null);
  useEffect(() => {
    if (!lat && !lon) return;
    if (kind !== "weather_week" && kind !== "weather_today") return;
    const query =
      `latitude=${lat}&longitude=${lon}&timezone=auto` +
      (kind === "weather_week"
        ? "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=7"
        : "&hourly=temperature_2m,weather_code&forecast_hours=24");
    let alive = true;
    openMeteo(query)
      .then((j) => {
        if (!alive) return;
        if (kind === "weather_week")
          setDays(
            j.daily.time.map((d: string, i: number) => ({
              date: d,
              code: j.daily.weather_code[i],
              min: j.daily.temperature_2m_min[i],
              max: j.daily.temperature_2m_max[i],
              rain: j.daily.precipitation_probability_max?.[i] ?? 0,
            })),
          );
        else
          setHours(
            j.hourly.time
              .map((t: string, i: number) => ({ time: t, temp: j.hourly.temperature_2m[i], code: j.hourly.weather_code[i] }))
              .filter((_: Hour, i: number) => i % 3 === 0),
          );
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [kind, lat, lon]);
  return { days, hours };
}

const icon = (code: number, night = false) => {
  const k = kindOf(code);
  return k === "clear" && night ? "clearNight" : k;
};

/** One column per day, every row aligned: day · icon · max · min · rain (always the same height). */
function WeatherWeek({ days }: { days: Day[] }) {
  const fr = locale().startsWith("fr");
  return (
    <div className="card-week">
      {days.map((d, i) => {
        const date = new Date(d.date + "T12:00:00");
        const name = i === 0 ? (fr ? "Auj." : "Today") : date.toLocaleDateString(locale(), { weekday: "short" }).replace(".", "");
        return (
          <div key={d.date} className={`card-day ${i === 0 ? "is-today" : ""}`}>
            <div className="card-day-name">{name}</div>
            <Icon name={icon(d.code) as any} className="card-day-icon" />
            <div className="card-day-max">{Math.round(d.max)}°</div>
            <div className="card-day-min">{Math.round(d.min)}°</div>
            <div className="card-day-rain">{d.rain >= 30 ? `${d.rain}%` : "\u00a0"}</div>
          </div>
        );
      })}
    </div>
  );
}

function WeatherToday({ hours }: { hours: Hour[] }) {
  return (
    <div className="card-hours">
      {hours.slice(0, 8).map((h) => {
        const hr = Number(h.time.slice(11, 13));
        return (
          <div key={h.time} className="card-hour">
            <div className="card-hour-time">{hr}h</div>
            <Icon name={icon(h.code, hr < 7 || hr >= 20) as any} className="card-day-icon" />
            <div className="card-hour-temp">{Math.round(h.temp)}°</div>
          </div>
        );
      })}
    </div>
  );
}

/** QR code (dark modules on a light tile so phones scan it easily). */
function Qr({ text }: { text: string }) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  return (
    <div className="card-qr">
      <svg viewBox={`-2 -2 ${n + 4} ${n + 4}`} shapeRendering="crispEdges" aria-label="QR code">
        <rect x="-2" y="-2" width={n + 4} height={n + 4} fill="#fff" />
        <path d={d} fill="#111" />
      </svg>
    </div>
  );
}

function Chart({ card }: { card: Card }) {
  const pts = card.points || [];
  const max = Math.max(1, ...pts.map((p) => Math.abs(p.value)));
  return (
    <div className="card-chart">
      {pts.map((p, i) => (
        <div key={i} className="card-bar">
          <div className="card-bar-value">
            {Number.isInteger(p.value) ? p.value : p.value.toFixed(1)}
            {card.unit ? <small> {card.unit}</small> : null}
          </div>
          <div className="card-bar-track">
            <span style={{ height: `${(Math.abs(p.value) / max) * 100}%` }} />
          </div>
          <div className="card-bar-label">{p.label}</div>
        </div>
      ))}
    </div>
  );
}

export function CardView({ card }: { card: Card }) {
  const { days, hours } = useForecast(card.kind);
  const city = useStore((s) => s.settings.city);
  let body: ReactElement | null = null;
  switch (card.kind) {
    case "weather_week":
      body = days ? <WeatherWeek days={days} /> : <div className="card-loading" />;
      break;
    case "weather_today":
      body = hours ? <WeatherToday hours={hours} /> : <div className="card-loading" />;
      break;
    case "chart":
      body = <Chart card={card} />;
      break;
    case "invite":
      body = card.value ? <Qr text={card.value} /> : null;
      break;
    case "big_number":
      body = (
        <div className="card-big">
          {card.value}
          {card.unit ? <small> {card.unit}</small> : null}
        </div>
      );
      break;
    case "list":
    case "text":
      body = (
        <ul className={`card-list ${card.kind === "text" ? "is-text" : ""}`}>
          {(card.items || []).map((it, i) => (
            <li key={i}>
              <span className="card-list-label">{it.label}</span>
              {it.value && <span className="card-list-value">{it.value}</span>}
              {it.detail && <span className="card-list-detail">{it.detail}</span>}
            </li>
          ))}
        </ul>
      );
      break;
  }
  // Never repeat the city: only add it when the title does not already say it.
  const isWeather = card.kind === "weather_week" || card.kind === "weather_today";
  const subtitle = card.subtitle || (isWeather && city && !card.title.toLowerCase().includes(city.toLowerCase()) ? city : null);
  const [imgOk, setImgOk] = useState(true);
  useEffect(() => setImgOk(true), [card.imageUrl]);
  const showImg = !!card.imageUrl && imgOk && !isWeather;
  return (
    <section className={`card card-${card.kind} ${showImg ? "has-image" : ""}`} aria-live="polite">
      <h2 className="card-title">{card.title}</h2>
      {subtitle && <p className="card-subtitle">{subtitle}</p>}
      {showImg && <img className="card-image" src={card.imageUrl!} alt="" onError={() => setImgOk(false)} />}
      {body}
    </section>
  );
}
