import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import logo from "../../../docs/brand/lookforge-logo-black.png";
import { href, type Route } from "../state/route.js";

/* ------------------------------------------------------------------ icons */

const PATHS = {
  palette: (
    <>
      <circle cx="13.5" cy="6.5" r="1.5" />
      <circle cx="17.5" cy="10.5" r="1.5" />
      <circle cx="8.5" cy="7.5" r="1.5" />
      <circle cx="6.5" cy="12.5" r="1.5" />
      <path d="M12 2a10 10 0 1 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.6-1.4-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2H17a5 5 0 0 0 5-5C22 5.8 17.5 2 12 2z" />
    </>
  ),
  chat: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  check: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path d="M8 12l3 3 5-6" />
    </>
  ),
  list: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  file: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </>
  ),
  chevron: <path d="M6 9l6 6 6-6" />,
  arrow: <path d="M7 17L17 7M8 7h9v9" />,
  copy: (
    <>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15V5a2 2 0 0 1 2-2h10" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  eye: (
    <>
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  link: <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />,
  plug: <path d="M9 7V3M15 7V3M7 7h10v5a5 5 0 0 1-10 0zM12 17v4" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2" />
    </>
  ),
  camera: (
    <>
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
      <circle cx="12" cy="13" r="4" />
    </>
  ),
  materials: <path d="M20.4 14.5L16 10 4 20M3 3h18v18H3z" />,
  star: <path d="M12 3l2.5 6 6.5.5-5 4.2 1.6 6.3L12 16.5 6.4 20l1.6-6.3-5-4.2 6.5-.5z" />,
  up: <path d="M12 19V5M5 12l7-7 7 7" />,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 18,
  stroke = "currentColor",
  width = 1.6,
}: {
  name: IconName;
  size?: number;
  stroke?: string;
  width?: number;
}) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={width}>
      {PATHS[name]}
    </svg>
  );
}

/* ----------------------------------------------------------------- layout */

export function Blob({ style }: { style: CSSProperties }) {
  return <div aria-hidden="true" style={{ position: "absolute", borderRadius: "50%", ...style }} />;
}

export type RailItem = "brand" | "generate" | "check" | "shotlist" | "models";

const RAIL: { id: RailItem; label: string; icon: IconName; to: [Route, string?] }[] = [
  { id: "brand", label: "Brand", icon: "palette", to: ["brand"] },
  { id: "generate", label: "Generate", icon: "chat", to: ["generate"] },
  { id: "check", label: "Check", icon: "check", to: ["check"] },
  { id: "shotlist", label: "Shot list", icon: "list", to: ["generate", "shotlist"] },
  { id: "models", label: "Models", icon: "plug", to: ["models"] },
];

export function Rail({ active, initials }: { active: RailItem; initials: string }) {
  return (
    <nav
      className="rail"
      aria-label="Tools"
      style={{ flex: "none", width: 56, display: "flex", flexDirection: "column", alignItems: "center", gap: 12, paddingTop: 4 }}
    >
      <div
        style={{
          width: 44,
          height: 44,
          borderRadius: "50%",
          background: "#0B0B0B",
          color: "#FFFFFF",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontWeight: 600,
          fontSize: 15,
          marginBottom: 24,
        }}
      >
        lf
      </div>
      {RAIL.map((item) => {
        const on = item.id === active;
        return (
          <a
            key={item.id}
            href={href(...item.to)}
            aria-label={item.label}
            aria-current={on ? "page" : undefined}
            style={{
              width: 44,
              height: 44,
              borderRadius: "50%",
              border: on ? 0 : "1px solid #D6D6D1",
              background: on ? "#D9F35B" : "transparent",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#0B0B0B",
            }}
          >
            <Icon name={item.icon} stroke={on ? "#0B0B0B" : "currentColor"} />
          </a>
        );
      })}
      <div
        title="Brand initials"
        style={{
          width: 44,
          height: 44,
          borderRadius: "50%",
          background: "#E2E1DC",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 13,
          fontWeight: 500,
          marginTop: 40,
        }}
      >
        {initials}
      </div>
    </nav>
  );
}

