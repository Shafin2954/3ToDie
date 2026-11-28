/**
 * Colour themes: each is a complete set — board squares plus the four army colours.
 * Every set was measured (CIEDE2000): the two closest armies differ by ≥26, every army
 * stays clearly visible on both square colours (≥19.7), and the sets are distinct from
 * one another. Accents are readable on the dark UI (≥3:1), army names used as text meet
 * 4.5:1, text on accents meets 4.5:1, and coordinate labels meet 3:1 on their squares.
 */
import { type PlayerMeta, registerDefaultLabels } from "./players";

export interface Theme {
  id: string;
  name: string;
  light: string;
  dark: string;
  coordOnLight: string;
  coordOnDark: string;
  /** Armies in seat order (seat 0 moves first). */
  players: readonly PlayerMeta[];
}

export const THEMES: readonly Theme[] = [
  {
    id: "rgby",
    name: "RGBY",
    light: "#e9e7e9",
    dark: "#c2bfc2",
    coordOnLight: "#868186",
    coordOnDark: "#6b666b",
    players: [
      { key: "p0", label: "Red", piece: "#e53935", color: "#d85b51", text: "#16171c", textColor: "#d85b51", dark: false },
      { key: "p1", label: "Blue", piece: "#1e6fe0", color: "#4181e1", text: "#16171c", textColor: "#4181e1", dark: false },
      { key: "p2", label: "Yellow", piece: "#f5c400", color: "#f5c400", text: "#16171c", textColor: "#f5c400", dark: false },
      { key: "p3", label: "Green", piece: "#2e9e47", color: "#2e9e47", text: "#16171c", textColor: "#2e9e47", dark: false },
    ],
  },
  {
    id: "classic",
    name: "Classic",
    light: "#a3bb9d",
    dark: "#688262",
    coordOnLight: "#4d6647",
    coordOnDark: "#d1e0cd",
    players: [
      { key: "p0", label: "White", piece: "#f7f1e5", color: "#f1efe9", text: "#16171c", textColor: "#f1efe9", dark: false },
      { key: "p1", label: "Gold", piece: "#90702a", color: "#ceac68", text: "#16171c", textColor: "#ceac68", dark: false },
      { key: "p2", label: "Black", piece: "#1f2027", color: "#5e646b", text: "#f1efe9", textColor: "#949aa3", dark: true },
      { key: "p3", label: "Gray", piece: "#8d9399", color: "#999fa6", text: "#16171c", textColor: "#999fa6", dark: false },
    ],
  },
  {
    id: "vintage",
    name: "Vintage",
    light: "#dde8f6",
    dark: "#b4c1cf",
    coordOnLight: "#798390",
    coordOnDark: "#5d6975",
    players: [
      { key: "p0", label: "Brick", piece: "#a7605c", color: "#de948f", text: "#16171c", textColor: "#de948f", dark: false },
      { key: "p1", label: "Gold", piece: "#dbb675", color: "#dbb675", text: "#16171c", textColor: "#dbb675", dark: false },
      { key: "p2", label: "Jade", piece: "#448d69", color: "#76bd97", text: "#16171c", textColor: "#76bd97", dark: false },
      { key: "p3", label: "Denim", piece: "#3e6e9f", color: "#7fafe2", text: "#16171c", textColor: "#7fafe2", dark: false },
    ],
  },
  {
    id: "jewel",
    name: "Jewel",
    light: "#ebe6e4",
    dark: "#c4bebc",
    coordOnLight: "#8e7f79",
    coordOnDark: "#72645f",
    players: [
      { key: "p0", label: "Amber", piece: "#935927", color: "#d69d71", text: "#16171c", textColor: "#d69d71", dark: false },
      { key: "p1", label: "Moss", piece: "#518750", color: "#88ba86", text: "#16171c", textColor: "#88ba86", dark: false },
      { key: "p2", label: "Sapphire", piece: "#207da2", color: "#6bb6d9", text: "#16171c", textColor: "#6bb6d9", dark: false },
      { key: "p3", label: "Amethyst", piece: "#925e92", color: "#c997c9", text: "#16171c", textColor: "#c997c9", dark: false },
    ],
  },
  {
    id: "pastel",
    name: "Pastel",
    light: "#70726e",
    dark: "#4d504b",
    coordOnLight: "#23281e",
    coordOnDark: "#99a094",
    players: [
      { key: "p0", label: "Peach", piece: "#f2c39c", color: "#f2c39c", text: "#16171c", textColor: "#f2c39c", dark: false },
      { key: "p1", label: "Mint", piece: "#acdcb4", color: "#acdcb4", text: "#16171c", textColor: "#acdcb4", dark: false },
      { key: "p2", label: "Sky", piece: "#a0d5fa", color: "#a0d5fa", text: "#16171c", textColor: "#a0d5fa", dark: false },
      { key: "p3", label: "Lilac", piece: "#e8bde8", color: "#e8bde8", text: "#16171c", textColor: "#e8bde8", dark: false },
    ],
  },
  {
    id: "terracotta",
    name: "Terracotta",
    light: "#93987c",
    dark: "#626749",
    coordOnLight: "#464a31",
    coordOnDark: "#b9bf9e",
    players: [
      { key: "p0", label: "Bone", piece: "#f9f1e3", color: "#f9f1e3", text: "#16171c", textColor: "#f9f1e3", dark: false },
      { key: "p1", label: "Terracotta", piece: "#b06751", color: "#dd9782", text: "#16171c", textColor: "#dd9782", dark: false },
      { key: "p2", label: "Ink", piece: "#1f2027", color: "#a9aab3", text: "#16171c", textColor: "#a9aab3", dark: true },
      { key: "p3", label: "Teal", piece: "#1a8b97", color: "#5ebbc7", text: "#16171c", textColor: "#5ebbc7", dark: false },
    ],
  },
  {
    id: "rose",
    name: "Rose & Sage",
    light: "#8a95a0",
    dark: "#65727e",
    coordOnLight: "#3e4751",
    coordOnDark: "#c0cedc",
    players: [
      { key: "p0", label: "Bone", piece: "#f4efe2", color: "#f4efe2", text: "#16171c", textColor: "#f4efe2", dark: false },
      { key: "p1", label: "Rose", piece: "#b36c7c", color: "#dc93a2", text: "#16171c", textColor: "#dc93a2", dark: false },
      { key: "p2", label: "Ink", piece: "#1b2129", color: "#a4acb6", text: "#16171c", textColor: "#a4acb6", dark: true },
      { key: "p3", label: "Sage", piece: "#508148", color: "#8bb984", text: "#16171c", textColor: "#8bb984", dark: false },
    ],
  },
  {
    id: "dusk",
    name: "Dusk",
    light: "#b3c7ae",
    dark: "#748a6f",
    coordOnLight: "#5c6e58",
    coordOnDark: "#d7f0d2",
    players: [
      { key: "p0", label: "Sky", piece: "#a8c5e6", color: "#a8c5e6", text: "#16171c", textColor: "#a8c5e6", dark: false },
      { key: "p1", label: "Wheat", piece: "#b49c68", color: "#b49c68", text: "#16171c", textColor: "#b49c68", dark: false },
      { key: "p2", label: "Umber", piece: "#5c3b22", color: "#c9a286", text: "#16171c", textColor: "#c9a286", dark: true },
      { key: "p3", label: "Navy", piece: "#344f7c", color: "#8dacdf", text: "#16171c", textColor: "#8dacdf", dark: true },
    ],
  },
];

for (const t of THEMES) registerDefaultLabels(t.players.map((p) => p.label));

export const DEFAULT_THEME = "rgby";

export const themeById = (id: string | undefined): Theme =>
  THEMES.find((t) => t.id === id) ?? THEMES.find((t) => t.id === DEFAULT_THEME)!;
