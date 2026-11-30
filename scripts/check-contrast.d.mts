// Types of check-contrast.mjs (repository tooling only).

export type ContrastPair = readonly [fg: string, bg: string, min: number, what: string];

export declare const CONTRAST_PAIRS: readonly ContrastPair[];

export interface Themes {
  light: Record<string, string>;
  dark: Record<string, string>;
  systemDark: Record<string, string>;
}

export declare function parseThemes(css: string): Themes;

export declare function contrastRatio(a: string, b: string): number;

export interface ContrastRow {
  theme: "light" | "dark";
  fg: string;
  bg: string;
  ratio: number;
  min: number;
  what: string;
  pass: boolean;
}

export declare function contrastReport(themes: Partial<Themes>, pairs?: readonly ContrastPair[]): { rows: ContrastRow[]; problems: string[] };
