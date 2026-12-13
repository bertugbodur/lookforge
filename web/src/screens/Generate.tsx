import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ADAPTERS } from "@core/adapters/index.js";
import { renderShotlistCsv, renderShotlistMarkdown } from "@core/generate/shotlist.js";
import type { ImageModelId } from "@core/generate/types.js";
import { CHANNELS } from "@core/presets/channels.js";
import { cardColors } from "../lib/colors.js";
import { copyText, downloadText } from "../lib/download.js";
import { pad2, slugify } from "../lib/format.js";
import { href, useLocation } from "../state/route.js";
import { addReferences, runGenerate, setGenerate, toggleDone, useApp } from "../state/store.js";
import { BrandMenu } from "../ui/BrandMenu.js";
import { Icon, Popover, SelectText, Tabs, pickImages, toast, usePopover } from "../ui/kit.js";
import { Shell } from "../ui/Shell.js";

const MODELS: ImageModelId[] = ["midjourney", "flux", "gemini", "gpt-image"];
const PLACEHOLDER = "Lookbook for the oversized hoodie, 6 frames, desert at dusk";

const cardBase: CSSProperties = { background: "#FFFFFF", borderRadius: 30, padding: 22, display: "flex", flexDirection: "column", gap: 14 };
const circle: CSSProperties = { width: 40, height: 40, borderRadius: "50%", border: "1px solid #E4E3DE", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13 };
const pretty = (id: string): string => (id.charAt(0).toUpperCase() + id.slice(1)).replace(/-/g, " ");
const mono: CSSProperties = { fontFamily: "'JetBrains Mono', monospace" };

async function copy(text: string, what: string) {
  toast((await copyText(text)) ? `${what} copied.` : "Copy was blocked by the browser. Select the text and copy it by hand.");
}

/** One prompt: the first 5 lines, a "Show full" toggle under them, and a copy button that always takes the whole text. */
function PromptCard({ number, title, prompt }: { number: number; title: string; prompt: string }) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const text = useRef<HTMLParagraphElement>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const el = text.current;
      if (el && !open) setCut(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [prompt, open]);

  const clamp: CSSProperties = open ? {} : { display: "-webkit-box", WebkitLineClamp: 5, WebkitBoxOrient: "vertical", overflow: "hidden" };
  return (
    <article style={cardBase}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <span style={circle}>{pad2(number)}</span>
        <button aria-label={`Copy frame ${pad2(number)}`} onClick={() => copy(prompt, `Frame ${pad2(number)}`)} style={{ ...circle, background: "transparent" }}>
          <Icon name="copy" size={15} width={1.8} />
        </button>
      </div>
      <p style={{ margin: 0, fontSize: 16 }}>{title}</p>
      <p ref={text} style={{ margin: 0, ...mono, fontSize: 12, lineHeight: 1.6, color: "#3A3A37", overflowWrap: "anywhere", ...clamp }}>
        {prompt}
      </p>
      {cut || open ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          style={{ alignSelf: "flex-start", border: 0, background: "transparent", padding: 0, fontSize: 13, textDecoration: "underline", color: "#0B0B0B" }}
        >
          {open ? "Show less" : "Show full"}
        </button>
      ) : null}
    </article>
  );
}

function ModelsChip() {
  const app = useApp();
  const { open, setOpen, ref } = usePopover();
  const models = app.generate.models;
  const toggle = (id: ImageModelId) => {
    const next = models.includes(id) ? models.filter((m) => m !== id) : MODELS.filter((m) => m === id || models.includes(m));
    setGenerate({ models: next });
  };
  return (
    <span ref={ref} style={{ position: "relative" }}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} style={{ border: 0, background: "transparent", padding: 0, fontSize: 14, color: "#8A8A86" }}>
        Models: {models.length}
      </button>
      {open ? (
        <Popover>
          {MODELS.map((id) => (
            <label key={id} style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 12px", fontSize: 14, color: "#0B0B0B", cursor: "pointer" }}>
              <input type="checkbox" checked={models.includes(id)} onChange={() => toggle(id)} style={{ accentColor: "#E0632A" }} />
              {ADAPTERS[id].label}
            </label>
          ))}
        </Popover>
      ) : null}
    </span>
  );
}

