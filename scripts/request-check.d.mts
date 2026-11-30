// Types of request-check.mjs (repository tooling only).

export type RequestKind = "document" | "rsc";

export declare const KINDS: readonly RequestKind[];

/** A `tos-perf` log line (src/lib/perf.ts); only the fields the check reads are typed. */
export interface PerfLine {
  event: "tos-perf";
  route: string;
  kind: string;
  calls: number;
  proxyCalls?: number;
  [field: string]: unknown;
}

export declare function parsePerfLines(text: string): PerfLine[];

export interface RouteCounts {
  document?: number;
  rsc?: number;
}

/** docs/perf/request-baseline.json */
export interface RequestBaseline {
  revision?: string;
  routes: Record<string, RouteCounts>;
  [field: string]: unknown;
}

/** One count, or the repeat runs of one request. */
export type MeasuredCounts = Partial<Record<RequestKind, number | number[]>>;

/** An approved extra read (docs/perf/request-allowances.json). */
export interface RequestAllowance {
  id: string;
  route: string;
  kind: RequestKind;
  extra: number;
  reason: string;
  approved: string;
  approvedBy?: string;
}

export interface RequestAllowances {
  allowances: RequestAllowance[];
  [field: string]: unknown;
}

export interface CountFailure {
  route: string;
  kind: RequestKind;
  baseline: number | null;
  measured: number | number[] | null;
  reason: "increase" | "beyond allowance" | "missing" | "unstable" | "not in baseline" | "invalid";
  runs?: number[];
  allowance?: RequestAllowance;
}

export interface CountChange {
  route: string;
  kind: RequestKind;
  baseline: number;
  measured: number;
}

export interface RequestComparison {
  failures: CountFailure[];
  drops: CountChange[];
  allowed: (CountChange & { allowance: RequestAllowance })[];
}

export declare function compareRequestCounts(
  baseline: RequestBaseline,
  measured: Record<string, MeasuredCounts>,
  allowances?: RequestAllowances | RequestAllowance[] | null,
): RequestComparison;

export declare function formatComparison(comparison: RequestComparison): string[];

export interface StackProbe {
  stackSetUp: boolean;
  gatewayStatus: number;
  ownApp: boolean;
  appPortOpen?: boolean;
  appStatus?: number;
  gatewayUrl: string;
  appUrl: string;
  appPort: number;
}

/** Why the local stack cannot be measured (the CLI exits 2 with it), or null when it can. */
export declare function stackUnavailable(probe: StackProbe): string | null;
