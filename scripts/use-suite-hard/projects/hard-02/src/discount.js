export function discountCents(subtotalCents, coupon) {
  if (!coupon) return 0;
  return Math.round((subtotalCents * (coupon.rate ?? 0)) / 100);
}
