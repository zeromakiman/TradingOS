/**
 * The breakdown explorer's fixed lists (EXPERIENCE.md › Breakdown explorer, Measure selector E8), apart from the view
 * model so the client explorer can use them without the server modules model.ts reads.
 */

/** The measures a breakdown can show. Only the view mapping changes; `RMetrics` stays the single source. */
export const MEASURES = ["netR", "expectancy", "winRate", "profitFactor", "trades"] as const;
export type Measure = (typeof MEASURES)[number];
export const MEASURE_LABELS: Record<Measure, string> = { netR: "Net R", expectancy: "Expectancy", winRate: "Win rate", profitFactor: "Profit factor", trades: "Trades" };

/** The measures the table lists as values (Trades is its Closed and N columns). */
export const RATIO_MEASURES = ["netR", "expectancy", "winRate", "profitFactor"] as const satisfies readonly Measure[];

/** The explorer's groups, in this fixed order. */
export const BREAKDOWN_GROUPS = ["Setup", "Timing", "Risk", "Process", "Accounts"] as const;
export type BreakdownGroupName = (typeof BREAKDOWN_GROUPS)[number];
