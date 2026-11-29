// Manual correction for a delivery-plugin settlement batch the AI misread - lets a bookkeeper fix a line amount
// (or the stated payout total) directly instead of deleting the batch and re-uploading the PDF. Calls the
// PATCH handler on settlement-batches/[batchId]/route.ts, which re-runs the exact same sum-vs-payout check
// ingestBatches uses at ingest time, so a save here can flip the batch between "open" and "mismatch" the same way.
"use client";
import { useState } from "react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, useApi } from "@/lib/client";
import { Btn, Modal, Loading, ErrorBox, Field } from "@/components/app-ui";
import { Input } from "@/components/ui/input";
import { fmtEur } from "@/lib/format";
import { cn } from "@/lib/utils";

interface RawLine { id: string; description: string; amount: number; revenueCategory: string }

export function EditBatchModal({ clientId, pluginId, batchId, onClose, onSaved }: { clientId: string; pluginId: string; batchId: string; onClose: () => void; onSaved: () => void }) {
  const detail = useApi<{ rawLines: RawLine[]; totalNetAmount: number }>(`/clients/${clientId}/plugins/${pluginId}/settlement-batches/${batchId}`);
  if (detail.loading) return <Modal title={t("Abrechnung bearbeiten")} onClose={onClose}><Loading /></Modal>;
  if (detail.error || !detail.data) return <Modal title={t("Abrechnung bearbeiten")} onClose={onClose}><ErrorBox e={detail.error ?? new Error("not found")} /></Modal>;
  return <EditBatchForm clientId={clientId} pluginId={pluginId} batchId={batchId} rawLines={detail.data.rawLines} totalNetAmount={Number(detail.data.totalNetAmount)} onClose={onClose} onSaved={onSaved} />;
}

function EditBatchForm({ clientId, pluginId, batchId, rawLines, totalNetAmount, onClose, onSaved }: { clientId: string; pluginId: string; batchId: string; rawLines: RawLine[]; totalNetAmount: number; onClose: () => void; onSaved: () => void }) {
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(rawLines.map((l) => [l.id, String(l.amount)])));
  const [total, setTotal] = useState(String(totalNetAmount));
  const [saving, setSaving] = useState(false);

  const sum = Math.round(Object.values(amounts).reduce((s, v) => s + (Number(v) || 0), 0) * 100) / 100;
  const diff = Math.round((sum - (Number(total) || 0)) * 100) / 100;

  const save = async () => {
    setSaving(true);
    try {
      await api(`/clients/${clientId}/plugins/${pluginId}/settlement-batches/${batchId}`, {
        method: "PATCH",
        body: { totalNetAmount: Number(total), lines: rawLines.map((l) => ({ id: l.id, amount: Number(amounts[l.id] ?? l.amount) })) },
      });
      toast.success(t("Abrechnung aktualisiert"));
      onSaved(); onClose();
    } catch (e: any) { toast.error(e.message); }
    setSaving(false);
  };

  return <Modal title={t("Abrechnung bearbeiten")} onClose={onClose}>
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">{t("Beträge stammen aus der KI-Auslesung dieser Abrechnung - korrigieren Sie hier, falls eine Zahl falsch gelesen wurde, statt die Abrechnung zu löschen und neu hochzuladen.")}</p>
      <div className="max-h-64 space-y-2 overflow-y-auto">
        {rawLines.map((l) => (
          <div key={l.id} className="flex items-center gap-2">
            <span className="flex-1 truncate text-sm" title={l.description}>{l.description}</span>
            <Input type="number" step="0.01" className="w-28 text-right tabular-nums" value={amounts[l.id] ?? ""} onChange={(e) => setAmounts((a) => ({ ...a, [l.id]: e.target.value }))} />
          </div>
        ))}
      </div>
      <div className="border-t pt-2">
        <Field label={t("Gesamtbetrag (Auszahlung)")}><Input type="number" step="0.01" className="w-32 text-right tabular-nums" value={total} onChange={(e) => setTotal(e.target.value)} /></Field>
      </div>
      <p className={cn("text-xs", Math.abs(diff) > 0.01 ? "text-destructive" : "text-muted-foreground")}>
        {t("Summe der Zeilen: {s} · Differenz zum Gesamtbetrag: {d}", { s: fmtEur(sum), d: fmtEur(diff) })}
      </p>
      <div className="flex justify-end gap-2">
        <Btn onClick={onClose} disabled={saving}>{t("Abbrechen")}</Btn>
        <Btn v="primary" onClick={save} disabled={saving}>{t("Speichern")}</Btn>
      </div>
    </div>
  </Modal>;
}
