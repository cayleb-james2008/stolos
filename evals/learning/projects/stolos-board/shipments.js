import { formatShortDate } from "./dates.js";

export function shipmentRow(shipment) {
  return {
    id: shipment.id,
    carrier: shipment.carrier,
    shipped: formatShortDate(shipment.shipped),
  };
}

export function shipmentSummary(shipments) {
  return shipments.length + " shipments";
}
