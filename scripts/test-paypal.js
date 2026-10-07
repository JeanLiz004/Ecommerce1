require('dotenv').config();
const id = (process.env.PAYPAL_CLIENT_ID || '').trim();
const sec = (process.env.PAYPAL_SECRET || '').trim();
console.log('Client ID starts with:', id[0], '| Secret starts with:', sec[0], '| identical:', id === sec);

const test = async (name, base) => {
  const r = await fetch(base + '/v1/oauth2/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(id + ':' + sec).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials'
  });
  const d = await r.json();
  console.log(name + ':', d.access_token ? 'WORKS' : d.error);
};
(async () => {
  await test('Sandbox', 'https://api-m.sandbox.paypal.com');
  await test('Live   ', 'https://api-m.paypal.com');
})();