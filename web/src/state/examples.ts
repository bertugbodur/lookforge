import atelier from "../../../examples/atelier-kadran/brand.yaml?raw";
import dune from "../../../examples/dune-supply/brand.yaml?raw";
import maison from "../../../examples/maison-ornek/brand.yaml?raw";

/** The three fictional example brands that ship with lookforge. */
export interface Example {
  id: string;
  label: string;
  yaml: string;
}

export const EXAMPLES: Example[] = [
  { id: "dune-supply", label: "Dune Supply · streetwear", yaml: dune },
  { id: "maison-ornek", label: "Maison Örnek · luxury", yaml: maison },
  { id: "atelier-kadran", label: "Atelier Kadran · accessories", yaml: atelier },
];

/** A valid starting point for a brand written from scratch. */
export const BLANK_BRAND = {
  name: "New Brand",
  tagline: "TODO: one line that sums the brand up",
  segment: "TODO: for example luxury, premium, streetwear, accessories",
  palette: {
    colors: [
      { name: "Black", hex: "#111111", role: "primary", usage: 60 },
      { name: "Stone", hex: "#D9D4CB", role: "secondary", usage: 30 },
      { name: "Accent", hex: "#B5541C", role: "accent", usage: 10 },
    ],
    forbidden: [],
  },
  lighting: { direction: "front", hardness: "soft", temperatureK: 5200, goldenHourOnly: false },
  camera: { focalLengthMm: 50, aperture: 2.8, angle: "eye-level", look: "digital" },
  composition: { rules: [] },
  materials: [],
  backgrounds: ["TODO: where the shots happen"],
  mood: ["TODO", "TODO", "TODO"],
  do: [],
  dont: [],
};
