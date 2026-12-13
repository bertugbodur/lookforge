import { useEffect, type CSSProperties } from "react";
import {
  countBatch,
  renderImageMarkdown,
  renderSummaryMarkdown,
  type BatchReport,
  type ImageReport,
} from "@core/check/index.js";
import { CHANNELS } from "@core/presets/channels.js";
import { PROVIDER_INFO } from "@core/providers/index.js";
import { downloadText } from "../lib/download.js";
import { dateDots, slugify, stem } from "../lib/format.js";
import { href, navigate } from "../state/route.js";
import {
  addCheckImages,
  clearCheck,
  recheckAll,
  runAiCheck,
  selectCheck,
  setCheckChannel,
  useApp,
  type CheckItem,
} from "../state/store.js";
import { DropOverlay, Logo, SelectText, pickImages, toast, useWindowDrop } from "../ui/kit.js";

const mono: CSSProperties = { fontFamily: "'JetBrains Mono', monospace" };
const condensed: CSSProperties = { fontFamily: "'Roboto Condensed', 'Arial Narrow', sans-serif", textTransform: "uppercase" };
const SLOT_COLORS = ["#D9D2C5", "#CBC2B3", "#E3DDD2", "#BFB6A6", "#D4CDBF"];

const channelOptions = CHANNELS.flatMap((c) => [
  { id: c.id, label: c.variants.length > 1 ? `${c.label} (best fit)` : c.label },
  ...(c.variants.length > 1 ? c.variants.map((v) => ({ id: v.id, label: `${c.label} · ${v.label}` })) : []),
]);

function statusWord(status: ImageReport["status"]): string {
  return status === "on brand" ? "On brand" : status === "fix" ? "Fix" : "Off";
}

/** What to say about one picture: the problems, or what is good about it. */
function summaryOf(r: ImageReport): string {
  if (r.fixes.length > 0) return r.fixes.slice(0, 2).join(" ");
  const good = [...r.criteria].sort((a, b) => b.score - a.score).slice(0, 2).map((c) => c.reason).filter(Boolean);
  return r.vision?.summary || good.join(" ") || "Nothing to fix.";
}

const shorten = (text: string, max = 56): string => {
  const first = text.split(/(?<=[.!?])\s/)[0] ?? text;
  return first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first;
};

function Placeholder({ label, index, size }: { label: string; index: number; size: CSSProperties }) {
  return (
    <div
      data-picture-slot
      role="img"
      aria-label={label}
      style={{ ...size, flex: "none", background: SLOT_COLORS[index % SLOT_COLORS.length], display: "flex", alignItems: "flex-end", padding: 8, boxSizing: "border-box", ...mono, fontSize: 10, color: "#6B6458", textTransform: "uppercase" }}
    >
      {label}
    </div>
  );
}

/** One picture in the strip. The strip fades at both ends and greys the ones that need a fix. */
function Thumb({ item, index, selected, edge }: { item: CheckItem; index: number; selected: boolean; edge: number }) {
  const size: CSSProperties = selected ? { width: 260, height: 340 } : { width: 96, height: 128 };
  const fix = item.report !== undefined && item.report.status !== "on brand";
  const fade = selected ? 1 : edge === 0 ? 0.32 : edge === 1 ? 0.65 : 1;
  const label = `render ${String(index + 1).padStart(2, "0")}`;
  return (
    <figure style={{ margin: 0, flex: "none", position: "relative", opacity: fade, filter: fix && !selected ? "grayscale(1)" : undefined }}>
      <button
        aria-label={`Inspect ${item.name}`}
        aria-pressed={selected}
        onClick={() => selectCheck(index)}
        style={{ ...size, display: "block", padding: 0, border: 0, background: "transparent", cursor: "pointer" }}
      >
        {item.state === "ready" || item.state === "loading" ? (
          <img src={item.url} alt={item.name} style={{ ...size, objectFit: "cover", display: "block" }} />
        ) : (
          <Placeholder label={item.message ?? label} index={index} size={size} />
        )}
      </button>
      {selected && item.report ? (
        <span style={{ position: "absolute", top: 10, left: 10, background: item.report.status === "on brand" ? "#D9F35B" : "#FFFFFF", color: item.report.status === "on brand" ? "#2C3A00" : "#0B0B0B", borderRadius: 999, padding: "5px 11px", fontSize: 13, fontWeight: 500 }}>
          {item.report.score}
        </span>
      ) : null}
      {item.state === "loading" ? (
        <span style={{ position: "absolute", left: 6, bottom: 6, ...mono, fontSize: 10, textTransform: "uppercase", background: "rgba(255,255,255,0.85)", padding: "2px 6px" }}>checking…</span>
      ) : null}
    </figure>
  );
}

