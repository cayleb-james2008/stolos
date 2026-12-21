import test from "node:test";
import assert from "node:assert/strict";
import { COUPONS } from "../src/coupons.js";
import { checkout } from "../src/checkout.js";

test("no coupon charges shipping below the threshold", () => {
  const result = checkout([{ priceCents: 2000, quantity: 1 }], null);
  assert.equal(result.subtotal, 2000);
  assert.equal(result.discount, 0);
  assert.equal(result.shipping, 499);
  assert.equal(result.total, 2499);
});

test("SAVE25 discount brings an order below the free shipping threshold", () => {
  const result = checkout([{ priceCents: 6000, quantity: 1 }], COUPONS.SAVE25);
  assert.equal(result.subtotal, 6000);
  assert.equal(result.discount, 1500);
  assert.equal(result.shipping, 499);
  assert.equal(result.total, 4999);
});

test("SAVE10 keeps a large order over the free shipping threshold", () => {
  const result = checkout([{ priceCents: 10000, quantity: 1 }], COUPONS.SAVE10);
  assert.equal(result.subtotal, 10000);
  assert.equal(result.discount, 1000);
  assert.equal(result.shipping, 0);
  assert.equal(result.total, 9000);
});
