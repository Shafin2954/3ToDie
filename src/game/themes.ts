/**
 * Board colour themes. Each was checked against the four army colours so every army
 * stays clearly visible (lowest piece-to-square CIEDE2000 difference noted), and the
 * themes were chosen to be distinct from one another. Coordinate label colours meet
 * 3:1 contrast on their squares.
 */
export interface BoardTheme {
  id: string;
  name: string;
  light: string;
  dark: string;
  coordOnLight: string;
  coordOnDark: string;
}

export const BOARD_THEMES: readonly BoardTheme[] = [
  { id: "sage", name: "Sage", light: "#a3bb9d", dark: "#688262", coordOnLight: "#4d6647", coordOnDark: "#d1e0cd" }, // weakest ΔE 20.2
  { id: "olive", name: "Olive", light: "#93987c", dark: "#626749", coordOnLight: "#464b2e", coordOnDark: "#bdc0af" }, // 15.9
  { id: "stone", name: "Stone", light: "#b3a99a", dark: "#7e7462", coordOnLight: "#605746", coordOnDark: "#d6d0c7" }, // 13.8
  { id: "charcoal", name: "Charcoal", light: "#70726e", dark: "#4d504b", coordOnLight: "#23291f", coordOnDark: "#bcbfb8" }, // 13.6
  { id: "sky", name: "Sky", light: "#dde8f6", dark: "#b4c1cf", coordOnLight: "#768595", coordOnDark: "#596877" }, // 13.3
];

export const DEFAULT_THEME = "sage";

export const themeById = (id: string | undefined): BoardTheme =>
  BOARD_THEMES.find((t) => t.id === id) ?? BOARD_THEMES[0];
