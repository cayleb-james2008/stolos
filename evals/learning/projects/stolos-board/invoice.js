import { formatDate } from "./dates.js";

export function invoiceRow(invoice) {
  return {
    id: invoice.id,
    customer: invoice.customer,
    date: formatDate(invoice.date),
    total: invoice.total,
  };
}

export function invoiceDetail(invoice) {
  return invoiceRow(invoice).customer + " paid " + invoice.total + " on " + invoiceRow(invoice).date;
}
