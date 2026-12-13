import { useSyncExternalStore } from "react";

/** A tiny hash router: #/brand, #/generate, #/check, #/models. A second part scrolls to a section. */

export const ROUTES = ["brand", "generate", "check", "models"] as const;
export type Route = (typeof ROUTES)[number];

export interface Location {
  route: Route;
  /** For example "shotlist" in #/generate/shotlist. */
  anchor?: string;
}

export function parseHash(hash: string): Location {
  const [first, second] = hash.replace(/^#\/?/, "").split("/");
  const route = (ROUTES as readonly string[]).includes(first ?? "") ? (first as Route) : "brand";
  return { route, ...(second ? { anchor: second } : {}) };
}

function snapshot(): string {
  return window.location.hash;
}

function subscribe(callback: () => void): () => void {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

export function useLocation(): Location {
  return parseHash(useSyncExternalStore(subscribe, snapshot, () => ""));
}

export function href(route: Route, anchor?: string): string {
  return `#/${route}${anchor ? `/${anchor}` : ""}`;
}

export function navigate(route: Route, anchor?: string): void {
  window.location.hash = href(route, anchor);
}
