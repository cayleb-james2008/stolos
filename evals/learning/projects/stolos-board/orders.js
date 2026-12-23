import { formatDate } from "./dates.js";

export function orderRow(order) {
  return {
    id: order.id,
    customer: order.customer,
    placed: formatDate(order.placed),
    total: order.total,
  };
}

export function orderCount(orders) {
  return orders.length;
}
