function formatCurrency(cents) {
  return "$" + (cents / 100).toFixed(2);
}

export function invoiceLine(name, cents) {
  return name + ": " + formatCurrency(cents);
}