export function Logo({ height = 24 }: { height?: number }) {
  return <img src={logo} alt="lookforge" style={{ height, width: "auto", display: "block" }} />;
}

const PILL_BASE: CSSProperties = {
  textDecoration: "none",
  borderRadius: 999,
  fontSize: 14,
};

export function Pills({
  active,
  icons = false,
  shotlist = true,
}: {
  active: Route | "shotlist";
  icons?: boolean;
  shotlist?: boolean;
}) {
  const items: { id: Route | "shotlist"; label: string; icon?: IconName; to: [Route, string?] }[] = [
    { id: "brand", label: "Brand", icon: "grid", to: ["brand"] },
    { id: "generate", label: "Generate", icon: "chat", to: ["generate"] },
    { id: "check", label: "Check", icon: "check", to: ["check"] },
    ...(shotlist ? [{ id: "shotlist" as const, label: "Shot list", icon: "list" as const, to: ["generate", "shotlist"] as [Route, string] }] : []),
    { id: "models", label: "Models", to: ["models"] },
  ];
  return (
    <nav aria-label="Main" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
      {items.map((item) => {
        const on = item.id === active;
        return (
          <a
            key={item.id}
            href={href(...item.to)}
            aria-current={on ? "page" : undefined}
            style={{
              ...PILL_BASE,
              ...(icons && item.icon ? { display: "flex", alignItems: "center", gap: 8 } : {}),
              ...(on
                ? { background: "#0B0B0B", color: "#FFFFFF", padding: "11px 18px" }
                : { border: "1px solid #D6D6D1", background: "rgba(255,255,255,0.5)", color: "#0B0B0B", padding: "10px 18px" }),
            }}
          >
            {icons && item.icon ? <Icon name={item.icon} size={15} width={1.8} /> : null}
            {item.label}
          </a>
        );
      })}
    </nav>
  );
}

/* --------------------------------------------------------------- controls */

export interface TabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
}

