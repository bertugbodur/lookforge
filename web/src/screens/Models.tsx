import { useState, type CSSProperties } from "react";
import { PROVIDER_INFO } from "@core/providers/index.js";
import type { Creativity, ProviderId } from "@core/providers/types.js";
import { cardColors } from "../lib/colors.js";
import {
  connectedIds,
  disconnectProvider,
  saveProviderSettings,
  setKey,
  setProviderSetting,
  setRemember,
  setRole,
  testProvider,
  useApp,
  type Role,
} from "../state/store.js";
import { Icon, Segmented, SelectText, Switch, Tabs, toast } from "../ui/kit.js";
import { Shell } from "../ui/Shell.js";

type Group = "cloud" | "local" | "custom";

interface CardInfo {
  id: ProviderId;
  group: Group;
  letter?: string;
  title: string;
  /** Short name used in the "Which model does what" rows. */
  short: string;
  blurb: string;
  /** Who receives the key and pictures, for the privacy line. */
  recipient: string;
}

const CARDS: CardInfo[] = [
  { id: "gemini", group: "cloud", letter: "G", title: "Google Gemini", short: "Gemini", blurb: "Prompts · Check · Brand extract", recipient: "Google" },
  { id: "openai", group: "cloud", letter: "O", title: "OpenAI", short: "OpenAI", blurb: "Prompts · Check · Brand extract", recipient: "OpenAI" },
  { id: "anthropic", group: "cloud", letter: "A", title: "Anthropic", short: "Anthropic", blurb: "Prompts · Check · Brand extract", recipient: "Anthropic" },
  { id: "ollama", group: "local", letter: "L", title: "Ollama · local", short: "Ollama · local", blurb: "localhost:11434 · free, offline", recipient: "your own Ollama server" },
  { id: "custom", group: "custom", title: "Custom endpoint", short: "Custom endpoint", blurb: "Any OpenAI-compatible API · OpenRouter, Groq, LM Studio", recipient: "the endpoint you entered" },
];

const ROLES: { role: Role; label: string; off: string; needsVision?: boolean }[] = [
  { role: "prompts", label: "Writing prompts", off: "Built-in templates" },
  { role: "vision", label: "Image check (vision)", off: "Local checks only", needsVision: true },
  { role: "extract", label: "Brand from reference images", off: "Palette only", needsVision: true },
];

const circle = (extra: CSSProperties = {}): CSSProperties => ({
  width: 40,
  height: 40,
  borderRadius: "50%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: 13,
  ...extra,
});

const gray: CSSProperties = { border: "1px solid #E4E3DE", background: "#F4F4F2", borderRadius: 10, padding: "10px 12px" };

