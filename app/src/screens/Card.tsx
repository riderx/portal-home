// Visual shown next to a spoken answer (assistant tool show_card). Large, high-contrast, readable from 2 m.
// Weather cards fetch their own data (Open-Meteo, no key) for where the Portal is.
import { type ReactElement, useEffect, useState } from "react";
import { Icon } from "../components/Icon";
import { locale } from "../lib/i18n";
import { useStore } from "../lib/store";
import { kindOf } from "../lib/weather";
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
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto` +
      (kind === "weather_week"
        ? "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=7"
        : "&hourly=temperature_2m,weather_code&forecast_hours=24");
    let alive = true;
    fetch(url)
      .then((r) => r.json())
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

function WeatherWeek({ days }: { days: Day[] }) {
  const lo = Math.min(...days.map((d) => d.min));
  const hi = Math.max(...days.map((d) => d.max));
  return (
    <div className="card-week">
      {days.map((d, i) => {
        const date = new Date(d.date + "T12:00:00");
        const name = i === 0 ? (locale().startsWith("fr") ? "Auj." : "Today") : date.toLocaleDateString(locale(), { weekday: "short" }).replace(".", "");
        const top = ((hi - d.max) / Math.max(1, hi - lo)) * 100;
        const h = ((d.max - d.min) / Math.max(1, hi - lo)) * 100;
        return (
          <div key={d.date} className={`card-day ${i === 0 ? "is-today" : ""}`}>
            <div className="card-day-name">{name}</div>
            <Icon name={icon(d.code) as any} className="card-day-icon" />
            <div className="card-day-max">{Math.round(d.max)}°</div>
            <div className="card-day-bar">
              <span style={{ top: `${top}%`, height: `${Math.max(8, h)}%` }} />
            </div>
            <div className="card-day-min">{Math.round(d.min)}°</div>
            {d.rain >= 30 && <div className="card-day-rain">{d.rain}%</div>}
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
  return (
    <section className={`card card-${card.kind}`} aria-live="polite">
      <h2 className="card-title">{card.title}</h2>
      {subtitle && <p className="card-subtitle">{subtitle}</p>}
      {body}
    </section>
  );
}
