// Big button: icon + word, instant press feedback (old WebViews delay :active by ~100 ms).
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

export type Tone = "accent" | "green" | "red" | "neutral" | "ghost" | "paper";

interface Props {
  icon?: IconName;
  label: ReactNode;
  sub?: ReactNode;
  tone?: Tone;
  onPress: () => void;
  vertical?: boolean;
  className?: string;
  style?: CSSProperties;
  ariaLabel?: string;
  active?: boolean; // toggled state (e.g. mic muted)
  disabled?: boolean;
}

export function Button({ icon, label, sub, tone = "neutral", onPress, vertical, className, style, ariaLabel, active, disabled }: Props) {
  const [pressed, setPressed] = useState(false);
  const fired = useRef(0);
  const fire = () => {
    // pointerup + click can both arrive; act once per 400 ms.
    const now = Date.now();
    if (disabled || now - fired.current < 400) return;
    fired.current = now;
    onPress();
  };
  return (
    <button
      type="button"
      className={`btn btn-${tone} ${vertical ? "btn-vertical" : ""} ${pressed ? "is-pressed" : ""} ${active ? "is-active" : ""} ${className || ""}`}
      style={style}
      aria-label={ariaLabel}
      aria-pressed={active}
      disabled={disabled}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      onClick={(e) => {
        e.stopPropagation();
        fire();
      }}
    >
      {icon && <Icon name={icon} className="btn-icon" />}
      <span className="btn-text">
        <span className="btn-label">{label}</span>
        {sub && <span className="btn-sub">{sub}</span>}
      </span>
    </button>
  );
}
