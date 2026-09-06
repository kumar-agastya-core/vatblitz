// "Which vendors keep landing in review" panel for the Categories tab. Every
// category is already sent to Claude by default (an empty enabled-category
// list means no restriction, not nothing allowed) — so this isn't a picker
// for what the AI is allowed to see. It's a real, data-driven nudge: vendors
// that repeatedly ended up in pending review, with Claude's own stated
// reasoning each time, so a genuinely missing/misconfigured category surfaces
// on its own instead of requiring the user to guess what to pre-select.
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Lightbulb } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n/use-translation";
import { getCategoryRecommendations } from "@/lib/contact-requests.functions";

export function CategoryRecommendations({ clientId }: { clientId: string }) {
  const { t } = useT();
  const fetchRecs = useServerFn(getCategoryRecommendations);
  const { data: recs, isLoading } = useQuery({
    queryKey: ["category-recommendations", clientId],
    queryFn: () => fetchRecs({ data: { clientId } }),
  });

  if (isLoading) return null;
  if ((recs ?? []).length === 0) return null;

  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Lightbulb className="h-4 w-4 text-amber-500" />
          {t("clientDetail.categoryRecommendations.title")}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {t("clientDetail.categoryRecommendations.description")}
        </p>
      </CardHeader>
      <CardContent className="space-y-2">
        {(recs ?? []).map((r) => (
          <div
            key={r.vendorName}
            className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border p-3"
          >
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">{r.vendorName}</span>
                <Badge variant="outline" className="text-xs">
                  {t("clientDetail.categoryRecommendations.count", { count: r.count })}
                </Badge>
              </div>
              {r.lastReason && <p className="mt-1 text-xs text-muted-foreground">{r.lastReason}</p>}
            </div>
            <span className="text-xs text-muted-foreground">
              {t("clientDetail.categoryRecommendations.lastSeen", {
                when: formatDateTime(r.lastAt),
              })}
            </span>
          </div>
        ))}
        <p className="pt-1 text-xs text-muted-foreground">
          {t("clientDetail.categoryRecommendations.hint")}
        </p>
      </CardContent>
    </Card>
  );
}
