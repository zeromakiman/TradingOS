"use client";

import Link from "next/link";
import { type ReactNode, useState } from "react";
import { HBarChart } from "@/components/charts/hbar-chart";
import { type DevicePreferences, persistDevicePreference } from "@/components/shell/device-preferences";
import { buttonClasses } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/choice";
import { cx } from "@/components/ui/cx";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/input";
import { DataTable, TableLink } from "@/components/ui/table";
import { BREAKDOWN_GROUPS, MEASURE_LABELS, MEASURES, type Measure } from "./measures";
import type { BreakdownSection, MeasuredBreakdown, MeasureRow } from "./model";
import { EDGE_PATH } from "./params";
import { PendingLink } from "./pending";

/**
 * Breakdown explorer (EXPERIENCE.md › Breakdown explorer, Measure selector E8): a grouped list in a fixed order beside
 * one breakdown, with the measure it is drawn in. Every section's data is already on the device, so choosing a
 * breakdown or a measure sends no request; both are remembered per device (cookies `tos_explorer`, `tos_measure`, read
 * on the server, so the first paint shows them). Desktop can show every breakdown as cards; phones pick one at a time.
 * The order of groups never changes with the measure: no sort, no highlight, no winner.
 */

type Selection = DevicePreferences["explorerSelection"];

const isEdgeHref = (href: string) => href === EDGE_PATH || href.startsWith(`${EDGE_PATH}?`);

/**
 * A group's sample line ("N = 26 · 2 without risk · Emerging tendency", "N = 19 · 2 without risk · +€876.81") may need
 * two lines in the label column: it wraps only after a "·", never inside a part, so "N = 26" stays whole and a
 * signed amount never loses its sign to the line above (a break is otherwise allowed between "+" and "€").
 */
export function keepPartsTogether(detail: string): string {
  return detail
    .split(" · ")
    .map(part => part.replace(/ /g, " ").replace(/^([+\-−])/, "$1⁠"))
    .join(" · ");
}

/** The breakdown shown first: the remembered one when this page offers it, else the first. */
export function initialBreakdown(sections: readonly Pick<BreakdownSection, "key">[], remembered: string | undefined): string {
  return sections.find(section => section.key === remembered)?.key ?? sections[0]?.key ?? "";
}

function MeasureTable({ caption, categoryLabel, measured }: { caption: string; categoryLabel: string; measured: MeasuredBreakdown }) {
  const rows = measured.total ? [...measured.rows, measured.total] : measured.rows;
  const ratio = (key: "expectancy" | "winRate" | "profitFactor") => (row: MeasureRow) =>
    row.early && row.key !== "all" ? (
      <span className="text-text-3">
        {row.values[key]} <span className="hbar-early">Early</span>
      </span>
    ) : (
      row.values[key]
    );
  return (
    <DataTable
      caption={`${caption} · every measure`}
      rows={rows}
      rowKey={row => row.key}
      columns={[
        { key: "category", header: categoryLabel, cell: row => (row.key === "all" ? <strong>{row.label}</strong> : row.href ? <TableLink href={row.href}>{row.label}</TableLink> : row.label) },
        { key: "closed", header: "Closed", align: "end", cell: row => row.closed },
        { key: "n", header: "N", align: "end", cell: row => row.n },
        { key: "netR", header: "Net R", align: "end", cell: row => row.values.netR },
        { key: "expectancy", header: "Expectancy", align: "end", cell: ratio("expectancy") },
        { key: "winRate", header: "Win rate", align: "end", cell: ratio("winRate") },
        { key: "profitFactor", header: "Profit factor", align: "end", cell: ratio("profitFactor") },
        { key: "evidence", header: "Evidence", cell: row => row.evidence ?? "—" },
      ]}
    />
  );
}

function emptyActions(section: BreakdownSection): ReactNode {
  if (!section.empty?.links.length) return undefined;
  return section.empty.links.map(link =>
    isEdgeHref(link.href) ? (
      // Another state of this page (the origin filter removed): the results dim until it arrives.
      <PendingLink key={link.href} href={link.href} prefetch={false} className={buttonClasses({ variant: "secondary", size: "sm" })}>
        {link.label}
      </PendingLink>
    ) : (
      <Link key={link.href} href={link.href} prefetch={false} className={buttonClasses({ variant: "secondary", size: "sm" })}>
        {link.label}
      </Link>
    ),
  );
}

/** One breakdown drawn in one measure; account contribution and an empty comparison stay as they are. */
export function BreakdownChart({ section, measure, actions }: { section: BreakdownSection; measure: Measure; actions?: ReactNode }) {
  const chart = section.measured?.charts[measure];
  const note = chart ? chart.note : measure !== "netR" && !section.empty ? `${section.title} is shown in Net R only.` : null;
  return (
    <div className="flex flex-col gap-2">
      <HBarChart
        title={chart?.title ?? section.title}
        question={chart?.question ?? section.question}
        sample={section.sample}
        data={section.empty ? [] : (chart?.data ?? section.data).map(datum => (datum.detail ? { ...datum, detail: keepPartsTogether(datum.detail) } : datum))}
        categoryLabel={section.categoryLabel}
        valueName={chart?.valueName ?? "Net R"}
        references={chart?.references}
        domainMax={chart?.domainMax}
        table={section.measured ? <MeasureTable caption={section.name} categoryLabel={section.categoryLabel} measured={section.measured} /> : undefined}
        actions={actions}
        empty={
          section.empty
            ? { title: section.empty.title, description: section.empty.description, actions: emptyActions(section) }
            : { title: "No closed trades to compare yet.", description: "Groups appear here once trades are closed." }
        }
      />
      {note && <p className="text-text-3 text-xs">{note}</p>}
    </div>
  );
}

