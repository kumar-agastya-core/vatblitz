"use client";
import { DeliveryApp } from "./delivery-app";

export function WoltApp({ id, role }: { id: string; role?: string }) {
  return <DeliveryApp id={id} role={role} config={{
    slug: "wolt-finances",
    label: "Wolt",
    multipleFiles: true,
    note: "Lädt bis zu 3 Wolt-Dokumente für denselben Abrechnungszeitraum hoch (Rechnung, Auszahlungsbericht, Verkaufsbericht — je nachdem, was vorliegt). Wird gemeinsam über die Anthropic-API ausgelesen.",
  }} />;
}
