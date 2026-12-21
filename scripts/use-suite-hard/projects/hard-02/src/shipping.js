export const FREE_SHIPPING_CENTS = 5000;

export function shippingCents(totalAfterDiscountCents) {
  return totalAfterDiscountCents >= FREE_SHIPPING_CENTS ? 0 : 499;
}
