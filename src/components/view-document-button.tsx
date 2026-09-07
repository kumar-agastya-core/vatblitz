// Shared "see the actual PDF" button — used by the Approvals queue
// (review-queue.tsx) and the voucher detail drawer (clients.$id.tsx).
//
// Nothing this renders is ever stored on our end: the caller's `fetchDoc`
// always resolves to a LIVE fetch from Lexware (see
// contact-requests.functions.ts / pipeline-lab.server.ts's own copy), and
// this component only turns the returned base64 into a client-side Blob URL
// that lives in the browser tab's memory — gone on close/refresh, never
// written to Supabase Storage or any DB row.
import { FileText, Loader2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useT } from "@/lib/i18n/use-translation";

export function ViewDocumentButton({
  fetchDoc,
}: {
  fetchDoc: () => Promise<{ pdfBase64: string | null; filename: string }>;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "empty" | "error">("idle");
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  const handleOpenChange = async (next: boolean) => {
    setOpen(next);
    if (!next || status !== "idle") return;
    setStatus("loading");
    try {
      const doc = await fetchDoc();
      if (!doc.pdfBase64) {
        setStatus("empty");
        return;
      }
      const bytes = Uint8Array.from(atob(doc.pdfBase64), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes as unknown as BlobPart], { type: "application/pdf" });
      setBlobUrl(URL.createObjectURL(blob));
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => void handleOpenChange(next)}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          <FileText className="mr-1.5 h-3.5 w-3.5" />
          {t("clientDetail.reviewQueue.viewDocument")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("clientDetail.reviewQueue.documentDialogTitle")}</DialogTitle>
        </DialogHeader>
        <div className="h-[75vh]">
          {status === "loading" ? (
            <div className="flex h-full items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : status === "ready" && blobUrl ? (
            <iframe src={blobUrl} className="h-full w-full rounded border" title="PDF" />
          ) : status === "empty" ? (
            <p className="text-sm text-muted-foreground">
              {t("clientDetail.reviewQueue.documentUnavailable")}
            </p>
          ) : status === "error" ? (
            <p className="text-sm text-destructive">
              {t("clientDetail.reviewQueue.documentLoadFailed")}
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
