import { subtotalCents } from "./cart.js";
import { discountCents } from "./discount.js";
import { shippingCents } from "./shipping.js";

export function checkout(items, coupon) {
  const subtotal = subtotalCents(items);
  const discount = discountCents(subtotal, coupon);
  const total = subtotal - discount;
  const shipping = shippingCents(total);
  return { subtotal, discount, shipping, total: total + shipping };
}
