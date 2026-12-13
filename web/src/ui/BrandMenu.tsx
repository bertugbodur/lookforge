import type { CSSProperties } from "react";
import { EXAMPLES } from "../state/examples.js";
import { importYaml, loadExample, newBlankBrand } from "../state/store.js";
import { Icon, MenuItem, Popover, toast, usePopover } from "./kit.js";

/** The brand button in the header: switch to an example, start a new brand, or load a brand.yaml file. */
export function BrandMenu({ name, segment, style }: { name: string; segment?: string; style?: CSSProperties }) {
  const { open, setOpen, ref } = usePopover();
  const pick = (action: () => void) => () => {
    action();
    setOpen(false);
  };
  const importFile = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".yaml,.yml,text/yaml,text/plain";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const problem = importYaml(await file.text());
      toast(problem ?? `Loaded ${file.name}.`);
    };
    input.click();
  };
  return (
    <div ref={ref} style={{ position: "relative", ...style }}>
      <button
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid #0B0B0B", background: "transparent", borderRadius: 999, padding: "9px 16px", fontSize: 14, cursor: "pointer" }}
      >
        {name || "Unnamed brand"}
        {segment ? ` · ${segment}` : ""}
        <Icon name="chevron" size={14} width={2} />
      </button>
      {open ? (
        <Popover>
          {EXAMPLES.map((e) => (
            <MenuItem key={e.id} onClick={pick(() => loadExample(e.id))}>
              {e.label}
            </MenuItem>
          ))}
          <MenuItem onClick={pick(newBlankBrand)}>New brand from scratch</MenuItem>
          <MenuItem onClick={pick(importFile)}>Import brand.yaml…</MenuItem>
        </Popover>
      ) : null}
    </div>
  );
}
