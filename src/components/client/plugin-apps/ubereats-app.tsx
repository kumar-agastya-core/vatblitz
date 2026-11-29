"use client";
import { DeliveryApp } from "./delivery-app";

export function UberEatsApp({ id, role }: { id: string; role?: string }) {
  return <DeliveryApp id={id} role={role} config={{
    slug: "ubereats-finances",
    label: "Uber Eats",
    note: "Lädt den wöchentlichen Uber-Eats-Zahlungsübersicht-Bericht hoch. Wird über die Anthropic-API ausgelesen.",
  }} />;
}
