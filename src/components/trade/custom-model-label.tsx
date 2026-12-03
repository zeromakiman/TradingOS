import { Badge } from "@/components/ui/badge";
import { cx } from "@/components/ui/cx";
import { CUSTOM_MODEL_BADGE } from "./copy";

/**
 * A trade's model in a list (0020): the model's name, and for a custom model a visible "Custom" badge whose accessible
 * text (and tooltip) is "Custom model · not validated by the Risk Engine". The same on every list screen; the trade
 * page spells the full label out.
 */
export function CustomModelBadge({ className }: { className?: string }) {
  return (
    <Badge className={cx("ml-1 flex-none align-middle", className)} title={CUSTOM_MODEL_BADGE}>
      <span aria-hidden="true">Custom</span>
      <span className="sr-only">{CUSTOM_MODEL_BADGE}</span>
    </Badge>
  );
}

export function ModelName({ name, custom }: { name: string; custom: boolean }) {
  return (
    <>
      {name}
      {custom && (
        <>
          {" "}
          <CustomModelBadge />
        </>
      )}
    </>
  );
}

/**
 * The Journal table's Model column (P6): a small "c" mark instead of the badge, so a custom name fits in full; the
 * tooltip and the accessible text are the badge's ("Custom model · not validated by the Risk Engine").
 */
export function CustomModelMark() {
  return (
    <span className="ml-1 inline-grid size-3.5 flex-none place-items-center rounded-sm border border-border-strong text-[0.5625rem] leading-none font-semibold text-3" title={CUSTOM_MODEL_BADGE}>
      <span aria-hidden="true">c</span>
      <span className="sr-only">{CUSTOM_MODEL_BADGE}</span>
    </span>
  );
}
