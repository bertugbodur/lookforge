import type { CSSProperties, ReactNode } from "react";
import { initials } from "../lib/format.js";
import type { Route } from "../state/route.js";
import { useApp } from "../state/store.js";
import { Blob, Logo, Pills, Rail, type RailItem } from "./kit.js";

/** The frame shared by Brand, Generate and Models: tools rail, logo, menu and a right-hand slot. */
export function Shell({
  rail,
  pill,
  bg,
  minHeight,
  blobs,
  icons = false,
  shotlist = true,
  right,
  children,
}: {
  rail: RailItem;
  pill: Route | "shotlist";
  bg: string;
  minHeight: number;
  blobs: CSSProperties[];
  icons?: boolean;
  shotlist?: boolean;
  right?: ReactNode;
  children: ReactNode;
}) {
  const { draft } = useApp();
  const name = typeof draft.name === "string" ? draft.name : "";
  return (
    <div
      style={{
        position: "relative",
        overflow: "hidden",
        minHeight,
        background: bg,
        fontFamily: "'Inter Tight', system-ui, sans-serif",
        color: "#0B0B0B",
        boxSizing: "border-box",
        padding: 24,
      }}
    >
      {blobs.map((style, i) => (
        <Blob key={i} style={style} />
      ))}
      <div style={{ position: "relative", maxWidth: 1392, margin: "0 auto", display: "flex", flexWrap: "wrap", gap: 24 }}>
        <Rail active={rail} initials={initials(name) || "lf"} />
        <div style={{ flex: "999 1 900px", minWidth: 0, display: "flex", flexDirection: "column", gap: 28 }}>
          <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16, justifyContent: "space-between" }}>
            <Logo />
            <Pills active={pill} icons={icons} shotlist={shotlist} />
            {right}
          </header>
          {children}
        </div>
      </div>
    </div>
  );
}
