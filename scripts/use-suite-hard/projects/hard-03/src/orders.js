function formatDate(value) {
  const d = new Date(value);
  return d.toISOString().slice(0, 10);
}

export function orderLine(order) {
  return order.id + " on " + formatDate(order.placedAt);
}
