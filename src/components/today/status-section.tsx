import { ArrowRight, OctagonX, TriangleAlert } from "lucide-react";
import { Fragment } from "react";
import Link from "@/components/ui/app-link";
import { StatusPill } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { accountRowHeadingId, STATUS_HEADING_ID } from "./dom-ids";
import { Value } from "./section";
import { AccountRowMenu, AccountStatusDialogs, ConfirmValuesButton, RefreshButton, type StatusAccount, StatusDialogButton } from "./status-actions";
import type { AccountStatusView, ReasonView } from "./types";

/**
 * Trading permissions of Today (Option D, EXPERIENCE.md → Account permission row; docs/V2_ARCHITECTURE.md §6.2, §8.4,
 * §9.3). Each row leads with what is left today: trades left (with pips, red at 0) and risk left at the figure size;
 * realized losses (including external ones) are small. The reason a row is blocked is stated once, in the verdict bar;
 * the row names the state in a pill and keeps the action that resolves it. On W, M, Y and All each row adds today's
 * result, labelled Today (on D the period figures already hold it). Every reason comes from `dailyStatusV2`.
 */

/** What the account's dialogs and Confirm unchanged need (ids stay handles; nothing here is printed raw). */
export function statusAccount(status: AccountStatusView): StatusAccount {
  const values = status.values;
  return {
    accountId: status.accountId,
    name: status.name,
    currency: status.currency,
    canAddExternalLoss: status.canAddExternalLoss,
    external: status.externalAmount,
    externalSummary: status.externalSummary,
    values: { balance: values.balance, equity: values.equity, valuesText: values.values, recorded: values.recorded, observationId: values.observationId },
  };
}

function ConfirmButton({ status, focusAfterId }: { status: AccountStatusView; focusAfterId: string }) {
  const values = status.values;
  if (!values.observationId) return null;
  return (
    <ConfirmValuesButton
      accountId={status.accountId}
      accountName={status.name}
      observationId={values.observationId}
      valuesText={values.values}
      recorded={values.recorded}
      focusAfterId={focusAfterId}
    />
  );
}

/** The action that resolves one reason, in place. */
function ReasonActionView({ reason, status, focusAfterId }: { reason: ReasonView; status: AccountStatusView; focusAfterId: string }) {
  const action = reason.action;
  if (!action) return null;
  switch (action.kind) {
    case "confirm-values":
      // The values one click records stay in view beside it: they size every position (never confirmed unseen).
      return (
        <span className="flex flex-col items-start gap-1.5 sm:items-end">
          {status.values.values && (
            <span className="t-caption">
              <span className="font-medium text-1 num">{status.values.values}</span>
              {status.values.recorded && <> · {status.values.recorded}</>}
            </span>
          )}
          <span className="flex flex-wrap items-start gap-2">
            <ConfirmButton status={status} focusAfterId={focusAfterId} />
            <StatusDialogButton kind="values" variant="secondary" />
          </span>
        </span>
      );
    case "record-values":
      return <StatusDialogButton kind="values" variant="primary" />;
    case "refresh":
      return <RefreshButton label={action.label} />;
    case "link":
      return (
        <Link href={action.href} prefetch={action.prefetch} className={buttonClasses({ variant: "secondary", size: "sm" })}>
          {action.label}
          <ArrowRight aria-hidden="true" />
        </Link>
      );
  }
}

const SEVERITY = {
  BLOCK: { label: "Blocking", icon: <OctagonX aria-hidden="true" />, className: "text-neg" },
  WARN: { label: "Warning", icon: <TriangleAlert aria-hidden="true" />, className: "text-warn" },
} as const;

