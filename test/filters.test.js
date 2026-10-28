const test = require('node:test');
const assert = require('node:assert/strict');
const { buildFilter, sortOptions } = require('../config/filters');

test('storefront excludes out-of-stock products by default', () => {
  const result = buildFilter({}, false);
  assert.match(result.sql, /WHERE stock>0/);
  assert.deepEqual(result.p, []);
});

test('search values are parameterized and wildcard characters are escaped', () => {
  const result = buildFilter({ q: '50%_off\\' }, false);
  assert.match(result.sql, /name LIKE \? OR description LIKE \?/);
  assert.deepEqual(result.p, ['%50\\%\\_off\\\\%', '%50\\%\\_off\\\\%']);
  assert.equal(result.sql.includes('50%_off'), false);
});

test('category and price filters use SQL parameters and convert prices to cents', () => {
  const result = buildFilter({ cat: 'Clothing', min: '10.50', max: '99.99' }, false);
  assert.match(result.sql, /category=\?/);
  assert.match(result.sql, /price_cents>=\?/);
  assert.match(result.sql, /price_cents<=\?/);
  assert.deepEqual(result.p, ['Clothing', 1050, 9999]);
});

test('unrecognized sort keys cannot inject SQL', () => {
  const result = buildFilter({ sort: 'price_cents; DROP TABLE products' }, false);
  assert.equal(result.f.sort, 'new');
  assert.match(result.sql, /ORDER BY id DESC$/);
  assert.equal(result.sql.includes('DROP TABLE'), false);
});

test('stock sorting/filter options are restricted on the public storefront', () => {
  const result = buildFilter({ sort: 'stock', stock: 'out' }, false);
  assert.equal(result.f.sort, 'new');
  assert.equal(result.f.stock, '');
  assert.equal(sortOptions('stock', false).some(x => x.v === 'stock'), false);
});

test('admin stock filters are whitelisted', () => {
  const result = buildFilter({ stock: 'out', sort: 'stock' }, true);
  assert.equal(result.f.stock, 'out');
  assert.match(result.sql, /stock=0/);
  assert.match(result.sql, /ORDER BY stock ASC$/);
});
