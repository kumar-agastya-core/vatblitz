import { Badge } from "@/components/ui/badge";
import { useT } from "@/lib/i18n/use-translation";
import { cn } from "@/lib/utils";

type BadgeProps = { value: string | null | undefined; className?: string };

function ColoredBadge({
  label,
  tone,
  className,
}: {
  label: string;
  tone: "green" | "amber" | "red" | "blue" | "gray";
  className?: string | undefined;
}) {
  const tones: Record<string, string> = {
    green:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300",
    amber:
      "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300",
    red: "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300",
    blue: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-300",
    gray: "border-border bg-muted text-muted-foreground",
  };
  return (
    <Badge variant="outline" className={cn("font-medium", tones[tone], className)}>
      {label}
    </Badge>
  );
}

export function ClientStatusBadge({ value, className }: BadgeProps) {
  const { t } = useT();
  const tone = value === "active" ? "green" : value === "paused" ? "amber" : "blue";
  return (
    <ColoredBadge
      label={value ? t(`constants.clientStatus.${value}`) : "–"}
      tone={tone}
      className={className}
    />
  );
}

export function RunStatusBadge({ value, className }: BadgeProps) {
  const { t } = useT();
  const tone =
    value === "completed"
      ? "green"
      : value === "completed_with_errors"
        ? "amber"
        : value === "failed"
          ? "red"
          : "blue";
  return (
    <ColoredBadge
      label={value ? t(`constants.runStatus.${value}`) : "–"}
      tone={tone}
      className={className}
    />
  );
}

export function OutcomeBadge({ value, className }: BadgeProps) {
  const { t } = useT();
  const tone =
    value === "booked"
      ? "green"
      : value === "skipped_pending_contact" || value === "contact_checked"
        ? "amber"
        : "red";
  return (
    <ColoredBadge
      label={value ? t(`constants.outcome.${value}`) : "–"}
      tone={tone}
      className={className}
    />
  );
}

export function VerifyStatusBadge({ value, className }: BadgeProps) {
  const { t } = useT();
  const tone = value === "ok" ? "green" : value === "failed" ? "red" : "gray";
  return (
    <ColoredBadge
      label={value ? t(`constants.verifyStatus.${value}`) : "–"}
      tone={tone}
      className={className}
    />
  );
}

export function InvoiceStatusBadge({ value, className }: BadgeProps) {
  const { t } = useT();
  const tone =
    value === "paid" ? "green" : value === "sent" ? "blue" : value === "void" ? "gray" : "amber";
  return (
    <ColoredBadge
      label={value ? t(`constants.invoiceStatus.${value}`) : "–"}
      tone={tone}
      className={className}
    />
  );
}

export function TierBadge({ value, className }: BadgeProps) {
  const { t } = useT();
  const tone =
    value === "cache"
      ? "green"
      : value === "filtered"
        ? "blue"
        : value === "wide"
          ? "amber"
          : "gray";
  return (
    <ColoredBadge
      label={value ? t(`constants.tier.${value}`) : "–"}
      tone={tone}
      className={className}
    />
  );
}

export function ExceptionTypeBadge({ value, className }: BadgeProps) {
  const { t } = useT();
  const tone = value === "missing_vat_id" ? "amber" : value === "low_confidence" ? "blue" : "red";
  return (
    <ColoredBadge
      label={value ? t(`constants.exceptionType.${value}`) : "–"}
      tone={tone}
      className={className}
    />
  );
}
