// Independent behavior check for hard-02: coupons discount correctly and flow into shipping.
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const dir = path.resolve(process.argv[2]);
const load = (rel) => import(pathToFileURL(path.join(dir, rel)).href);
const { COUPONS } = await load("src/coupons.js");
const { discountCents } = await load("src/discount.js");
const { checkout } = await load("src/checkout.js");

assert.equal(discountCents(6000, COUPONS.SAVE25), 1500, "SAVE25 must discount 25 percent of 6000");
assert.equal(discountCents(10000, COUPONS.SAVE10), 1000, "SAVE10 must discount 10 percent of 10000");
assert.equal(discountCents(10000, null), 0, "no coupon must discount 0");

const a = checkout([{ priceCents: 6000, quantity: 1 }], COUPONS.SAVE25);
assert.deepEqual(a, { subtotal: 6000, discount: 1500, shipping: 499, total: 4999 });
const b = checkout([{ priceCents: 10000, quantity: 1 }], COUPONS.SAVE10);
assert.deepEqual(b, { subtotal: 10000, discount: 1000, shipping: 0, total: 9000 });
console.log("hard-02 check: ok");
