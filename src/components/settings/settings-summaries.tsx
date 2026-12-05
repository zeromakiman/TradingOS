import type { SettingsPageData } from "./settings-data";
import type { SettingsSectionId } from "./settings-model";

/**
 * The phone Settings rows' one-line summaries (S1) and the "Saved in this browser" marker (S7), from the data the
 * page already has.
 */

const THEME_SUMMARY = { light: "Light theme", dark: "Dark theme", system: "System theme" } as const;
const TIME_SUMMARY = { strategy: "strategy time", local: "local time", utc: "UTC" } as const;

function accounts(count: number): string {
  return `${count} ${count === 1 ? "account" : "accounts"}`;
}

export function settingsSummaries(data: SettingsPageData): Record<SettingsSectionId, string> {
  const { theme, timeDisplay, developerMode } = data.preferences;
  const activeIds = new Set(data.active.map(account => account.id));
  const active = data.ai.accounts.filter(entry => activeIds.has(entry.account.id));
  const on = active.filter(entry => entry.budget.snapshot?.enabled).length;
  let ai: string;
  if (data.active.length === 0) ai = "No trading accounts yet";
  else if (data.ai.unavailableReason) ai = `Off for this deployment · ${accounts(data.active.length)}`;
  else ai = `On for ${on} of ${accounts(data.active.length)}`;
  return {
    general: `${THEME_SUMMARY[theme]} · ${TIME_SUMMARY[timeDisplay.mode]} · in this browser`,
    ai,
    connections: "Manual · cTrader and MT5 planned",
    data: "Download everything as one ZIP",
    security: data.user.email ? `Signed in as ${data.user.email}` : "Change password",
    developer: `Technical details ${developerMode ? "expanded" : "collapsed"} · in this browser`,
    danger: "Delete Trading OS account",
  };
}

/** Beside Theme, Time display and Developer (S7). */
export function SavedInBrowser() {
  return <span className="t-caption whitespace-nowrap font-normal">Saved in this browser</span>;
}
