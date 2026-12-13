import { useState, type CSSProperties, type ReactNode } from "react";
import { describeLighting } from "@core/generate/style.js";
import {
  CAMERA_ANGLES,
  CAMERA_LOOKS,
  DEPTH_OF_FIELD,
  LIGHT_DIRECTIONS,
  LIGHT_HARDNESS,
  PALETTE_ROLES,
  formatConflict,
  formatIssue,
  type Brand,
  type ParseResult,
} from "@core/schema/index.js";
import { editBrand, saveBrandNow, undoBrand, type Draft } from "../state/store.js";
import { Icon, Segmented, Switch, toast, type IconName } from "../ui/kit.js";

export type Section = "palette" | "light" | "camera" | "materials" | "mood" | "rules";

export const SECTIONS: { id: Section; label: string; icon: IconName }[] = [
  { id: "palette", label: "Palette", icon: "palette" },
  { id: "light", label: "Light", icon: "sun" },
  { id: "camera", label: "Camera", icon: "camera" },
  { id: "materials", label: "Materials", icon: "materials" },
  { id: "mood", label: "Mood", icon: "star" },
  { id: "rules", label: "Rules", icon: "list" },
];

export type PreviewRatio = "4:5" | "9:16" | "16:9";

type Path = (string | number)[];

/** Sets one value inside the brand, creating the objects on the way. */
function setAt(path: Path, value: unknown): void {
  editBrand((draft) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let o: any = draft;
    for (let i = 0; i < path.length - 1; i++) {
      const key = path[i] as string | number;
      if (o[key] === null || o[key] === undefined) o[key] = typeof path[i + 1] === "number" ? [] : {};
      o = o[key];
    }
    const last = path[path.length - 1] as string | number;
    if (value === undefined) delete o[last];
    else o[last] = value;
  });
}

const num = (raw: string): number | string => (raw.trim() === "" ? "" : Number(raw));

const gray: CSSProperties = {
  background: "#F4F4F2",
  borderRadius: 10,
  padding: "9px 10px",
  fontSize: 13,
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: 8,
};

const dim: CSSProperties = { color: "#8A8A86", flex: "none" };
const right: CSSProperties = { textAlign: "right", width: "100%" };

function Label({ children }: { children: ReactNode }) {
  return <p style={{ margin: "0 0 8px", fontSize: 14, color: "#5E5E5A" }}>{children}</p>;
}

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className="field" style={{ ...gray, ...(wide ? { gridColumn: "1 / -1" } : {}) }}>
      <span style={dim}>{label}</span>
      {children}
    </label>
  );
}

function TextInput({
  value,
  onChange,
  placeholder,
  label,
  align = "right",
  mono,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  label?: string;
  align?: "left" | "right";
  mono?: boolean;
}) {
  return (
    <input
      className="bare"
      aria-label={label}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      style={{ ...(align === "right" ? right : { width: "100%" }), ...(mono ? { fontFamily: "'JetBrains Mono', monospace" } : {}) }}
    />
  );
}