export default function ModelsScreen() {
  const app = useApp();
  const [group, setGroup] = useState<Group>("cloud");
  const [selected, setSelected] = useState<ProviderId>("gemini");
  const [reveal, setReveal] = useState(false);
  const connected = connectedIds(app);
  const colors: string[] = (app.draft.palette?.colors ?? []).map((c: { hex?: unknown }) => String(c.hex)).filter((h: string) => /^#[0-9a-f]{6}$/i.test(h));
  const tone = (id: ProviderId) => cardColors(colors[Math.max(0, connected.indexOf(id)) % Math.max(1, colors.length)] ?? "#1C1B19");

  const card = CARDS.find((c) => c.id === selected) ?? CARDS[0]!;
  const info = PROVIDER_INFO[selected];
  const settings = app.providers[selected];
  const status = app.status[selected];
  const key = app.keys[selected];
  const hasKey = info.needsKey || selected === "custom";
  const counts: Record<Group, number> = { cloud: 3, local: 1, custom: 1 };

  const choose = (id: ProviderId) => {
    setSelected(id);
    setReveal(false);
    const g = CARDS.find((c) => c.id === id)?.group;
    if (g) setGroup(g);
  };

  const roleOptions = (needsVision: boolean, off: string) => [
    { id: "off", label: off },
    ...connected
      .filter((id) => !needsVision || app.status[id].vision !== false)
      .map((id) => ({ id, label: CARDS.find((c) => c.id === id)?.short ?? id })),
  ];

  const statusBox = () => {
    if (status.state === "testing") return <span>Testing…</span>;
    if (status.state === "connected") {
      return (
        <>
          <span>
            Connected · {status.vision === true ? "vision supported" : status.vision === false ? "text only (no image support)" : "no model chosen yet"}
          </span>
          {status.latencyMs !== undefined ? <span style={{ fontFamily: "'JetBrains Mono', monospace", color: "#5E5E5A" }}>{status.latencyMs} ms</span> : null}
        </>
      );
    }
    if (status.state === "failed") return <span style={{ color: "#8A2E0C" }}>Not connected</span>;
    return <span style={{ color: "#5E5E5A" }}>Not tested yet</span>;
  };

  const privacy = settings.remember
    ? `Your key is saved on this device, unencrypted, in this browser's local storage. Anyone who can open this browser profile can read it. Turn "Remember on this device" off on a shared computer. Images still go straight from your browser to ${card.recipient}, nowhere else.`
    : `Your key is kept in this tab only and is forgotten when you close it. Images go straight from your browser to ${card.recipient}, nowhere else.`;

  return (
    <Shell
      rail="models"
      pill="models"
      shotlist={false}
      bg="#F1F1EF"
      minHeight={1100}
      blobs={[
        { width: 600, height: 600, right: -120, top: -200, background: "#E3E8C8", filter: "blur(140px)", opacity: 0.65 },
        { width: 520, height: 520, left: "20%", bottom: -260, background: "#F3C9A6", filter: "blur(140px)", opacity: 0.45 },
      ]}
      right={
        <span style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid #D6D6D1", background: "rgba(255,255,255,0.6)", borderRadius: 999, padding: "10px 16px", fontSize: 14 }}>
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: connected.length > 0 ? "#7FA300" : "#C9C8C2" }} />
          {connected.length === 0 ? "No model connected" : `${connected.length} model${connected.length === 1 ? "" : "s"} connected`}
        </span>
      }
    >
      <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        <main style={{ flex: "999 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 28 }}>
          <section>
            <p className="hero-title" style={{ margin: 0, fontSize: 34, lineHeight: 1.15, fontWeight: 500, letterSpacing: "-0.02em" }}>
              Bring your own model.
            </p>
            <p className="hero-title" style={{ margin: 0, fontSize: 34, lineHeight: 1.15, fontWeight: 400, letterSpacing: "-0.02em", color: "#9A9A96" }}>
              Keys stay in your browser.
            </p>
          </section>

          <Tabs<Group>
            label="Provider type"
            value={group}
            onChange={(g) => {
              setGroup(g);
              const first = CARDS.find((c) => c.group === g);
              if (first) choose(first.id);
            }}
            items={[
              { id: "cloud", label: "Cloud", count: counts.cloud },
              { id: "local", label: "Local", count: counts.local },
              { id: "custom", label: "Custom", count: counts.custom },
            ]}
          />

          <div className="g3">
            {CARDS.map((c) => {
              const on = app.status[c.id].state === "connected";
              const t = tone(c.id);
              const isSelected = c.id === selected;
              const ring: CSSProperties = isSelected ? { outline: "2px solid #0B0B0B", outlineOffset: 3 } : {};
              const blurb = c.id === "ollama" ? (on ? `${app.providers.ollama.baseUrl.replace(/^https?:\/\//, "")} · free, offline` : "Not connected · free, offline") : c.id === "custom" ? c.blurb : on ? c.blurb : "Not connected";
              return (
                <article
                  key={c.id}
                  tabIndex={0}
                  role="button"
                  aria-label={`${c.title}${on ? ", connected" : ", not connected"}`}
                  aria-pressed={isSelected}
                  onClick={() => choose(c.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      choose(c.id);
                    }
                  }}
                  style={{
                    borderRadius: 30,
                    padding: 22,
                    minHeight: 190,
                    boxSizing: "border-box",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    cursor: "pointer",
                    ...ring,
                    ...(on ? { background: t.background, color: t.text } : { background: "#FFFFFF" }),
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={circle(on ? { border: `1.5px solid ${t.lightText ? "rgba(255,255,255,0.6)" : "rgba(42,28,12,0.5)"}` } : { border: "1px solid #E4E3DE" })}>
                      {c.letter ?? <Icon name="link" size={15} width={1.8} />}
                    </span>
                    {on ? (
                      <span style={{ background: "#D9F35B", color: "#2C3A00", borderRadius: 999, padding: "5px 10px", fontSize: 12, height: "fit-content" }}>Connected</span>
                    ) : (
                      <span aria-hidden="true" style={circle({ border: "1px solid #E4E3DE" })}>
                        <Icon name="plus" size={14} width={2} />
                      </span>
                    )}
                  </div>
                  <div>
                    <p style={{ margin: 0, fontSize: 22 }}>{c.title}</p>
                    <p style={{ margin: "6px 0 0", fontSize: 12, ...(on ? { opacity: 0.75 } : { color: "#8A8A86" }) }}>{blurb}</p>
                  </div>
                </article>
              );
            })}
            <article style={{ background: "rgba(255,255,255,0.5)", border: "1px dashed #C9C8C2", borderRadius: 30, padding: 22, minHeight: 190, boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
              <p style={{ margin: 0, fontFamily: "'JetBrains Mono', monospace", fontSize: 11, textTransform: "uppercase", color: "#5E5E5A" }}>No model?</p>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>lookforge still works: template prompts, shot lists and local palette, framing and exposure checks.</p>
            </article>
          </div>

          <article style={{ background: "#FFFFFF", borderRadius: 30, padding: 22 }}>
            <p style={{ margin: "0 0 14px", fontSize: 16, fontWeight: 500 }}>Which model does what</p>
            <div style={{ display: "flex", flexDirection: "column" }}>
              {ROLES.map((r) => {
                const value = app.roles[r.role];
                const isOff = value === "off";
                return (
                  <div key={r.role} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 0", borderBottom: "1px solid #EEEDE8", fontSize: 15 }}>
                    <span>{r.label}</span>
                    <SelectText
                      label={r.label}
                      value={value}
                      onChange={(id) => setRole(r.role, id as ProviderId | "off")}
                      options={roleOptions(Boolean(r.needsVision), r.off)}
                      style={isOff ? { color: "#9A9A96" } : undefined}
                    />
                  </div>
                );
              })}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 0", fontSize: 15, color: "#9A9A96" }}>
                <span>Generate images (optional)</span>
                <SelectText label="Generate images" value="off" onChange={() => undefined} options={[{ id: "off", label: "Off" }]} />
              </div>
            </div>
          </article>
        </main>

        <aside aria-label={`${card.title} settings`} style={{ flex: "1 1 400px", minWidth: 0, background: "rgba(255,255,255,0.88)", borderRadius: 30, padding: 22, display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{info.label}</h2>
            {status.state === "connected" ? (
              <button
                onClick={() => {
                  disconnectProvider(selected);
                  toast(`${info.label} disconnected. Its key was removed from this tab and from this device.`);
                }}
                style={{ background: "transparent", border: "1px solid #D6D6D1", borderRadius: 10, padding: "8px 12px", fontSize: 13 }}
              >
                Disconnect
              </button>
            ) : null}
          </div>

          {selected === "ollama" || selected === "custom" ? (
            <div>
              <label htmlFor="base-url" style={{ display: "block", margin: "0 0 8px", fontSize: 14, color: "#5E5E5A" }}>
                {selected === "ollama" ? "Ollama address" : "Endpoint address"}
              </label>
              <input
                id="base-url"
                value={settings.baseUrl}
                placeholder={selected === "ollama" ? "http://localhost:11434" : "https://api.example.com/v1"}
                onChange={(e) => setProviderSetting(selected, { baseUrl: e.target.value })}
                style={{ ...gray, width: "100%", boxSizing: "border-box", fontFamily: "'JetBrains Mono', monospace", fontSize: 13 }}
              />
            </div>
          ) : null}

          {hasKey ? (
            <div>
              <label htmlFor="key" style={{ display: "block", margin: "0 0 8px", fontSize: 14, color: "#5E5E5A" }}>
                API key{selected === "custom" ? " (optional)" : ""}
              </label>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  id="key"
                  type={reveal ? "text" : "password"}
                  autoComplete="off"
                  spellCheck={false}
                  value={key}
                  onChange={(e) => setKey(selected, e.target.value)}
                  style={{ ...gray, flex: 1, minWidth: 0, fontFamily: "'JetBrains Mono', monospace", fontSize: 13 }}
                />
                <button aria-label={reveal ? "Hide key" : "Show key"} aria-pressed={reveal} onClick={() => setReveal(!reveal)} style={{ border: "1px solid #E4E3DE", background: "#FFFFFF", borderRadius: 10, padding: "0 12px" }}>
                  <Icon name="eye" size={16} width={1.8} />
                </button>
              </div>
              <p style={{ margin: "6px 0 0", fontSize: 12, color: "#8A8A86" }}>Get a key from your provider's console. It never reaches a lookforge server.</p>
            </div>
          ) : null}

          <div>
            <label htmlFor="model" style={{ display: "block", margin: "0 0 8px", fontSize: 14, color: "#5E5E5A" }}>
              Model
            </label>
            <div style={{ ...gray, display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 14, gap: 8 }}>
              <input
                id="model"
                list="model-ids"
                value={settings.model}
                placeholder={status.modelIds.length > 0 ? "Pick a vision model from your account" : "Model id, for example from your provider's docs"}
                onChange={(e) => setProviderSetting(selected, { model: e.target.value })}
                style={{ border: 0, outline: "none", background: "transparent", font: "inherit", width: "100%", minWidth: 0 }}
              />
              <datalist id="model-ids">
                {status.modelIds.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <Icon name="chevron" size={14} width={2} />
            </div>
            <p style={{ margin: "6px 0 0", fontSize: 12, color: "#8A8A86" }}>
              {status.modelIds.length > 0 ? `${status.modelIds.length} models listed by your account.` : "Run Test connection to list the models your account can use."}
            </p>
          </div>

          <div>
            <p style={{ margin: "0 0 8px", fontSize: 14, color: "#5E5E5A" }}>Creativity</p>
            <Segmented<Creativity>
              label="Creativity"
              value={settings.creativity}
              onChange={(v) => setProviderSetting(selected, { creativity: v })}
              options={[
                { id: "strict", label: "Strict" },
                { id: "balanced", label: "Balanced" },
                { id: "loose", label: "Loose" },
              ]}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12, borderTop: "1px solid #EEEDE8", paddingTop: 16 }}>
            <Switch label="Remember on this device" checked={settings.remember} onChange={(on) => setRemember(selected, on)} />
            <Switch label="Send reference images" checked={settings.sendImages} onChange={(on) => setProviderSetting(selected, { sendImages: on })} />
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => void testProvider(selected)} disabled={status.state === "testing"} style={{ flex: 1, background: "#0B0B0B", color: "#FFFFFF", border: 0, borderRadius: 999, padding: 12, fontSize: 14 }}>
              {status.state === "testing" ? "Testing…" : "Test connection"}
            </button>
            <button
              onClick={() => {
                saveProviderSettings();
                toast(settings.remember ? "Saved on this device, key included." : "Saved. The key stays in this tab only.");
              }}
              style={{ flex: 1, background: "transparent", border: "1px solid #D6D6D1", borderRadius: 999, padding: 11, fontSize: 14 }}
            >
              Save
            </button>
          </div>

          <div role="status" aria-live="polite" style={{ background: "#F4F4F2", borderRadius: 16, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ background: "#FFFFFF", border: "1px solid #E4E3DE", borderRadius: 10, padding: "10px 12px", fontSize: 13, display: "flex", justifyContent: "space-between", gap: 8 }}>{statusBox()}</div>
            {status.problems.map((p) => (
              <div key={p} style={{ background: "#FFFFFF", border: "1px solid #E0632A", borderRadius: 10, padding: "10px 12px", fontSize: 12, lineHeight: 1.5, color: "#8A2E0C" }}>
                {p}
              </div>
            ))}
            {info.browser !== "documented" ? (
              <div style={{ background: "#FFFFFF", border: "1px solid #E4E3DE", borderRadius: 10, padding: "10px 12px", fontSize: 12, lineHeight: 1.5, color: "#3A3A37" }}>
                Browser access not confirmed. {info.browserNote} If the test fails with a network error, use the command line for this provider.
              </div>
            ) : (
              <div style={{ background: "#FFFFFF", border: "1px solid #E4E3DE", borderRadius: 10, padding: "10px 12px", fontSize: 12, lineHeight: 1.5, color: "#3A3A37" }}>{info.browserNote}</div>
            )}
            <div style={{ background: "#FFFFFF", border: "1px solid #E4E3DE", borderRadius: 10, padding: "10px 12px", fontSize: 12, lineHeight: 1.5, color: "#3A3A37" }}>{privacy}</div>
          </div>
        </aside>
      </div>
    </Shell>
  );
}
