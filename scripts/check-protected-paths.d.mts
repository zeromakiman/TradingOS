// Types of check-protected-paths.mjs (repository tooling only).

export declare const BASELINE_REVISION: string;

/** Repository-relative globs: `**` is any number of segments, `*` anything within one segment. */
export declare const PROTECTED_PATTERNS: readonly string[];

export declare const REQUIRED_REGIONS: readonly string[];

export type ProtectedViolation =
  | { path: string; pattern: string }
  | { path: "vercel.json regions"; regions: unknown }
  | { path: "vercel.json functions regions"; function: string; regions: unknown }
  | { path: string; export: "preferredRegion" };

/** Whether a changed path is a source file under src/app, whose content the guard reads. */
export declare function isAppSource(file: string): boolean;

/** Whether module source text exports a route segment `preferredRegion`. */
export declare function exportsPreferredRegion(source: string): boolean;

export declare function protectedViolations(paths: readonly string[], vercelJson: unknown, sources?: Readonly<Record<string, string>>): ProtectedViolation[];

export declare function formatViolation(violation: ProtectedViolation): string;