export default function CheckScreen() {
  const app = useApp();
  const { check } = app;
  const brand = app.brand;
  const dragging = useWindowDrop(addCheckImages);
  const name = String(app.draft.name ?? "Brand");
  const items = check.items;
  const reports = items.flatMap((i) => (i.report ? [i.report] : []));
  const counts = countBatch(reports);
  const selected = items[Math.min(check.selected, Math.max(0, items.length - 1))];
  const report = selected?.report;
  const sel = Math.min(check.selected, Math.max(0, items.length - 1));

  useEffect(() => {
    if (check.stale && items.length > 0) recheckAll();
  }, [check.stale, items.length]);

  const visionRole = app.roles.vision;
  const aiLabel = visionRole !== "off" && app.status[visionRole].state === "connected" ? PROVIDER_INFO[visionRole].label : undefined;

  const exportReport = () => {
    if (reports.length === 0) return;
    const batch: BatchReport = { brand: name, channel: check.channel, images: reports };
    const text = [renderSummaryMarkdown(batch), ...reports.map((r) => renderImageMarkdown(name, check.channel, r))].join("\n---\n\n");
    downloadText(`check-${slugify(name) || "brand"}-${slugify(check.channel) || "all"}.md`, text, "text/markdown");
    toast("Report downloaded.");
  };

  const aiButton = () => {
    if (!aiLabel) {
      navigate("models");
      return;
    }
    void runAiCheck();
  };

  const criteria = report?.criteria ?? [];
  const find = (id: string) => criteria.find((c) => c.id === id);
  const rows: [string, string][] = report
    ? [
        [find("palette")?.label ?? "Palette match", String(find("palette")?.score ?? "–")],
        ["Light", find("light") ? String(find("light")?.score) : "–"],
        [find("framing")?.label ?? "Framing", String(find("framing")?.score ?? "–")],
        ["Resolution", String(find("resolution")?.score ?? "–")],
        ["Exposure", String(find("exposure")?.score ?? "–")],
        ["Forbidden colors", report.palette.forbiddenHits.length > 0 ? report.palette.forbiddenHits.map((h) => h.name).join(", ") : "None"],
      ]
    : [];
  const dominant = report?.palette.dominant.slice(0, 4) ?? [];

  const fixes = items.filter((i) => i.report && i.report.status !== "on brand").sort((a, b) => (a.report?.score ?? 0) - (b.report?.score ?? 0));
  const keeps = items.filter((i) => i.report?.status === "on brand").sort((a, b) => (b.report?.score ?? 0) - (a.report?.score ?? 0));
  const gallery = [...fixes, ...keeps].slice(0, 4);
  const indexOf = (item: CheckItem) => items.findIndex((i) => i.id === item.id);

  return (
    <div style={{ minHeight: 1950, background: "#F3F2EC", color: "#0B0B0B", fontFamily: "'Inter Tight', system-ui, sans-serif", boxSizing: "border-box", padding: "24px 32px", display: "flex", flexDirection: "column" }}>
      {dragging ? <DropOverlay text="Drop renders to check them" /> : null}
      <header style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 16, ...mono, fontSize: 12, textTransform: "uppercase", letterSpacing: "0.02em" }}>
        <Logo height={18} />
        <a href={href("brand")} style={{ textDecoration: "none" }}>
          (Back to brand)
        </a>
        <nav aria-label="Main" style={{ display: "flex", gap: 20 }}>
          <a href={href("brand")} style={{ textDecoration: "none" }}>Brand</a>
          <a href={href("generate")} style={{ textDecoration: "none" }}>Generate</a>
          <a href={href("check")} aria-current="page" style={{ textDecoration: "underline" }}>Check</a>
          <a href={href("models")} style={{ textDecoration: "none" }}>Models</a>
        </nav>
      </header>

      <section style={{ padding: "72px 0 0", display: "flex", flexDirection: "column", gap: 28 }}>
        <p style={{ margin: "0 0 0 14%", ...mono, fontSize: 12, lineHeight: 1.5, textTransform: "uppercase" }}>
          (03)
          <br />
          <br />
          Check{" "}
          <SelectText label="Channel to check against" value={check.channel} onChange={setCheckChannel} options={channelOptions} style={{ textDecoration: "underline dotted", textUnderlineOffset: 3 }} />,
          <br />
          {items.length} render{items.length === 1 ? "" : "s"}, {counts.onBrand} on brand,
          <br />
          {slugify(name) || "brand"}/brand.yaml
        </p>

        {items.length === 0 ? (
          <button
            onClick={() => pickImages(addCheckImages)}
            style={{ width: "100%", minHeight: 340, border: "1px dashed #BFB9AA", background: "transparent", ...mono, fontSize: 12, textTransform: "uppercase", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 24, lineHeight: 1.6 }}
          >
            Drop renders here, or click to choose
            <br />
            They are checked in this tab and never uploaded
          </button>
        ) : (
          <div className="scroll-x" style={{ display: "flex", alignItems: "center", gap: 14, overflowX: "auto", padding: "8px 0" }}>
            {items.map((item, i) => (
              <Thumb key={item.id} item={item} index={i} selected={i === sel} edge={items.length > 5 ? Math.min(i, items.length - 1 - i) : 9} />
            ))}
          </div>
        )}
        <p style={{ margin: 0, ...mono, fontSize: 12, textTransform: "uppercase", color: "#5E5E5A", display: "flex", gap: 16, flexWrap: "wrap" }}>
          <span>Gray = needs a fix · click a render to inspect · drop new images anywhere</span>
          {items.length > 0 ? (
            <>
              <button onClick={() => pickImages(addCheckImages)} style={{ border: 0, background: "transparent", padding: 0, font: "inherit", textTransform: "inherit", textDecoration: "underline" }}>Add images</button>
              <button onClick={clearCheck} style={{ border: 0, background: "transparent", padding: 0, font: "inherit", textTransform: "inherit", textDecoration: "underline" }}>Clear</button>
            </>
          ) : null}
        </p>
        {!brand ? (
          <p role="alert" style={{ margin: 0, ...mono, fontSize: 12, textTransform: "uppercase", color: "#8A2E0C" }}>
            The brand file has problems. Fix them on the Brand screen, then drop your renders again.
          </p>
        ) : null}
      </section>

      <section style={{ marginTop: 96, display: "flex", flexWrap: "wrap", gap: 48, alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 420px", minWidth: 0 }}>
          <h1 className="huge-title" style={{ margin: 0, ...condensed, fontWeight: 800, fontSize: 112, lineHeight: 0.88, letterSpacing: "-0.01em", color: report ? undefined : "#B8B7B1" }}>
            {report ? report.score : "–"}
            <br />
            {report ? statusWord(report.status) : "No renders"}
          </h1>
          <p style={{ margin: "20px 0 0", fontSize: 16, lineHeight: 1.5, maxWidth: 420, color: "#3A3A37" }}>
            {report && selected
              ? `${selected.name} — ${summaryOf(report)}`
              : selected?.state === "error"
                ? `${selected.name} — ${selected.message ?? "could not be checked."}`
                : "Drop your renders above. lookforge measures palette, framing, resolution and exposure on this device, with no AI model. Add your own model for the light check."}
          </p>
          {report?.held ? <p style={{ margin: "10px 0 0", ...mono, fontSize: 12, color: "#8A2E0C" }}>{report.held}</p> : null}
          {report?.visionError ? <p style={{ margin: "10px 0 0", ...mono, fontSize: 12, color: "#8A2E0C" }}>The model did not answer: {report.visionError}</p> : null}
          <div style={{ display: "flex", gap: 8, marginTop: 22, flexWrap: "wrap" }}>
            <button onClick={exportReport} disabled={reports.length === 0} style={{ background: "#0B0B0B", color: "#FFFFFF", border: 0, borderRadius: 999, padding: "11px 18px", fontSize: 14 }}>
              Export report
            </button>
            <button onClick={aiButton} disabled={check.aiRunning || (aiLabel !== undefined && reports.length === 0)} style={{ background: "transparent", border: "1px solid #0B0B0B", borderRadius: 999, padding: "10px 18px", fontSize: 14 }}>
              {check.aiRunning ? "Asking your model…" : aiLabel ? `AI check: ${aiLabel} (your key)` : "AI check: connect a model"}
            </button>
          </div>
          {check.note ? <p role="status" style={{ margin: "12px 0 0", ...mono, fontSize: 12, color: "#5E5E5A" }}>{check.note}</p> : null}
        </div>

        <div style={{ flex: "1 1 460px", minWidth: 0, ...condensed, fontWeight: 700, fontSize: 24 }}>
          {report ? (
            <>
              {rows.map(([k, v]) => (
                <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 16, borderBottom: "2px solid #0B0B0B", padding: "6px 0" }}>
                  <span>{k}</span>
                  <span style={{ textAlign: "right" }} title={k === "Light" && v === "–" ? "Needs a connected model" : undefined}>{v}</span>
                </div>
              ))}
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "2px solid #0B0B0B", padding: "6px 0", marginTop: 36 }}>
                <span>Score</span>
                <span>{report.score} / 100</span>
              </div>
              <div className="g4" style={{ gap: 6, marginTop: 24 }}>
                {Array.from({ length: 4 }, (_, i) => (
                  <div key={i} style={{ height: 48, background: dominant[i]?.hex ?? "#E4E3DE" }} title={dominant[i] ? `${dominant[i]?.hex} · ${Math.round((dominant[i]?.share ?? 0) * 100)}%` : undefined} />
                ))}
              </div>
              <p style={{ margin: "8px 0 0", ...mono, fontWeight: 400, fontSize: 12, color: "#5E5E5A", textTransform: "uppercase" }}>
                Dominant colors · ΔE {Math.round(report.palette.meanDeltaE * 10) / 10} to brand
              </p>
              {report.palette.unchecked.length > 0 ? (
                <p style={{ margin: "6px 0 0", ...mono, fontWeight: 400, fontSize: 12, color: "#5E5E5A", textTransform: "none" }}>
                  Not checked here (no hex given): {report.palette.unchecked.join(", ")}. An AI check can look for them.
                </p>
              ) : null}
            </>
          ) : (
            <p style={{ margin: 0, fontFamily: "'Inter Tight', sans-serif", textTransform: "none", fontWeight: 400, fontSize: 15, lineHeight: 1.5, color: "#5E5E5A" }}>
              The score table appears here: palette match, light, framing, resolution, exposure and forbidden colors.
            </p>
          )}
        </div>
      </section>

      <section style={{ marginTop: 96 }}>
        {gallery.length > 0 ? (
          <div className="g4">
            {gallery.map((item) => (
              <figure key={item.id} style={{ margin: 0 }}>
                <button
                  onClick={() => selectCheck(indexOf(item))}
                  aria-label={`Inspect ${item.name}`}
                  style={{ display: "block", width: "100%", padding: 0, border: 0, background: "transparent", aspectRatio: "4 / 5" }}
                >
                  <img src={item.url} alt={item.name} style={{ width: "100%", height: "100%", aspectRatio: "4 / 5", objectFit: "cover", borderRadius: 14, display: "block" }} />
                </button>
                <figcaption style={{ marginTop: 6, fontSize: 11 }}>
                  {stem(item.name)} —{" "}
                  {item.report?.status === "on brand" ? `on brand, ${item.report.score}` : shorten(item.report?.fixes[0] ?? "needs a fix")}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : null}
        <h2 className="huge-title" style={{ margin: "28px 0 0", ...condensed, fontWeight: 800, fontSize: 88, lineHeight: 0.9, color: items.length === 0 ? "#B8B7B1" : undefined }}>
          Fix {counts.fix + counts.off}, keep {counts.onBrand}
        </h2>
      </section>

      <footer style={{ marginTop: "auto", paddingTop: 64, display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 16, ...mono, fontSize: 12, textTransform: "uppercase" }}>
        <span>lookforge</span>
        <a href={href("brand")} style={{ textDecoration: "none" }}>(Back to brand)</a>
        <span>
          Report · {slugify(name) || "brand"}-{slugify(check.channel) || "all"} · {dateDots(new Date())}
        </span>
        <span>Brand · Generate · Check · Models</span>
      </footer>
    </div>
  );
}