export default function GenerateScreen() {
  const app = useApp();
  const loc = useLocation();
  const g = app.generate;
  const brand = app.brand;
  const result = g.result;
  const name = String(app.draft.name ?? "");

  useEffect(() => {
    if (loc.anchor === "shotlist") document.getElementById("shotlist")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [loc.anchor, result]);

  const variants = result?.pack.variants ?? [];
  const variant = variants.find((v) => v.id === g.variantId) ?? variants[0];
  const tab = g.models.includes(g.modelTab) ? g.modelTab : g.models[0];
  const prompts = variant && tab ? variant.prompts.filter((p) => p.model === tab) : [];
  const rawNegative = prompts.find((p) => p.negative)?.negative;
  // Midjourney takes avoid terms as a `--no` parameter, so show it the way it is pasted.
  const negative = rawNegative && tab === "midjourney" ? `--no ${rawNegative}` : rawNegative;
  const note = prompts.flatMap((p) => p.notes)[0];
  const tone = cardColors(String(app.draft.palette?.colors?.[0]?.hex ?? "#B5541C").replace(/^(?!#[0-9a-f]{6}$).*$/i, "#B5541C"));
  const deliverable = result?.shotlist.deliverables.find((d) => d.variantId === variant?.id) ?? result?.shotlist.deliverables[0];

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void runGenerate();
  };

  const lightLine = brand ? `${pretty(brand.lighting.hardness)} ${brand.lighting.direction.replace(/-/g, " ")} · ${brand.lighting.temperatureK}K` : "";
  const lensLine = brand ? `${brand.camera.focalLengthMm}mm · f/${brand.camera.aperture}` : "";

  return (
    <Shell
      rail={loc.anchor === "shotlist" ? "shotlist" : "generate"}
      pill={loc.anchor === "shotlist" ? "shotlist" : "generate"}
      bg="#F7F7F5"
      minHeight={1400}
      blobs={[
        { width: 560, height: 560, left: -220, top: 160, background: "#F2B9A0", filter: "blur(150px)", opacity: 0.55 },
        { width: 560, height: 560, right: -220, top: 120, background: "#F5D7B8", filter: "blur(150px)", opacity: 0.6 },
      ]}
      right={<BrandMenu name={name} />}
    >
      <section style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 22, padding: "56px 0 8px" }}>
        <h1 className="big-title" style={{ margin: 0, fontSize: 72, lineHeight: 1, fontWeight: 400, letterSpacing: "-0.035em" }}>
          Describe a shot
        </h1>
        <div style={{ display: "flex", alignItems: "center", background: "#ECEBE7", borderRadius: 14, padding: "4px 4px 4px 16px", gap: 14 }}>
          <span style={{ fontSize: 14, color: "#5E5E5A", textAlign: "left", lineHeight: 1.25 }}>
            Using {name || "your brand"}
            <br />
            brand.yaml
          </span>
          <a href={href("brand")} style={{ textDecoration: "none", background: "#0B0B0B", color: "#FFFFFF", borderRadius: 11, padding: "12px 18px", fontSize: 15 }}>
            Edit brand
          </a>
        </div>
        <p style={{ margin: 0, fontSize: 15, color: "#5E5E5A" }}>
          Prompts for {g.models.length} model{g.models.length === 1 ? "" : "s"}, plus a shot list.{" "}
          {result ? (
            <a href={href("generate", "shotlist")} style={{ color: "#0B0B0B", textDecoration: "none" }}>
              See last result →
            </a>
          ) : null}
        </p>

        <form onSubmit={submit} style={{ width: "100%", maxWidth: 760, marginTop: 18, background: "#FFFFFF", borderRadius: 22, padding: "16px 16px 14px 20px", boxShadow: "0 18px 40px rgba(60,40,20,0.08)", display: "flex", flexDirection: "column", gap: 12, textAlign: "left", boxSizing: "border-box" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <Icon name="search" stroke="#3A3A37" width={1.8} />
            <input
              aria-label="Describe a shot"
              value={g.text}
              placeholder={PLACEHOLDER}
              onChange={(e) => setGenerate({ text: e.target.value })}
              style={{ flex: 1, border: 0, outline: "none", font: "inherit", fontSize: 17, background: "transparent" }}
            />
          </label>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 14, color: "#8A8A86", alignItems: "center" }}>
              <button
                type="button"
                title="Adds pictures to the brand moodboard"
                onClick={() => pickImages((files) => { addReferences(files); toast("Added to the moodboard on the Brand screen."); })}
                style={{ border: 0, background: "transparent", padding: 0, fontSize: 14, color: "#8A8A86" }}
              >
                + Add references
              </button>
              <SelectText
                label="Channel"
                value={g.channel}
                onChange={(id) => setGenerate({ channel: id })}
                options={CHANNELS.map((c) => ({ id: c.id, label: c.label }))}
                style={{ color: "#8A8A86", fontSize: 14 }}
              />
              <ModelsChip />
            </div>
            <button
              type="submit"
              aria-label="Generate"
              aria-busy={g.running}
              disabled={g.running}
              style={{ width: 36, height: 36, borderRadius: "50%", background: "#0B0B0B", color: "#FFFFFF", border: 0, display: "flex", alignItems: "center", justifyContent: "center" }}
            >
              {g.running ? (
                <span style={{ width: 14, height: 14, borderRadius: "50%", border: "2px solid rgba(255,255,255,0.4)", borderTopColor: "#FFFFFF", animation: "spin 0.8s linear infinite" }} />
              ) : (
                <Icon name="up" size={16} width={2.2} />
              )}
            </button>
          </div>
        </form>
        {g.error ? (
          <p role="alert" style={{ margin: 0, fontSize: 14, color: "#8A2E0C", maxWidth: 760 }}>
            {g.error}
          </p>
        ) : null}
      </section>

      <section style={{ display: "flex", flexDirection: "column", gap: 18, marginTop: 24 }}>
        {!result || !variant || !tab ? (
          <article style={{ border: "1px dashed #C9C8C2", background: "rgba(255,255,255,0.5)", borderRadius: 30, padding: 22, minHeight: 150, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
            <p style={{ margin: 0, ...mono, fontSize: 11, textTransform: "uppercase", color: "#5E5E5A" }}>Nothing yet</p>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>
              Describe the shot above and press the arrow. Prompts for each image model and a shot list appear here. This works with no AI model; connect one on the Models screen for smarter frame ideas.
            </p>
          </article>
        ) : (
          <>
            <p style={{ margin: 0, ...mono, fontSize: 12, textTransform: "uppercase", color: "#5E5E5A" }}>
              {result.product} · {variant.label} · {variant.ratio} · planned by{" "}
              {result.pack.planner.kind === "model" ? `${result.pack.planner.provider}:${result.pack.planner.model}` : "built-in templates"}
            </p>
            {variants.length > 1 ? (
              <Tabs
                label="Variant"
                gap={24}
                value={variant.id}
                onChange={(id) => setGenerate({ variantId: id })}
                items={variants.map((v) => ({ id: v.id, label: v.label }))}
              />
            ) : null}
            <Tabs<ImageModelId>
              label="Model"
              value={tab}
              onChange={(id) => setGenerate({ modelTab: id })}
              items={g.models.map((id) => ({ id, label: ADAPTERS[id].label, count: variant.prompts.filter((p) => p.model === id).length }))}
            />
            <div className="g3">
              {prompts.map((p) => {
                const shot = variant.shots.find((s) => s.index === p.shot);
                return <PromptCard key={`${variant.id}-${p.model}-${p.shot}`} number={p.shot} title={`${p.title}${shot ? ` · ${shot.framing}` : ""}`} prompt={p.prompt} />;
              })}
              <article style={{ borderRadius: 30, padding: 22, display: "flex", flexDirection: "column", gap: 14, background: tone.background, color: tone.text }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ ...circle, border: `1.5px solid ${tone.lightText ? "rgba(255,255,255,0.7)" : "rgba(42,28,12,0.5)"}` }}>—</span>
                  <button
                    aria-label="Copy negative prompt"
                    onClick={() => copy(negative ?? "", "Negative prompt")}
                    disabled={!negative}
                    style={{ width: 40, height: 40, borderRadius: "50%", border: 0, background: tone.button.background, color: tone.button.color, display: "flex", alignItems: "center", justifyContent: "center" }}
                  >
                    <Icon name="copy" size={15} width={1.8} />
                  </button>
                </div>
                <p style={{ margin: 0, fontSize: 16 }}>Negative · from brand rules</p>
                <p style={{ margin: 0, ...mono, fontSize: 12, lineHeight: 1.6, opacity: 0.92, overflowWrap: "anywhere" }}>
                  {negative ?? note ?? `${ADAPTERS[tab].label} has no negative prompt field, so the avoid rules are written into each prompt.`}
                </p>
              </article>
            </div>
            {result.pack.warnings.length > 0 ? (
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "#5E5E5A", lineHeight: 1.5 }}>
                {result.pack.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </section>

      <section id="shotlist" style={{ background: "#FFFFFF", borderRadius: 30, padding: 36, marginTop: 8 }}>
        {!result || !deliverable ? (
          <p style={{ margin: 0, fontSize: 15, color: "#5E5E5A", lineHeight: 1.45 }}>
            The shot list shows up here once you describe a shot. It is built from the channel templates and your brand, with no AI model.
          </p>
        ) : (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 40, alignItems: "flex-start" }}>
              <div className="huge-title" style={{ flex: "1 1 380px", minWidth: 0, fontFamily: "'Roboto Condensed', 'Arial Narrow', sans-serif", fontWeight: 800, textTransform: "uppercase", fontSize: 56, lineHeight: 0.92, letterSpacing: "-0.01em" }}>
                {deliverable.rows.map((row) => {
                  const key = `${deliverable.variantId}#${row.frame}`;
                  const done = Boolean(g.done[key]);
                  return (
                    <button
                      key={key}
                      aria-pressed={done}
                      title={done ? "Marked as shot. Click to undo." : "Click to mark as shot."}
                      onClick={() => toggleDone(key)}
                      style={{ display: "flex", gap: 28, border: 0, background: "transparent", padding: 0, font: "inherit", textTransform: "inherit", letterSpacing: "inherit", lineHeight: "inherit", textAlign: "left", color: done ? "#B8B7B1" : "#0B0B0B", width: "100%" }}
                    >
                      <span style={{ width: 64, flex: "none" }}>{pad2(row.frame)}</span>
                      <span>{row.title}</span>
                    </button>
                  );
                })}
              </div>
              <div style={{ flex: "1 1 420px", minWidth: 0, fontFamily: "'Roboto Condensed', 'Arial Narrow', sans-serif", fontWeight: 700, textTransform: "uppercase", fontSize: 20 }}>
                {[
                  ["Channel", deliverable.label],
                  ["Ratio", deliverable.ratio],
                  ["Light", lightLine],
                  ["Lens", lensLine],
                ].map(([k, v]) => (
                  <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 16, borderBottom: "2px solid #0B0B0B", padding: "6px 0" }}>
                    <span>{k}</span>
                    <span style={{ textAlign: "right" }}>{v}</span>
                  </div>
                ))}
                <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "2px solid #0B0B0B", padding: "6px 0", marginTop: 28 }}>
                  <span>Total frames</span>
                  <span>{deliverable.rows.length}</span>
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 24, flexWrap: "wrap", fontFamily: "'Inter Tight', sans-serif", textTransform: "none", fontWeight: 400, fontSize: 14 }}>
                  <button
                    onClick={() => downloadText(`shotlist-${slugify(name) || "brand"}.csv`, renderShotlistCsv(result.shotlist), "text/csv")}
                    style={{ background: "#0B0B0B", color: "#FFFFFF", border: 0, borderRadius: 999, padding: "11px 18px" }}
                  >
                    Download CSV
                  </button>
                  <button onClick={() => copy(renderShotlistMarkdown(result.shotlist), "Shot list")} style={{ background: "transparent", border: "1px solid #D6D6D1", borderRadius: 999, padding: "10px 18px" }}>
                    Copy as Markdown
                  </button>
                </div>
              </div>
            </div>
            <p style={{ margin: "28px 0 0", fontSize: 11, lineHeight: 1.3, color: "#5E5E5A" }}>
              Page 02
              <br />
              Shot list
              <br />
              {name} × lookforge
            </p>
          </>
        )}
      </section>
    </Shell>
  );
}
