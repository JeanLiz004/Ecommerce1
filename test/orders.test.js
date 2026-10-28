const test = require('node:test');
const assert = require('node:assert/strict');
const { addBusinessDays, stageLabel, STEPS } = require('../config/orders');

test('delivery estimate skips Saturday and Sunday', () => {
  // Friday, 2026-10-23 + one business day = Monday, 2026-10-26.
  assert.equal(addBusinessDays(new Date(2026, 9, 23, 12), 1), '2026-10-26');
});

test('zero business days leaves the date unchanged', () => {
  assert.equal(addBusinessDays(new Date(2026, 9, 26, 12), 0), '2026-10-26');
});

test('known fulfillment stages have labels and unknown stages fall back safely', () => {
  for (const [key, label] of STEPS) assert.equal(stageLabel(key), label);
  assert.equal(stageLabel('unexpected'), 'Preparing');
});
