import { Badge } from "@/components/ui/badge";
import {
  CLIENT_STATUS_LABELS,
  EXCEPTION_TYPE_LABELS,
  OUTCOME_LABELS,
  RUN_STATUS_LABELS,
  TIER_LABELS,
  VERIFY_STATUS_LABELS,
} from "@/lib/constants";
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
  const tone =
    value === "active" ? "green" : value === "paused" ? "amber" : "blue";
  return (
    <ColoredBadge
      label={CLIENT_STATUS_LABELS[value ?? ""] ?? value ?? "–"}
      tone={tone}
      className={className}
    />
  );
}

export function RunStatusBadge({ value, className }: BadgeProps) {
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
      label={RUN_STATUS_LABELS[value ?? ""] ?? value ?? "–"}
      tone={tone}
      className={className}
    />
  );
}

export function OutcomeBadge({ value, className }: BadgeProps) {
  const tone =
    value === "booked" ? "green" : value === "skipped_pending_contact" ? "amber" : "red";
  return (
    <ColoredBadge
      label={OUTCOME_LABELS[value ?? ""] ?? value ?? "–"}
      tone={tone}
      className={className}
    />
  );
}

export function VerifyStatusBadge({ value, className }: BadgeProps) {
  const tone =
    value === "ok" ? "green" : value === "failed" ? "red" : "gray";
  return (
    <ColoredBadge
      label={VERIFY_STATUS_LABELS[value ?? ""] ?? value ?? "–"}
      tone={tone}
      className={className}
    />
  );
}

export function TierBadge({ value, className }: BadgeProps) {
  const tone =
    value === "cache" ? "green" : value === "filtered" ? "blue" : value === "wide" ? "amber" : "gray";
  return (
    <ColoredBadge
      label={TIER_LABELS[value ?? ""] ?? "–"}
      tone={tone}
      className={className}
    />
  );
}

export function ExceptionTypeBadge({ value, className }: BadgeProps) {
  const tone =
    value === "missing_vat_id" ? "amber" : value === "low_confidence" ? "blue" : "red";
  return (
    <ColoredBadge
      label={EXCEPTION_TYPE_LABELS[value ?? ""] ?? value ?? "–"}
      tone={tone}
      className={className}
    />
  );
}