function NativeSelect({
  value,
  options,
  onChange,
  label,
}: {
  value: string;
  options: { id: string; label: string }[];
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <select className="bare" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} style={{ ...right, textAlignLast: "right", cursor: "pointer" }}>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

const pretty = (id: string): string => (id.charAt(0).toUpperCase() + id.slice(1)).replace(/-/g, " ");

function SmallButton({ children, onClick, label }: { children: ReactNode; onClick: () => void; label?: string }) {
  return (
    <button
      aria-label={label}
      onClick={onClick}
      style={{ background: "transparent", border: "1px solid #D6D6D1", borderRadius: 999, padding: "8px 14px", fontSize: 13, display: "flex", gap: 6, alignItems: "center", alignSelf: "flex-start" }}
    >
      {children}
    </button>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      aria-label={label}
      onClick={onClick}
      style={{ flex: "none", width: 24, height: 24, borderRadius: "50%", border: 0, background: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", color: "#8A8A86" }}
    >
      <Icon name="x" size={12} width={2} />
    </button>
  );
}

/** A list of text lines the user can edit, remove and add to. */
function ListEditor({
  title,
  items,
  path,
  placeholder,
  max,
}: {
  title: string;
  items: string[];
  path: Path;
  placeholder: string;
  max?: number;
}) {
  const [next, setNext] = useState("");
  const add = () => {
    const text = next.trim();
    if (!text || (max !== undefined && items.length >= max)) return;
    setAt(path, [...items, text]);
    setNext("");
  };
  return (
    <div>
      <Label>{title}</Label>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {items.map((item, i) => (
          <div key={i} className="field" style={gray}>
            <TextInput align="left" label={`${title} ${i + 1}`} value={item} onChange={(v) => setAt([...path, i], v)} />
            <RemoveButton label={`Remove ${title} ${i + 1}`} onClick={() => setAt(path, items.filter((_, j) => j !== i))} />
          </div>
        ))}
        {max === undefined || items.length < max ? (
          <div className="field" style={{ ...gray, background: "#FFFFFF", border: "1px dashed #D6D6D1" }}>
            <input
              className="bare"
              aria-label={`Add to ${title}`}
              value={next}
              placeholder={placeholder}
              onChange={(e) => setNext(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add();
                }
              }}
              style={{ width: "100%" }}
            />
            <button aria-label={`Add to ${title}`} onClick={add} style={{ border: 0, background: "transparent", display: "flex", padding: 0 }}>
              <Icon name="plus" size={14} width={2} />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function CameraFields({ d }: { d: Draft }) {
  const c = d.camera ?? {};
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
      <Field label="Lens">
        <span style={{ display: "flex", alignItems: "center", gap: 2 }}>
          <input className="bare" aria-label="Focal length in millimetres" type="number" min={8} max={800} value={c.focalLengthMm ?? ""} onChange={(e) => setAt(["camera", "focalLengthMm"], num(e.target.value))} style={{ ...right, width: 48 }} />
          mm
        </span>
      </Field>
      <Field label="f/">
        <input className="bare" aria-label="Aperture" type="number" step={0.1} min={0.95} max={32} value={c.aperture ?? ""} onChange={(e) => setAt(["camera", "aperture"], num(e.target.value))} style={right} />
      </Field>
      <Field label="Angle">
        <NativeSelect label="Camera angle" value={c.angle ?? "eye-level"} onChange={(v) => setAt(["camera", "angle"], v)} options={CAMERA_ANGLES.map((a) => ({ id: a, label: pretty(a) }))} />
      </Field>
      <Field label="Grain">
        <NativeSelect label="Camera look" value={c.look ?? "digital"} onChange={(v) => setAt(["camera", "look"], v)} options={CAMERA_LOOKS.map((a) => ({ id: a, label: pretty(a) }))} />
      </Field>
    </div>
  );
}

function PaletteEditor({ d, canExtract, onExtract }: { d: Draft; canExtract: boolean; onExtract: () => void }) {
  const colors: Draft[] = d.palette?.colors ?? [];
  const forbidden: Draft[] = d.palette?.forbidden ?? [];
  const total = colors.reduce((sum, c) => sum + (Number(c.usage) || 0), 0);
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {colors.map((c, i) => (
          <div key={i} style={{ ...gray, flexDirection: "column", alignItems: "stretch" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="color"
                aria-label={`${c.name || "Color"} swatch`}
                value={/^#[0-9a-f]{6}$/i.test(String(c.hex)) ? String(c.hex).toLowerCase() : "#999999"}
                onChange={(e) => setAt(["palette", "colors", i, "hex"], e.target.value.toUpperCase())}
                style={{ width: 28, height: 28, padding: 0, border: 0, borderRadius: "50%", background: "none", flex: "none" }}
              />
              <TextInput align="left" label={`Color ${i + 1} name`} value={String(c.name ?? "")} onChange={(v) => setAt(["palette", "colors", i, "name"], v)} />
              <TextInput mono label={`Color ${i + 1} hex`} value={String(c.hex ?? "")} onChange={(v) => setAt(["palette", "colors", i, "hex"], v)} />
              <RemoveButton label={`Remove ${c.name || "color"}`} onClick={() => setAt(["palette", "colors"], colors.filter((_, j) => j !== i))} />
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", color: "#5E5E5A" }}>
              <NativeSelect label={`${c.name || "Color"} role`} value={c.role ?? "primary"} onChange={(v) => setAt(["palette", "colors", i, "role"], v)} options={PALETTE_ROLES.map((r) => ({ id: r, label: pretty(r) }))} />
              <span style={{ display: "flex", alignItems: "center", gap: 2, flex: "none" }}>
                <input className="bare" aria-label={`${c.name || "Color"} usage in percent`} type="number" min={0} max={100} value={c.usage ?? ""} onChange={(e) => setAt(["palette", "colors", i, "usage"], num(e.target.value))} style={{ width: 40, textAlign: "right" }} />%
              </span>
            </div>
          </div>
        ))}
      </div>
      <p style={{ margin: 0, fontSize: 12, color: total > 100 ? "#8A2E0C" : "#8A8A86" }}>
        Usage adds up to {Math.round(total * 100) / 100}% (it cannot go over 100%).
      </p>
      <SmallButton onClick={() => setAt(["palette", "colors"], [...colors, { name: "New color", hex: "#888888", role: "secondary", usage: 0 }])}>
        <Icon name="plus" size={13} width={2} /> Add color
      </SmallButton>
      {canExtract ? (
        <SmallButton onClick={onExtract}>
          <Icon name="palette" size={13} width={1.8} /> Extract from moodboard
        </SmallButton>
      ) : null}

      <div style={{ borderTop: "1px solid #EEEDE8", paddingTop: 16, display: "flex", flexDirection: "column", gap: 8 }}>
        <p style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>Forbidden colors</p>
        {forbidden.map((f, i) => (
          <div key={i} style={gray}>
            <TextInput align="left" label={`Forbidden color ${i + 1} name`} value={String(f.name ?? "")} onChange={(v) => setAt(["palette", "forbidden", i, "name"], v)} />
            <TextInput mono label={`Forbidden color ${i + 1} hex`} placeholder="#hex (optional)" value={String(f.hex ?? "")} onChange={(v) => setAt(["palette", "forbidden", i, "hex"], v.trim() === "" ? undefined : v)} />
            <RemoveButton label={`Remove forbidden ${f.name || "color"}`} onClick={() => setAt(["palette", "forbidden"], forbidden.filter((_, j) => j !== i))} />
          </div>
        ))}
        <SmallButton onClick={() => setAt(["palette", "forbidden"], [...forbidden, { name: "neon green", hex: "#39FF14" }])}>
          <Icon name="plus" size={13} width={2} /> Add forbidden color
        </SmallButton>
      </div>
    </>
  );
}

function LightEditor({ d }: { d: Draft }) {
  const l = d.lighting ?? {};
  const k = Number(l.temperatureK) || 5200;
  return (
    <>
      <div>
        <Label>Direction</Label>
        <Segmented label="Light direction" columns={3} value={l.direction} onChange={(v) => setAt(["lighting", "direction"], v)} options={LIGHT_DIRECTIONS.map((x) => ({ id: x, label: pretty(x) }))} />
      </div>
      <div>
        <Label>Hardness</Label>
        <Segmented label="Light hardness" value={l.hardness} onChange={(v) => setAt(["lighting", "hardness"], v)} options={LIGHT_HARDNESS.map((x) => ({ id: x, label: pretty(x) }))} />
      </div>
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
          <label htmlFor="kelvin" style={{ color: "#5E5E5A" }}>Color temperature</label>
          <span>{k}K</span>
        </div>
        <input id="kelvin" type="range" min={Math.min(2000, k)} max={Math.max(7000, k)} step={100} value={k} onChange={(e) => setAt(["lighting", "temperatureK"], Number(e.target.value))} style={{ width: "100%", accentColor: "#E0632A", marginTop: 10 }} />
      </div>
      <Switch label="Golden hour only" checked={Boolean(l.goldenHourOnly)} onChange={(on) => setAt(["lighting", "goldenHourOnly"], on)} />
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 }}>
        <Field label="Shadows">
          <TextInput label="Shadow character" placeholder="for example long, defined" value={String(l.shadows ?? "")} onChange={(v) => setAt(["lighting", "shadows"], v.trim() === "" ? undefined : v)} />
        </Field>
      </div>
      <div style={{ borderTop: "1px solid #EEEDE8", paddingTop: 16 }}>
        <p style={{ margin: "0 0 10px", fontSize: 14, fontWeight: 500 }}>Camera</p>
        <CameraFields d={d} />
      </div>
    </>
  );
}

function CameraEditor({ d }: { d: Draft }) {
  const c = d.camera ?? {};
  return (
    <>
      <CameraFields d={d} />
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 }}>
        <Field label="Depth of field">
          <NativeSelect
            label="Depth of field"
            value={c.depthOfField ?? ""}
            onChange={(v) => setAt(["camera", "depthOfField"], v === "" ? undefined : v)}
            options={[{ id: "", label: "Not set" }, ...DEPTH_OF_FIELD.map((x) => ({ id: x, label: pretty(x) }))]}
          />
        </Field>
      </div>
    </>
  );
}

function MaterialsEditor({ d }: { d: Draft }) {
  const materials: Draft[] = d.materials ?? [];
  return (
    <>
      {materials.map((m, i) => (
        <div key={i} style={{ ...gray, flexDirection: "column", alignItems: "stretch" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <TextInput align="left" label={`Material ${i + 1} name`} placeholder="Material" value={String(m.name ?? "")} onChange={(v) => setAt(["materials", i, "name"], v)} />
            <RemoveButton label={`Remove ${m.name || "material"}`} onClick={() => setAt(["materials"], materials.filter((_, j) => j !== i))} />
          </div>
          <TextInput align="left" label={`Material ${i + 1} look`} placeholder="How it looks" value={String(m.look ?? "")} onChange={(v) => setAt(["materials", i, "look"], v)} />
        </div>
      ))}
      <SmallButton onClick={() => setAt(["materials"], [...materials, { name: "New material", look: "describe how it looks" }])}>
        <Icon name="plus" size={13} width={2} /> Add material
      </SmallButton>
    </>
  );
}

function MoodEditor({ d }: { d: Draft }) {
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 }}>
        <Field label="Name">
          <TextInput label="Brand name" value={String(d.name ?? "")} onChange={(v) => setAt(["name"], v)} />
        </Field>
        <Field label="Segment">
          <TextInput label="Segment" value={String(d.segment ?? "")} onChange={(v) => setAt(["segment"], v)} />
        </Field>
        <Field label="Tagline" wide>
          <TextInput label="Tagline" value={String(d.tagline ?? "")} onChange={(v) => setAt(["tagline"], v)} />
        </Field>
      </div>
      <ListEditor title="Mood words (3 to 6)" items={d.mood ?? []} path={["mood"]} placeholder="Add a word" max={6} />
      <ListEditor title="Backgrounds" items={d.backgrounds ?? []} path={["backgrounds"]} placeholder="Add a place" />
    </>
  );
}

function RulesEditor({ d }: { d: Draft }) {
  return (
    <>
      <ListEditor title="Do" items={d.do ?? []} path={["do"]} placeholder="Add a rule" />
      <ListEditor title="Don't" items={d.dont ?? []} path={["dont"]} placeholder="Add a rule" />
      <ListEditor title="Composition" items={d.composition?.rules ?? []} path={["composition", "rules"]} placeholder="Add a rule" />
    </>
  );
}

export function Inspector({
  d,
  brand,
  parsed,
  section,
  setSection,
  ratio,
  setRatio,
  canExtract,
  onExtract,
  canUndo,
}: {
  d: Draft;
  brand: Brand | undefined;
  parsed: ParseResult;
  section: Section;
  setSection: (s: Section) => void;
  ratio: PreviewRatio;
  setRatio: (r: PreviewRatio) => void;
  canExtract: boolean;
  onExtract: () => void;
  canUndo: boolean;
}) {
  const title = SECTIONS.find((s) => s.id === section)?.label ?? "";
  const preview = brand
    ? `${describeLighting(brand)}, ${brand.camera.focalLengthMm}mm ${brand.camera.look === "film" ? "film grain" : "digital"}`
    : "Fix the problems below to see the preview.";
  const notes = parsed.ok
    ? parsed.conflicts.map((c) => ({ key: c.code + c.paths.join(), text: `Conflict: ${c.message}`, hint: formatConflict(c) }))
    : parsed.issues.slice(0, 4).map((i) => ({ key: i.path + i.message, text: `Problem: ${formatIssue(i)}`, hint: "" }));

  return (
    <aside aria-label="Inspector" style={{ flex: "1 1 400px", minWidth: 0, background: "rgba(255,255,255,0.85)", borderRadius: 30, display: "flex", overflow: "hidden" }}>
      <div style={{ flex: "1 1 auto", minWidth: 0, padding: 20, display: "flex", flexDirection: "column", gap: 18, borderRight: "1px solid #EEEDE8" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <Segmented<PreviewRatio>
            compact
            label="Reference preview ratio"
            value={ratio}
            onChange={setRatio}
            options={[
              { id: "4:5", label: "4:5" },
              { id: "9:16", label: "9:16" },
              { id: "16:9", label: "16:9" },
            ]}
          />
          <button
            onClick={() => {
              saveBrandNow();
              toast("Saved in this browser.");
            }}
            style={{ background: "#1A1A1A", color: "#FFFFFF", border: 0, borderRadius: 10, padding: "9px 14px", fontSize: 13 }}
          >
            Save
          </button>
        </div>
        <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{title}</h2>

        {section === "palette" ? <PaletteEditor d={d} canExtract={canExtract} onExtract={onExtract} /> : null}
        {section === "light" ? <LightEditor d={d} /> : null}
        {section === "camera" ? <CameraEditor d={d} /> : null}
        {section === "materials" ? <MaterialsEditor d={d} /> : null}
        {section === "mood" ? <MoodEditor d={d} /> : null}
        {section === "rules" ? <RulesEditor d={d} /> : null}

        {canUndo ? <SmallButton onClick={undoBrand}>Undo extract</SmallButton> : null}

        <div style={{ background: "#F4F4F2", borderRadius: 16, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ background: "#FFFFFF", border: "1px solid #E4E3DE", borderRadius: 10, padding: "10px 12px", fontFamily: "'JetBrains Mono', monospace", fontSize: 12, lineHeight: 1.5, color: "#3A3A37" }}>
            {preview}
          </div>
          {notes.length === 0 ? (
            <div style={{ background: "#FFFFFF", border: "1px solid #E4E3DE", borderRadius: 10, padding: "10px 12px", fontSize: 12, color: "#5E5E5A" }}>No conflicts found.</div>
          ) : (
            notes.map((n) => (
              <div
                key={n.key}
                title={n.hint}
                style={{ background: "#FFFFFF", border: "1px solid #E0632A", boxShadow: "0 0 0 3px rgba(224,99,42,0.15)", borderRadius: 10, padding: "10px 12px", fontSize: 12, color: "#8A2E0C" }}
              >
                {n.text}
              </div>
            ))
          )}
        </div>
      </div>
      <nav aria-label="Inspector sections" style={{ flex: "none", width: 84, padding: "16px 8px", display: "flex", flexDirection: "column", gap: 6, alignItems: "stretch" }}>
        {SECTIONS.map((s) => {
          const on = s.id === section;
          return (
            <button
              key={s.id}
              aria-pressed={on}
              onClick={() => setSection(s.id)}
              style={{
                border: 0,
                background: on ? "#FFFFFF" : "transparent",
                borderRadius: 14,
                padding: "10px 4px",
                fontSize: 12,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 6,
                color: on ? "#0B0B0B" : "#3A3A37",
                boxShadow: on ? "0 2px 8px rgba(0,0,0,0.08)" : undefined,
              }}
            >
              <Icon name={s.icon} size={20} width={1.5} stroke={on ? "#E0632A" : "currentColor"} />
              {s.label}
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