/** One account's reasons, each with the action that resolves it (the verdict bar of one account's Today). */
export function ReasonList({ status, focusAfterId = STATUS_HEADING_ID }: { status: AccountStatusView; focusAfterId?: string }) {
  if (!status.reasons.length) return null;
  return (
    <ul className="flex flex-col divide-y divide-border rounded-control border border-border" aria-label={`Reasons for ${status.name}`}>
      {status.reasons.map(reason => {
        const severity = SEVERITY[reason.severity];
        return (
          <li key={reason.message} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <p className="flex min-w-0 items-start gap-2 text-sm text-1">
              <span className={cx("mt-0.5 flex flex-none items-center gap-1 text-xs font-semibold [&_svg]:size-3.5", severity.className)}>
                {severity.icon}
                {severity.label}
              </span>{" "}
              <span className="min-w-0">{reason.message}</span>
            </p>
            <span className="flex flex-none flex-wrap items-center gap-2 sm:justify-end">
              <ReasonActionView reason={reason} status={status} focusAfterId={focusAfterId} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Confirm unchanged with the values it records beside it: a balance and equity size every position, so they are never
 * confirmed unseen.
 */
function ConfirmWithValues({ status, focusAfterId }: { status: AccountStatusView; focusAfterId: string }) {
  const values = status.values;
  return (
    <div className="flex flex-col items-start gap-1.5">
      <p className="t-caption">
        <span className="font-medium text-1 num">{values.values}</span>
        {values.recorded && <> · {values.recorded}</>}
      </p>
      <ConfirmButton status={status} focusAfterId={focusAfterId} />
    </div>
  );
}

/** The row's one action: the first reason's own action (the menu holds account values, external losses and the rest). */
function PrimaryRowAction({ status, focusAfterId }: { status: AccountStatusView; focusAfterId: string }) {
  const reason = status.reasons.find(item => item.action !== null);
  const action = reason?.action;
  if (!reason || !action) return null;
  if (action.kind === "confirm-values" && status.values.observationId) return <ConfirmWithValues status={status} focusAfterId={focusAfterId} />;
  return <ReasonActionView reason={reason} status={status} focusAfterId={focusAfterId} />;
}

/** Trades left as pips, filled = remaining; every pip turns red at 0. Read as "1 of 3 trades left" (the figure). */
function Pips({ left, max }: { left: number; max: number }) {
  if (max <= 0 || max > 10) return null;
  return (
    <span aria-hidden="true" className="today-pips" data-exhausted={left === 0 ? "true" : undefined}>
      {Array.from({ length: max }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: identical pips of one count.
        <span key={index} data-filled={index < left ? "true" : undefined} />
      ))}
    </span>
  );
}

/**
 * One account's Today: the details its permission card keeps under the figures (the loss limit and what counts toward
 * it, and whether today's account values are confirmed). The balance itself is in the caveat line; Update values and
 * Add external loss are in the row's menu.
 */
function AccountDetails({ status }: { status: AccountStatusView }) {
  const stats = status.stats;
  if (!stats) return null;
  const { losses, values } = stats;
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-border pt-2 text-sm">
      <div className="min-w-0">
        <dt className="t-caption">Realized losses today</dt>
        <dd className="font-medium text-1 num">
          {losses.realized}
          {losses.external && <span className="ml-1 text-xs font-normal text-2"> {losses.external}</span>}
        </dd>
        <dd className="t-caption">{losses.limit}</dd>
        {losses.counted && <dd className="t-caption text-warn">{losses.counted}</dd>}
        {status.canAddExternalLoss && (
          <dd className="-ml-2">
            <StatusDialogButton kind="loss" />
          </dd>
        )}
      </div>
      <div className="min-w-0">
        <dt className="t-caption">Account values</dt>
        <dd className={cx("font-medium", values.confirmedToday ? "text-pos" : "text-warn")}>{values.label}</dd>
        {values.recorded && <dd className="t-caption">{values.recorded}</dd>}
        {/* Before today's confirmation the verdict bar's reason carries these actions. */}
        {values.observationId && values.confirmedToday && (
          <dd className="-ml-2">
            <StatusDialogButton kind="values" />
          </dd>
        )}
      </div>
    </dl>
  );
}

/** One account's permission row: name and state, trades left and risk left, losses, today's result on W/M/Y/All. */
function PermissionRow({ status, showToday, size, withAction }: { status: AccountStatusView; showToday: boolean; size: "md" | "lg"; withAction: boolean }) {
  const stats = status.stats;
  const headingId = accountRowHeadingId(status.accountId);
  const figure = size === "lg" ? "text-2xl leading-8" : "text-xl leading-6";
  const noCap = stats?.risk.values[0]?.tone === "muted";
  return (
    <li className="today-permission flex min-w-0 flex-col gap-1 px-4 py-1.5">
      <AccountStatusDialogs account={statusAccount(status)} focusFallbackId={headingId}>
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="min-w-0 text-sm leading-6 font-semibold text-1">
              {/* The negative margin keeps the row's rhythm while the padding gives the link a 40px hit area. */}
              <Link id={headingId} href={status.focusHref} prefetch={false} className={cx("-my-2 block py-2 hover:underline", size === "lg" ? "break-words" : "truncate")} title={`Show only ${status.name}`}>
                {status.name}
              </Link>
            </h3>
            <StatusPill tone={status.pill.tone}>{status.pill.label}</StatusPill>
          </div>
          <div className="-my-1.5 flex-none">
            <AccountRowMenu focusHref={status.focusHref} manageHref={status.manageHref} />
          </div>
        </div>
        {stats && (
          // Trades left and risk left are the figures, each read before its words ("0 of 2 trades left"); realized
          // losses (incl. external) sit small at the row's end.
          // One account's card states its losses in the details below, so it shows two even columns instead.
          <div className={cx("grid gap-x-4", size === "lg" ? "grid-cols-2 items-start" : "grid-cols-[auto_minmax(0,1fr)_auto] items-end")}>
            <p className="flex min-w-0 flex-col">
              <span className={cx("flex items-center gap-2 font-bold whitespace-nowrap", figure)}>
                <Value value={stats.trades.values[0]} />
                <Pips left={stats.trades.left} max={stats.trades.max} />
              </span>{" "}
              <span className="t-caption">trades left</span>
              {size === "lg" && stats.trades.hint && <span className="t-caption"> {stats.trades.hint}</span>}
            </p>
            <p className="flex min-w-0 flex-col">
              <span className={noCap ? "text-base leading-6 font-medium whitespace-nowrap" : cx("font-bold whitespace-nowrap", figure)}>
                <Value value={stats.risk.values[0]} />
              </span>{" "}
              <span className="t-caption">risk left</span>
              {size === "lg" && stats.risk.hint && <span className="t-caption"> {stats.risk.hint}</span>}
            </p>
            {size !== "lg" && (
              <p className="flex flex-col items-end">
                <span className="text-sm leading-5 font-medium text-2 num">{stats.losses.combined}</span>{" "}
                <span className="t-caption">
                  losses
                  {stats.losses.external && (
                    <>
                      <span aria-hidden="true">*</span>
                      <span className="sr-only"> including external losses</span>
                    </>
                  )}
                </span>
              </p>
            )}
          </div>
        )}
        {stats && size === "lg" && <AccountDetails status={status} />}
        {/* An earlier manual loss total that counts toward the limit is said in every row that has one. */}
        {stats?.losses.counted && size !== "lg" && <p className="t-caption text-warn">{stats.losses.counted}</p>}
        {showToday && stats && (
          <p className="t-meta">
            <span className="font-medium text-1">Today</span>{" "}
            {stats.result.values.map((value, index) => (
              <Fragment key={value.text}>
                {index > 0 && " · "}
                <Value value={value} />
              </Fragment>
            ))}
          </p>
        )}
        {withAction && <PrimaryRowAction status={status} focusAfterId={headingId} />}
      </AccountStatusDialogs>
    </li>
  );
}

/**
 * The permissions card: the rail of the desktop workstation, a swipeable strip on phones. In one account's Today it holds
 * that account's row with larger figures; its reasons and their actions are in the verdict bar, so the row has none.
 */
export function AccountPermissions({ statuses, mode, showToday }: { statuses: AccountStatusView[]; mode: "all" | "account"; showToday: boolean }) {
  const external = statuses.some(status => status.stats?.losses.external);
  const others = statuses.slice(1).map(status => status.name);
  return (
    <section aria-labelledby="today-permissions-title" className="card today-permissions min-w-0 overflow-hidden">
      {/* Phones show the strip without this line (its heading stays for screen readers). */}
      <div className="flex items-baseline justify-between gap-3 border-b border-border px-4 py-1.5 max-md:sr-only">
        <h2 id="today-permissions-title" className="text-sm font-semibold text-1">
          {mode === "all" ? "Account permissions · today" : "Account permission · today"}
        </h2>
        {external && <p className="t-caption">* incl. external losses</p>}
      </div>
      <ul className="today-permission-list" aria-label="Trading accounts">
        {statuses.map(status => (
          <PermissionRow key={status.accountId} status={status} showToday={showToday} size={mode === "account" ? "lg" : "md"} withAction={mode === "all"} />
        ))}
      </ul>
      {others.length > 0 && (
        <p className="t-caption border-t border-border px-4 py-1 md:hidden">
          Swipe for {others.join(", ")} · {statuses.length} accounts
        </p>
      )}
    </section>
  );
}
