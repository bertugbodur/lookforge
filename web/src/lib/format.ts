/** Small text helpers. Pure. */

export const pad2 = (n: number): string => String(n).padStart(2, "0");

/** File name without folders or extension. */
export function stem(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

export const slugify = (text: string): string =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** 13.12.2026 */
export function dateDots(date: Date): string {
  return `${pad2(date.getDate())}.${pad2(date.getMonth() + 1)}.${date.getFullYear()}`;
}

export const initials = (name: string): string => {
  const words = name.split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words.slice(0, 2).map((w) => w[0] ?? "") : [...(words[0] ?? "")].slice(0, 2);
  return letters.join("").toUpperCase();
};

/** "ecom/on-model-half" -> "On model half" */
export function titleCase(id: string): string {
  const t = id.replace(/[/-]+/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}
