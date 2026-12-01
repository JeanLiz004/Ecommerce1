const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorkbook, readWorkbook } = require('../lib/xlsx');

test('exports and reads a valid Excel workbook with text, numbers and Unicode', () => {
  const bytes = createWorkbook('Products', ['name', 'price', 'stock'], [['Café & Tea', 120.5, 3], ['Backpack', 0, 0]]);
  const rows = readWorkbook(bytes);
  assert.deepEqual(rows, [['name', 'price', 'stock'], ['Café & Tea', 120.5, 3], ['Backpack', 0, 0]]);
});

test('rejects non-XLSX input', () => {
  assert.throws(() => readWorkbook(Buffer.from('not a workbook')), /valid .xlsx/);
});

test('rejects oversized workbooks', () => {
  assert.throws(() => readWorkbook(Buffer.alloc(5 * 1024 * 1024 + 1)), /too large/);
});
