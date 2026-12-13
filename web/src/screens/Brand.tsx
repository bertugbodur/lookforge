import { useState, type CSSProperties } from "react";
import { formatIssue } from "@core/schema/index.js";
import { cardColors, contrastLabel } from "../lib/colors.js";
import { stem } from "../lib/format.js";
import { downloadText } from "../lib/download.js";
import { forBrand, lastBatches, scoreSummary } from "../lib/history.js";
import {
  addReferences,
  exportYaml,
  extractFromReferences,
  removeReference,
  useApp,
} from "../state/store.js";
import { DropOverlay, Icon, Tabs, pickImages, toast, useWindowDrop } from "../ui/kit.js";
import { BrandMenu } from "../ui/BrandMenu.js";
import { Shell } from "../ui/Shell.js";
import { Inspector, SECTIONS, type PreviewRatio, type Section } from "./BrandInspector.js";

type Tab = "palette" | "light" | "camera" | "rules";

const HEX = /^#[0-9a-f]{6}$/i;
const safeHex = (value: unknown, fallback = "#999999"): string => (typeof value === "string" && HEX.test(value) ? value.toUpperCase() : fallback);
const pretty = (id: string): string => (id.charAt(0).toUpperCase() + id.slice(1)).replace(/-/g, " ");

/* ------------------------------------------------------------------ cards */

