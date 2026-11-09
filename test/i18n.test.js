const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const preferences = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'preferences.js'), 'utf8');

test('Spanish dictionary includes key customer journeys and server messages', () => {
  const requiredEnglish = [
    'Create account', 'Check your inbox', 'Email verified', 'Email or password is incorrect.',
    'Verify your email first. Check your inbox for the link.', 'Payment unavailable',
    'We could not start the PayPal payment. Please try again.', 'Your cart is empty.',
    'Continue to payment', 'Pay with PayPal', 'Your orders', 'Track order',
    'My profile', 'Save changes', 'Something went wrong', 'That page does not exist.'
  ];
  for (const phrase of requiredEnglish) {
    assert.ok(preferences.includes(`'${phrase}':`), `Missing Spanish translation key: ${phrase}`);
  }
});

test('language and theme preferences remain browser-persisted', () => {
  assert.match(preferences, /localStorage\.getItem\('northlight-language'\)/);
  assert.match(preferences, /localStorage\.setItem\('northlight-language', next\)/);
  assert.match(preferences, /localStorage\.getItem\('northlight-theme'\)/);
  assert.match(preferences, /localStorage\.setItem\('northlight-theme', next\)/);
});

test('Spanish dictionary covers the redesigned admin workspace', () => {
  for (const phrase of ['Store administration', 'Overview & performance', 'Product catalog', 'Product photos (up to 4)', 'Orders & fulfillment','Continue with Google','Continue with Facebook','Product name (Spanish)','Digital product','Digital download available after payment.']) {
    assert.ok(preferences.includes(`'${phrase}':`), `Missing admin Spanish translation: ${phrase}`);
  }
});
