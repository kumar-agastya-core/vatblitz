"use client";
import { DeliveryApp } from "./delivery-app";

export function LieferandoApp({ id, role }: { id: string; role?: string }) {
  return <DeliveryApp id={id} role={role} config={{
    slug: "lieferando-finances",
    label: "Lieferando",
    note: "Lädt den wöchentlichen Lieferando-Abrechnungsbericht (\"TAKEAWAY EXPORT - WK NN.pdf\") hoch. Wird über die Anthropic-API ausgelesen.",
  }} />;
}