function ColorCard({
  hex,
  title,
  subtitle,
  kicker,
  value,
  foot,
  onEdit,
  editLabel,
}: {
  hex: string;
  title: string;
  subtitle: string;
  kicker: string;
  value: string;
  foot: [string, string];
  onEdit: () => void;
  editLabel: string;
}) {
  const card = cardColors(hex);
  return (
    <article
      style={{
        borderRadius: 30,
        padding: 22,
        minHeight: 200,
        boxSizing: "border-box",
        background: card.background,
        color: card.text,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <span style={{ width: 38, height: 38, borderRadius: "50%", border: `1.5px solid ${card.lightText ? "rgba(255,255,255,0.7)" : "rgba(42,28,12,0.5)"}` }} />
          <span style={{ fontSize: 16, lineHeight: 1.1 }}>
            {title}
            <br />
            <span style={{ fontSize: 12, opacity: 0.7 }}>{subtitle}</span>
          </span>
        </div>
        <button
          aria-label={editLabel}
          onClick={onEdit}
          style={{ width: 38, height: 38, borderRadius: "50%", background: card.button.background, border: 0, color: card.button.color, display: "flex", alignItems: "center", justifyContent: "center" }}
        >
          <Icon name="arrow" size={14} width={2} />
        </button>
      </div>
      <div>
        <p style={{ margin: 0, fontSize: 11, opacity: 0.7 }}>{kicker}</p>
        <p style={{ margin: "2px 0 0", fontSize: 34, fontWeight: 400, letterSpacing: "-0.02em" }}>{value}</p>
        <p style={{ margin: "8px 0 0", fontSize: 11, opacity: 0.75, display: "flex", justifyContent: "space-between", gap: 8 }}>
          <span>{foot[0]}</span>
          <span>{foot[1]}</span>
        </p>
      </div>
    </article>
  );
}

function ListCard({ hex, title, items, onEdit, editLabel, white }: { hex?: string; title: string; items: string[]; onEdit: () => void; editLabel: string; white?: boolean }) {
  const card = hex ? cardColors(hex) : undefined;
  return (
    <article
      style={{
        borderRadius: 30,
        padding: 22,
        minHeight: 200,
        boxSizing: "border-box",
        background: white ? "#FFFFFF" : card?.background,
        color: white ? "#0B0B0B" : card?.text,
        display: "flex",
        flexDirection: "column",
        gap: 14,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: 16 }}>
          {title} <span style={{ opacity: 0.6, fontSize: 12 }}>{items.length}</span>
        </span>
        <button
          aria-label={editLabel}
          onClick={onEdit}
          style={{
            width: 38,
            height: 38,
            borderRadius: "50%",
            background: white ? "transparent" : card?.button.background,
            border: white ? "1px solid #E4E3DE" : 0,
            color: white ? "#0B0B0B" : card?.button.color,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="arrow" size={14} width={2} />
        </button>
      </div>
      {items.length === 0 ? (
        <p style={{ margin: 0, fontSize: 13, opacity: 0.7 }}>Nothing here yet.</p>
      ) : (
        <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6, fontSize: 14, lineHeight: 1.35 }}>
          {items.slice(0, 6).map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      )}
    </article>
  );
}

/* ------------------------------------------------------------------ score */

const BANDS = [
  { id: "off", label: "off", bg: "rgba(181,84,28,0.14)", dot: "#B5541C", size: 8 },
  { id: "fix", label: "fix", bg: "rgba(216,180,138,0.3)", dot: "#B08550", size: 8 },
  { id: "on brand", label: "on brand", bg: "rgba(170,200,60,0.22)", dot: "#5E7A00", size: 10 },
] as const;

function ScoreBlock({ score, delta, renders, fix, onBrand }: { score?: number; delta?: number; renders?: number; fix: number; onBrand: number }) {
  const active = score === undefined ? -1 : score >= onBrand ? 2 : score >= fix ? 1 : 0;
  const ranges: [number, number][] = [
    [0, fix],
    [fix, onBrand],
    [onBrand, 100],
  ];
  const thresholds = [0, fix, onBrand];
  const sub =
    score === undefined ? (
      <>
        On-brand score
        <br />
        Check some renders to see it
      </>
    ) : (
      <>
        On-brand score
        <br />
        Last batch · {renders} render{renders === 1 ? "" : "s"}
      </>
    );
  return (
    <div style={{ minWidth: 320 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
        <span style={{ fontSize: 96, lineHeight: 0.9, fontWeight: 300, letterSpacing: "-0.04em", color: score === undefined ? "#C9C8C2" : undefined }}>
          {score === undefined ? "–" : score}
        </span>
        <div style={{ paddingTop: 8 }}>
          {delta !== undefined ? <p style={{ margin: 0, fontSize: 15 }}>{delta > 0 ? "+" : ""}{delta} pts</p> : null}
          <p style={{ margin: "4px 0 0", fontSize: 12, color: "#8A8A86" }}>{sub}</p>
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, marginTop: 18 }}>
        {BANDS.map((band, i) => {
          const [lo, hi] = ranges[i] ?? [0, 100];
          const pos = score === undefined || active !== i ? 0 : Math.max(0, Math.min(1, (score - lo) / Math.max(1, hi - lo)));
          return (
            <div key={band.id}>
              <div style={{ height: 30, borderRadius: 10, background: band.bg, display: "flex", alignItems: "center", justifyContent: "flex-end", padding: "0 8px", position: "relative" }}>
                {active === i ? <span style={{ position: "absolute", left: `${pos * 100}%`, top: -6, bottom: -6, width: 2, background: "#0B0B0B" }} /> : null}
                <span style={{ width: band.size, height: band.size, borderRadius: "50%", border: `2px solid ${band.dot}` }} />
              </div>
              <p style={{ margin: "6px 0 0", fontSize: 11, color: active === i ? "#0B0B0B" : "#8A8A86" }}>
                {active === i ? score : thresholds[i]} · {band.label}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Consistency({ scores, onBrand, brandName }: { scores: number[]; onBrand: number; brandName: string }) {
  const n = scores.length;
  const x = (i: number) => (n === 1 ? 150 : (i / (n - 1)) * 300);
  const y = (s: number) => 100 - 0.9 * s;
  const line = scores.map((s, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(s).toFixed(1)}`).join(" ");
  const last = scores[n - 1];
  const lx = Math.min(280, Math.max(20, x(n - 1)));
  return (
    <article style={{ background: "#FFFFFF", borderRadius: 30, padding: 22, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <p style={{ margin: 0, fontSize: 16 }}>Consistency</p>
        <span style={{ fontSize: 12, color: "#8A8A86" }}>last {Math.min(5, Math.max(n, 1))} batch{n === 1 ? "" : "es"}</span>
      </div>
      {n === 0 ? (
        <div style={{ height: 110, display: "flex", alignItems: "center", fontSize: 13, color: "#8A8A86", lineHeight: 1.45 }}>
          Your scores will draw a line here once you check renders on the Check screen. They stay in this browser.
        </div>
      ) : (
        <svg role="img" aria-label={`On-brand score over ${n} batch${n === 1 ? "" : "es"}, latest ${last}`} viewBox="0 0 300 110" style={{ width: "100%", height: 110 }}>
          <path d={`M0 ${y(onBrand).toFixed(1)} L300 ${y(onBrand).toFixed(1)}`} fill="none" stroke="#C9C8C2" strokeWidth="1.2" strokeDasharray="3 3" />
          {n > 1 ? <path d={line} fill="none" stroke="#0B0B0B" strokeWidth="1.6" /> : null}
          {last !== undefined ? (
            <>
              <line x1={lx} y1={y(last)} x2={lx} y2="104" stroke="#0B0B0B" strokeWidth="1" strokeDasharray="2 3" />
              <circle cx={lx} cy={y(last) - 16} r="16" fill="#D9F35B" />
              <text x={lx} y={y(last) - 12} textAnchor="middle" fontSize="11" fontFamily="Inter Tight" fill="#2C3A00">
                {last}
              </text>
            </>
          ) : null}
        </svg>
      )}
      <p style={{ margin: 0, fontSize: 11, color: "#8A8A86", display: "flex", gap: 16, flexWrap: "wrap" }}>
        <span>● {brandName}</span>
        <span style={{ color: "#B0AFA9" }}>● On-brand line ({onBrand})</span>
      </p>
    </article>
  );
}

/* -------------------------------------------------------------- moodboard */

const SLOT_COLORS = ["#D9D2C5", "#CBC2B3", "#E3DDD2"];
const RATIO_CSS: Record<PreviewRatio, string> = { "4:5": "4 / 5", "9:16": "9 / 16", "16:9": "16 / 9" };

function Moodboard({ backgrounds, ratio, canExtract, onExtract }: { backgrounds: string[]; ratio: PreviewRatio; canExtract: boolean; onExtract: () => void }) {
  const { references } = useApp();
  const slots = Math.max(3, references.length);
  const label = (i: number): string => {
    const ref = references[i];
    if (ref) return stem(ref.name);
    const bg = backgrounds[i];
    return bg ? bg.split(/\s+/).slice(0, 2).join(" ").replace(/^./, (c) => c.toUpperCase()) : "Reference";
  };
  const chips = Array.from({ length: Math.min(3, slots) }, (_, i) => label(i));
  return (
    <article style={{ background: "#FFFFFF", borderRadius: 30, padding: 22 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, gap: 12, flexWrap: "wrap" }}>
        <p style={{ margin: 0, fontSize: 16, fontWeight: 500 }}>Moodboard</p>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          {canExtract ? (
            <button onClick={onExtract} style={{ background: "#0B0B0B", color: "#FFFFFF", border: 0, borderRadius: 999, padding: "5px 12px", fontSize: 11 }}>
              Extract palette
            </button>
          ) : null}
          {chips.map((c, i) => (
            <span key={i} style={{ border: "1px solid #E4E3DE", borderRadius: 999, padding: "4px 10px", fontSize: 11 }}>
              {c}
            </span>
          ))}
        </div>
      </div>
      <div className="g3" style={{ gap: 12 }}>
        {Array.from({ length: slots }, (_, i) => {
          const ref = references[i];
          const tile: CSSProperties = { width: "100%", borderRadius: 16, boxSizing: "border-box" };
          return (
            <div key={ref?.id ?? `empty-${i}`} style={{ border: "1px solid #EEEDE8", borderRadius: 22, padding: 8, position: "relative" }}>
              {ref ? (
                <>
                  <img src={ref.url} alt={ref.name} style={{ ...tile, aspectRatio: RATIO_CSS[ratio], objectFit: "cover", display: "block" }} />
                  <button
                    aria-label={`Remove ${ref.name}`}
                    onClick={() => removeReference(ref.id)}
                    style={{ position: "absolute", top: 14, right: 14, width: 26, height: 26, borderRadius: "50%", border: 0, background: "rgba(255,255,255,0.9)", display: "flex", alignItems: "center", justifyContent: "center" }}
                  >
                    <Icon name="x" size={12} width={2} />
                  </button>
                </>
              ) : (
                <button
                  data-picture-slot
                  aria-label="Add a reference picture"
                  onClick={() => pickImages(addReferences)}
                  style={{
                    ...tile,
                    height: 150,
                    border: 0,
                    background: SLOT_COLORS[i % 3],
                    display: "flex",
                    alignItems: "flex-end",
                    padding: 8,
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: 10,
                    color: "#6B6458",
                    textTransform: "uppercase",
                    textAlign: "left",
                  }}
                >
                  Reference
                </button>
              )}
              <p style={{ margin: "8px 4px 2px", fontSize: 13 }}>{label(i)}</p>
            </div>
          );
        })}
      </div>
      <p style={{ margin: "14px 0 0", fontSize: 12, color: "#8A8A86" }}>
        Drop your own pictures here. They stay in this tab and are never uploaded.
      </p>
    </article>
  );
}


/* ----------------------------------------------------------------- screen */

export default function BrandScreen() {
  const app = useApp();
  const d = app.draft;
  const brand = app.brand;
  const [tab, setTab] = useState<Tab>("palette");
  const [section, setSection] = useState<Section>("light");
  const [ratio, setRatio] = useState<PreviewRatio>("4:5");
  const [query, setQuery] = useState("");
  const dragging = useWindowDrop(addReferences);

  const colors: { name: string; hex: string; role: string; usage: number }[] = (d.palette?.colors ?? []).map((c: Record<string, unknown>) => ({
    name: String(c.name ?? ""),
    hex: safeHex(c.hex),
    role: String(c.role ?? "primary"),
    usage: Number(c.usage) || 0,
  }));
  const tone = (i: number): string => colors[i % Math.max(1, colors.length)]?.hex ?? "#1C1B19";
  const lighting = d.lighting ?? {};
  const camera = d.camera ?? {};
  const doList: string[] = d.do ?? [];
  const dontList: string[] = d.dont ?? [];
  const compositionRules: string[] = d.composition?.rules ?? [];
  const name = String(d.name ?? "");
  const mine = forBrand(app.history, name);
  const summary = scoreSummary(mine);
  const onBrandAt = brand?.scoring?.thresholds.onBrand ?? 85;
  const fixAt = brand?.scoring?.thresholds.fix ?? 60;
  const open = (s: Section) => setSection(s);

  const jump = () => {
    const q = query.trim().toLowerCase();
    if (!q) return;
    const hit = SECTIONS.find((s) => s.label.toLowerCase().startsWith(q) || s.id.startsWith(q));
    if (!hit) {
      toast(`No section called "${query.trim()}". Try palette, light, camera, materials, mood or rules.`);
      return;
    }
    setSection(hit.id);
    if (hit.id === "palette" || hit.id === "light" || hit.id === "camera" || hit.id === "rules") setTab(hit.id);
    setQuery("");
  };

  const extract = async () => toast(await extractFromReferences());
  const canExtract = app.references.length > 0;

  const exportButton = (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <label style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid #D6D6D1", background: "rgba(255,255,255,0.6)", borderRadius: 999, padding: "10px 16px", fontSize: 14, color: "#8A8A86" }}>
        <Icon name="search" size={15} width={1.8} />
        <input
          aria-label="Quick search"
          placeholder="Quick search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && jump()}
          style={{ border: 0, outline: "none", background: "transparent", font: "inherit", width: 120, color: "#0B0B0B" }}
        />
      </label>
      <button
        onClick={() => {
          downloadText("brand.yaml", exportYaml(), "text/yaml");
          toast("brand.yaml downloaded.");
        }}
        style={{ background: "#0B0B0B", color: "#FFFFFF", border: 0, borderRadius: 999, padding: "12px 20px", fontSize: 14 }}
      >
        Export brand.yaml
      </button>
    </div>
  );

  const tabItems: { id: Tab; label: string; count: number }[] = [
    { id: "palette", label: "Palette", count: colors.length },
    { id: "light", label: "Light", count: 3 },
    { id: "camera", label: "Camera", count: 4 },
    { id: "rules", label: "Rules", count: doList.length + dontList.length },
  ];

  const lightCards: { title: string; value: string; foot: [string, string] }[] = [
    {
      title: "Direction",
      value: pretty(String(lighting.direction ?? "front")),
      foot: [lighting.goldenHourOnly ? "Golden hour only" : "Any hour", String(lighting.shadows ?? "")],
    },
    { title: "Hardness", value: pretty(String(lighting.hardness ?? "soft")), foot: [String(lighting.shadows ?? "No shadow note"), ""] },
    {
      title: "Temperature",
      value: `${lighting.temperatureK ?? "–"}K`,
      foot: [Number(lighting.temperatureK) < 4500 ? "Warm" : Number(lighting.temperatureK) > 6000 ? "Cool" : "Neutral", ""],
    },
  ];
  const cameraCards: { title: string; value: string; foot: [string, string] }[] = [
    { title: "Lens", value: `${camera.focalLengthMm ?? "–"}mm`, foot: [camera.depthOfField ? `${pretty(String(camera.depthOfField))} depth` : "Depth not set", ""] },
    { title: "Aperture", value: `f/${camera.aperture ?? "–"}`, foot: ["", ""] },
    { title: "Angle", value: pretty(String(camera.angle ?? "eye-level")), foot: ["", ""] },
    { title: "Look", value: pretty(String(camera.look ?? "digital")), foot: [camera.look === "film" ? "Visible grain" : "Clean capture", ""] },
  ];

  return (
    <Shell
      rail="brand"
      pill="brand"
      icons
      bg="#F1F1EF"
      minHeight={1180}
      blobs={[
        { width: 620, height: 620, left: "38%", top: -180, background: "#F3C9A6", filter: "blur(140px)", opacity: 0.55 },
        { width: 520, height: 520, left: -160, bottom: -160, background: "#E3E8C8", filter: "blur(140px)", opacity: 0.6 },
      ]}
      right={exportButton}
    >
      {dragging ? <DropOverlay text="Drop pictures to add them to the moodboard" /> : null}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        <main style={{ flex: "999 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 28 }}>
          <section style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 24, alignItems: "flex-end" }}>
            <div>
              <p className="hero-title" style={{ margin: 0, fontSize: 34, lineHeight: 1.15, fontWeight: 500, letterSpacing: "-0.02em" }}>
                Hey there!
              </p>
              <p className="hero-title" style={{ margin: 0, fontSize: 34, lineHeight: 1.15, fontWeight: 400, letterSpacing: "-0.02em", color: "#9A9A96" }}>
                Let's shape {name ? `${name}'s` : "your brand's"} look.
              </p>
              <BrandMenu name={name} segment={String(d.segment ?? "")} style={{ marginTop: 18, display: "inline-block" }} />
            </div>
            <ScoreBlock
              {...(summary ? { score: summary.score, renders: summary.renders } : {})}
              {...(summary?.delta !== undefined ? { delta: summary.delta } : {})}
              fix={fixAt}
              onBrand={onBrandAt}
            />
          </section>

          {!app.parsed.ok ? (
            <div role="alert" style={{ background: "#FFFFFF", border: "1px solid #E0632A", boxShadow: "0 0 0 3px rgba(224,99,42,0.15)", borderRadius: 16, padding: "12px 16px", fontSize: 13, color: "#8A2E0C", lineHeight: 1.5 }}>
              This brand has {app.parsed.issues.length} problem{app.parsed.issues.length === 1 ? "" : "s"}, so other screens use the last valid version.
              {app.parsed.issues.slice(0, 3).map((issue, i) => (
                <div key={i}>{formatIssue(issue)}</div>
              ))}
            </div>
          ) : null}

          <Tabs<Tab> label="Brand sections" items={tabItems} value={tab} onChange={(t) => { setTab(t); setSection(t); }} />

          {tab === "palette" ? (
            <div className="g3">
              {colors.map((c, i) => (
                <ColorCard
                  key={i}
                  hex={c.hex}
                  title={c.name || "Unnamed"}
                  subtitle={pretty(c.role)}
                  kicker="Hex"
                  value={c.hex}
                  foot={[`Usage ${c.usage}%`, `Contrast ${contrastLabel(cardColors(c.hex).ratio)}`]}
                  onEdit={() => open("palette")}
                  editLabel={`Edit ${c.name || "color"}`}
                />
              ))}
            </div>
          ) : null}

          {tab === "light" ? (
            <div className="g3">
              {lightCards.map((c, i) => (
                <ColorCard key={c.title} hex={tone(i)} title={c.title} subtitle="Light" kicker="Setting" value={c.value} foot={c.foot} onEdit={() => open("light")} editLabel={`Edit ${c.title.toLowerCase()}`} />
              ))}
            </div>
          ) : null}

          {tab === "camera" ? (
            <div className="g3">
              {cameraCards.map((c, i) => (
                <ColorCard key={c.title} hex={tone(i)} title={c.title} subtitle="Camera" kicker="Setting" value={c.value} foot={c.foot} onEdit={() => open("camera")} editLabel={`Edit ${c.title.toLowerCase()}`} />
              ))}
            </div>
          ) : null}

          {tab === "rules" ? (
            <div className="g3">
              <ListCard hex={tone(0)} title="Do" items={doList} onEdit={() => open("rules")} editLabel="Edit do rules" />
              <ListCard hex="#1C1B19" title="Don't" items={dontList} onEdit={() => open("rules")} editLabel="Edit don't rules" />
              <ListCard white title="Composition" items={compositionRules} onEdit={() => open("rules")} editLabel="Edit composition rules" />
            </div>
          ) : null}

          <div className="g2">
            <article style={{ background: "#FFFFFF", borderRadius: 30, padding: 22, display: "flex", flexDirection: "column", gap: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ width: 40, height: 40, borderRadius: "50%", border: "1px solid #E4E3DE", display: "flex", alignItems: "center", justifyContent: "center", position: "relative" }}>
                  <Icon name="sun" size={16} />
                  {lighting.goldenHourOnly ? <span style={{ position: "absolute", top: -3, right: -3, width: 12, height: 12, borderRadius: "50%", background: "#E0632A" }} /> : null}
                </span>
                <button aria-label="Open light settings" onClick={() => open("light")} style={{ width: 40, height: 40, borderRadius: "50%", border: "1px solid #E4E3DE", background: "transparent", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Icon name="arrow" size={14} width={2} />
                </button>
              </div>
              <p style={{ margin: 0, fontSize: 16 }}>Light</p>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 8 }}>
                <span style={{ fontSize: 44, fontWeight: 400, letterSpacing: "-0.03em" }}>
                  {lighting.temperatureK ?? "–"}
                  <span style={{ fontSize: 16, color: "#9A9A96" }}>K</span>
                </span>
                <span style={{ fontSize: 12, color: "#8A8A86", textAlign: "right" }}>
                  {pretty(String(lighting.hardness ?? ""))} · {String(lighting.direction ?? "").replace(/-/g, " ")}
                  <br />
                  {lighting.shadows ? `${pretty(String(lighting.shadows))} shadows` : ""}
                </span>
              </div>
            </article>
            <Consistency scores={lastBatches(mine, 5).map((r) => r.average)} onBrand={onBrandAt} brandName={name || "This brand"} />
          </div>

          <Moodboard backgrounds={d.backgrounds ?? []} ratio={ratio} canExtract={canExtract} onExtract={extract} />
        </main>

        <Inspector
          d={d}
          brand={brand}
          parsed={app.parsed}
          section={section}
          setSection={setSection}
          ratio={ratio}
          setRatio={setRatio}
          canExtract={canExtract}
          onExtract={extract}
          canUndo={app.undo?.label === "extract"}
        />
      </div>
    </Shell>
  );
}