export function Tabs<T extends string>({
  label,
  items,
  value,
  onChange,
  gap = 36,
}: {
  label: string;
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  gap?: number;
}) {
  return (
    <div role="tablist" aria-label={label} style={{ display: "flex", flexWrap: "wrap", gap, borderBottom: "1px solid #DEDDD8" }}>
      {items.map((item) => {
        const on = item.id === value;
        return (
          <button
            key={item.id}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(item.id)}
            style={{
              border: 0,
              background: "transparent",
              padding: "0 0 12px",
              fontSize: 16,
              display: "flex",
              gap: 8,
              alignItems: "center",
              ...(on ? { borderBottom: "2px solid #0B0B0B", marginBottom: -1 } : { color: "#9A9A96" }),
            }}
          >
            {item.label}
            {item.count !== undefined ? (
              <span
                style={{
                  background: on ? "#0B0B0B" : "#FFFFFF",
                  color: on ? "#FFFFFF" : "#0B0B0B",
                  borderRadius: 999,
                  fontSize: 11,
                  padding: "2px 7px",
                }}
              >
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** The grey rounded switcher. `compact` is the small 4:5 / 9:16 one; the default is the wide one. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  compact = false,
  columns = 3,
}: {
  label: string;
  options: { id: T; label: string }[];
  value: T | undefined;
  onChange: (id: T) => void;
  compact?: boolean;
  columns?: number;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      style={
        compact
          ? { display: "flex", background: "#F1F1EF", borderRadius: 12, padding: 3 }
          : { display: "grid", gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, background: "#F1F1EF", borderRadius: 12, padding: 3 }
      }
    >
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            aria-pressed={on}
            onClick={() => onChange(o.id)}
            style={{
              border: 0,
              background: on ? "#FFFFFF" : "transparent",
              borderRadius: 9,
              padding: compact ? "6px 10px" : "9px 4px",
              fontSize: compact ? 12 : 14,
              color: on ? undefined : "#8A8A86",
              boxShadow: on ? "0 1px 2px rgba(0,0,0,0.08)" : undefined,
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 14 }}>
      <span>{label}</span>
      <span
        role="switch"
        aria-checked={checked}
        aria-label={label}
        tabIndex={0}
        onClick={() => onChange(!checked)}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            onChange(!checked);
          }
        }}
        style={{
          width: 40,
          height: 24,
          borderRadius: 999,
          background: checked ? "#E0632A" : "#DAD9D4",
          position: "relative",
          cursor: "pointer",
          flex: "none",
        }}
      >
        <span
          style={{
            position: "absolute",
            top: 3,
            width: 18,
            height: 18,
            borderRadius: "50%",
            background: "#FFFFFF",
            ...(checked ? { right: 3 } : { left: 3 }),
          }}
        />
      </span>
    </div>
  );
}

/** A native select drawn like the design's rows: text, then a chevron. */
export function SelectText({
  label,
  value,
  options,
  onChange,
  style,
}: {
  label: string;
  value: string;
  options: { id: string; label: string; disabled?: boolean }[];
  onChange: (id: string) => void;
  style?: CSSProperties;
}) {
  const current = options.find((o) => o.id === value)?.label ?? value;
  return (
    <span style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 8, ...style }}>
      <span aria-hidden="true">{current}</span>
      <Icon name="chevron" size={14} width={2} />
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer", font: "inherit" }}
      >
        {options.map((o) => (
          <option key={o.id} value={o.id} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
    </span>
  );
}

/** Closes a popover when the user clicks outside it or presses Escape. */
export function usePopover(): { open: boolean; setOpen: (v: boolean) => void; ref: React.RefObject<HTMLDivElement | null> } {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return { open, setOpen, ref };
}

export function Popover({ children, align = "left" }: { children: ReactNode; align?: "left" | "right" }) {
  return (
    <div
      style={{
        position: "absolute",
        top: "calc(100% + 8px)",
        [align]: 0,
        zIndex: 20,
        minWidth: 240,
        background: "#FFFFFF",
        border: "1px solid #E4E3DE",
        borderRadius: 16,
        padding: 6,
        boxShadow: "0 18px 40px rgba(60,40,20,0.12)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {children}
    </div>
  );
}

export function MenuItem({ children, onClick, active }: { children: ReactNode; onClick: () => void; active?: boolean }) {
  return (
    <button
      onClick={onClick}
      style={{
        border: 0,
        background: active ? "#F4F4F2" : "transparent",
        textAlign: "left",
        padding: "10px 12px",
        borderRadius: 10,
        fontSize: 14,
      }}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ toast */

let showToast: (text: string) => void = () => undefined;

export const toast = (text: string): void => showToast(text);

export function ToastHost() {
  const [text, setText] = useState<string>();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    showToast = (t) => {
      setText(t);
      clearTimeout(timer);
      timer = setTimeout(() => setText(undefined), 2600);
    };
    return () => {
      showToast = () => undefined;
      clearTimeout(timer);
    };
  }, []);
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: "fixed",
        left: "50%",
        bottom: 24,
        transform: "translateX(-50%)",
        zIndex: 50,
        pointerEvents: "none",
      }}
    >
      {text ? (
        <div style={{ background: "#0B0B0B", color: "#FFFFFF", borderRadius: 999, padding: "10px 18px", fontSize: 14, maxWidth: "90vw" }}>{text}</div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------- file drops */

/** Pictures dropped anywhere on the page. Returns true while something is being dragged over. */
export function useWindowDrop(onFiles: (files: File[]) => void): boolean {
  const [dragging, setDragging] = useState(false);
  const handler = useRef(onFiles);
  handler.current = onFiles;
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      handler.current(Array.from(e.dataTransfer?.files ?? []));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);
  return dragging;
}

export function DropOverlay({ text }: { text: string }) {
  return (
    <div
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 12,
        zIndex: 40,
        border: "2px dashed #0B0B0B",
        borderRadius: 30,
        background: "rgba(241,241,239,0.82)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 13,
        textTransform: "uppercase",
        pointerEvents: "none",
      }}
    >
      {text}
    </div>
  );
}

/** Opens the system file picker for pictures. */
export function pickImages(onFiles: (files: File[]) => void, accept = "image/*"): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = accept;
  input.multiple = true;
  input.onchange = () => onFiles(Array.from(input.files ?? []));
  input.click();
}
