function formatCurrency(cents) {
  return "$" + (cents / 100).toFixed(2);
}

export function summaryLine(label, cents) {
  return "Total for " + label + ": " + formatCurrency(cents);
}