function MeasureSelector({ measure, choose }: { measure: Measure; choose: (value: Measure) => void }) {
  const options = MEASURES.map(value => ({ value, label: MEASURE_LABELS[value] }));
  const pick = (value: string) => {
    const next = MEASURES.find(candidate => candidate === value);
    if (next) choose(next);
  };
  return (
    <>
      <SegmentedControl name="edge-measure" legend="Measure" size="sm" options={options} value={measure} onValueChange={pick} className="max-md:hidden" />
      <Field label="Measure" labelHidden className="md:hidden">
        <Select value={measure} onChange={event => pick(event.target.value)}>
          {options.map(option => (
            <option key={option.value} value={option.value}>
              Measure: {option.label}
            </option>
          ))}
        </Select>
      </Field>
    </>
  );
}

/** The grouped list (desktop and tablet): native radios, so the arrow keys move the choice. */
function BreakdownList({ sections, selected, choose }: { sections: BreakdownSection[]; selected: string; choose: (key: string) => void }) {
  const groups = BREAKDOWN_GROUPS.map(group => ({ group, sections: sections.filter(section => section.group === group) })).filter(entry => entry.sections.length > 0);
  return (
    <fieldset className="max-md:hidden md:grid md:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] md:gap-x-4 xl:block xl:border-border xl:border-r xl:py-2">
      <legend className="sr-only">Breakdown shown</legend>
      {groups.map(entry => (
        <div key={entry.group} className="py-1">
          <p aria-hidden="true" className="px-4 pt-1.5 pb-0.5 font-bold text-[0.6875rem] text-text-3 uppercase tracking-[0.04em]">
            {entry.group}
          </p>
          {entry.sections.map(section => (
            <label
              key={section.key}
              className="group flex cursor-pointer items-baseline justify-between gap-3 px-4 py-1.5 text-sm text-text-2 hover:bg-surface-sunken has-checked:bg-accent-soft has-checked:font-semibold has-checked:text-accent has-checked:shadow-[inset_3px_0_0_var(--color-accent)] has-focus-visible:outline-2 has-focus-visible:outline-accent has-focus-visible:-outline-offset-2"
            >
              <input type="radio" name="edge-breakdown" value={section.key} checked={selected === section.key} onChange={() => choose(section.key)} className="sr-only" />
              <span>
                <span className="sr-only">{entry.group}: </span>
                {section.name}
              </span>
              {/* On the selected row's accent-soft fill, text-3 measures 4.26:1 in dark: the count steps up to text-2 (G5). */}
              <small className="shrink-0 font-normal text-text-3 tabular-nums group-has-checked:text-text-2">N {section.n}</small>
            </label>
          ))}
        </div>
      ))}
    </fieldset>
  );
}

export function BreakdownExplorer({
  sections,
  initialSelection,
  initialMeasure,
  allowCards = false,
  footer,
}: {
  sections: BreakdownSection[];
  initialSelection?: string;
  initialMeasure: Measure;
  /** "Show all as cards" (EDGE, desktop). */
  allowCards?: boolean;
  /** Below the chart, for example the account dashboard's link to every breakdown in EDGE. */
  footer?: ReactNode;
}) {
  const [selected, setSelected] = useState(() => initialBreakdown(sections, initialSelection));
  const [measure, setMeasure] = useState(initialMeasure);
  const [cards, setCards] = useState(false);
  const chooseBreakdown = (key: string) => {
    setSelected(key);
    persistDevicePreference("explorerSelection", key as Selection);
  };
  const chooseMeasure = (value: Measure) => {
    setMeasure(value);
    persistDevicePreference("edgeMeasure", value);
  };
  const section = sections.find(candidate => candidate.key === selected) ?? sections[0];
  if (!section) return null;
  const many = sections.length > 1;

  return (
    <div className="card overflow-clip">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-border border-b px-4 py-3 md:px-5">
        <MeasureSelector measure={measure} choose={chooseMeasure} />
        {allowCards && many && (
          <SegmentedControl
            name="edge-breakdown-layout"
            legend="Breakdown layout"
            size="sm"
            className="max-md:hidden"
            options={[
              { value: "explorer", label: "Explorer" },
              { value: "cards", label: "Show all as cards" },
            ]}
            value={cards ? "cards" : "explorer"}
            onValueChange={value => setCards(value === "cards")}
          />
        )}
      </div>
      {many && (
        <div className="border-border border-b px-4 py-3 md:hidden">
          <Field label="Breakdown shown" labelHidden>
            <Select value={section.key} onChange={event => chooseBreakdown(event.target.value)}>
              {sections.map(option => (
                <option key={option.key} value={option.key}>
                  {option.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      )}
      {cards ? (
        // Every breakdown in the chosen measure (desktop): today's grid, one card each.
        <div className="grid gap-4 p-4 md:p-5 lg:grid-cols-2">
          {sections.map(entry => (
            <div key={entry.key} className={cx("rounded-lg border border-border p-4", entry.key !== section.key && "max-md:hidden")}>
              <BreakdownChart section={entry} measure={measure} />
            </div>
          ))}
        </div>
      ) : (
        <div className={cx(many && "xl:grid xl:grid-cols-[15.5rem_minmax(0,1fr)]")}>
          {many && <BreakdownList sections={sections} selected={section.key} choose={chooseBreakdown} />}
          <div className="min-w-0 p-4 md:p-5">
            <BreakdownChart section={section} measure={measure} />
          </div>
        </div>
      )}
      {footer && <div className="border-border border-t px-4 py-3 text-sm md:px-5">{footer}</div>}
    </div>
  );
}
