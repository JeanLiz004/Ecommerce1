const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateDiscount } = require('../config/discounts');
test('percentage coupon is calculated in cents and capped at subtotal', () => {
  assert.equal(calculateDiscount(10000, 'percent', 10), 1000);
  assert.equal(calculateDiscount(10000, 'percent', 150), 10000);
});
test('fixed coupon is capped at subtotal', () => {
  assert.equal(calculateDiscount(10000, 'fixed', 2500), 2500);
  assert.equal(calculateDiscount(10000, 'fixed', 20000), 10000);
});
test('invalid or negative discount values cannot increase total', () => {
  assert.equal(calculateDiscount(10000, 'fixed', -1), 0);
  assert.equal(calculateDiscount(10000, 'percent', NaN), 0);
});
