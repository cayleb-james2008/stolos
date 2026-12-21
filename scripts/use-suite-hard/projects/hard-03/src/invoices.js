function formatDate(value) {
  const d = new Date(value);
  return d.toISOString().slice(0, 10);
}

export function invoiceLine(invoice) {
  return invoice.number + " issued " + formatDate(invoice.issuedAt);
}
