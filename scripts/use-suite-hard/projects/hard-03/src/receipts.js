function formatDate(value) {
  const d = new Date(value);
  return d.toISOString().slice(0, 10);
}

export function receiptLine(receipt) {
  return receipt.code + " paid " + formatDate(receipt.paidAt);
}
