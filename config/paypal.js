const PP = process.env.PAYPAL_ENV === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
async function ppToken() {
  const clientId = (process.env.PAYPAL_CLIENT_ID || '').trim();
  const secret = (process.env.PAYPAL_SECRET || '').trim();
  if (!clientId || !secret) {
    throw new Error('PayPal is not configured: set PAYPAL_CLIENT_ID and PAYPAL_SECRET in the hosting environment.');
  }
  const res = await fetch(PP + '/v1/oauth2/token', { method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(clientId + ':' + secret).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials' });
  const d = await res.json();
  if (!d.access_token) throw new Error('PayPal login failed (check PAYPAL_CLIENT_ID / PAYPAL_SECRET / PAYPAL_ENV): ' + JSON.stringify(d));
  return d.access_token;
}
module.exports = { PP, ppToken };
