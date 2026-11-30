import { persistPreferenceCookie } from "./preferences";

/**
 * Per-device view preferences (EXPERIENCE.md → Interaction Primitives): one cookie each, read on the server so the
 * first paint already shows the remembered choice (no flash), never stored in the database. Like `tos_sidebar`, a
 * value that is missing or not one of the allowed values falls back to the initial one.
 */
export const DEVICE_PREFERENCES = {
  /** Journal phone row density. */
  journalDensity: { cookie: "tos_density", values: ["compact", "detailed"], initial: "compact" },
  /** The breakdown the EDGE explorer (and the phone breakdown switch) shows. */
  explorerSelection: {
    cookie: "tos_explorer",
    values: ["model", "customModel", "session", "weekday", "origin", "account", "riskPercent", "strategyVersion", "riskPlanVersion"],
    initial: "model",
  },
  /** The E8 measure of the breakdown explorer and cards. */
  edgeMeasure: { cookie: "tos_measure", values: ["netR", "expectancy", "winRate", "profitFactor", "trades"], initial: "netR" },
} as const;

export type DevicePreferenceName = keyof typeof DEVICE_PREFERENCES;
export type DevicePreferences = { [Name in DevicePreferenceName]: (typeof DEVICE_PREFERENCES)[Name]["values"][number] };

function allowed<Name extends DevicePreferenceName>(name: Name, value: string | null | undefined): value is DevicePreferences[Name] {
  return (DEVICE_PREFERENCES[name].values as readonly string[]).includes(value ?? "");
}

/** Every device preference from a cookie reader (the request's cookies on the server). */
export function resolveDevicePreferences(read: (cookie: string) => string | undefined): DevicePreferences {
  const value = <Name extends DevicePreferenceName>(name: Name): DevicePreferences[Name] => {
    const stored = read(DEVICE_PREFERENCES[name].cookie);
    return allowed(name, stored) ? stored : (DEVICE_PREFERENCES[name].initial as DevicePreferences[Name]);
  };
  return { journalDensity: value("journalDensity"), explorerSelection: value("explorerSelection"), edgeMeasure: value("edgeMeasure") };
}

/** Remembers a device preference for the next request (client only); a value that is not allowed is ignored. */
export function persistDevicePreference<Name extends DevicePreferenceName>(name: Name, value: string) {
  if (allowed(name, value)) persistPreferenceCookie(DEVICE_PREFERENCES[name].cookie, value);
}
