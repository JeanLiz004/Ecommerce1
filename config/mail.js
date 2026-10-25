const nodemailer = require('nodemailer');
const smtpPort = +process.env.SMTP_PORT || 587;
const smtp = nodemailer.createTransport({
  host: process.env.SMTP_HOST, port: smtpPort,
  secure: smtpPort === 465, // 465 = TLS from the start; 587/2525 upgrade with STARTTLS
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000
});
exports.esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// If BREVO_API_KEY is set, mail goes out over HTTPS (works on Render's free tier, which blocks SMTP ports 25/465/587).
// Then the Gmail API (GMAIL_CLIENT_ID/SECRET/REFRESH_TOKEN). Next choice is the Mailtrap HTTPS API (MAILTRAP_API_TOKEN + MAILTRAP_INBOX_ID). Otherwise it falls back to SMTP using the SMTP_* variables.
exports.parseFrom = from => {
  const m = String(from || '').match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { name: m[1].trim() || 'Northlight', email: m[2].trim() } : { email: String(from || '').trim() };
};
// Gmail over HTTPS (OAuth2 + Gmail API). Works where SMTP ports are blocked, e.g. Render's free tier.
const gmailReady = () => process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN;
const mime = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
let gmailToken = { value: null, until: 0 };
async function gmailSend(to, subject, html) {
  if (Date.now() > gmailToken.until) {
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: process.env.GMAIL_CLIENT_ID.trim(), client_secret: process.env.GMAIL_CLIENT_SECRET.trim(),
        refresh_token: process.env.GMAIL_REFRESH_TOKEN.trim(), grant_type: 'refresh_token' }) });
    const t = await r.json();
    if (!t.access_token) throw new Error('Gmail auth failed: ' + JSON.stringify(t).slice(0, 200));
    gmailToken = { value: t.access_token, until: Date.now() + (t.expires_in - 120) * 1000 };
  }
  const { message } = await mime.sendMail({ from: process.env.MAIL_FROM, to, subject, html });
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST',
    headers: { Authorization: 'Bearer ' + gmailToken.value, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: message.toString('base64url') }) });
  if (!r.ok) { gmailToken.until = 0; throw new Error('Gmail API ' + r.status + ': ' + (await r.text()).slice(0, 200)); }
}
exports.gmailReady = gmailReady;
exports.sendMail = async (to, subject, html) => {
  if (process.env.BREVO_API_KEY) {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY.trim(), 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: exports.parseFrom(process.env.MAIL_FROM), to: [{ email: to }], subject, htmlContent: html }) });
    if (!r.ok) throw new Error('Brevo API ' + r.status + ': ' + (await r.text()).slice(0, 200));
    return;
  }
  if (process.env.MAILJET_API_KEY && process.env.MAILJET_SECRET_KEY) { // Mailjet over HTTPS (free plan: 200/day)
    const auth = Buffer.from(process.env.MAILJET_API_KEY.trim() + ':' + process.env.MAILJET_SECRET_KEY.trim()).toString('base64');
    const f = exports.parseFrom(process.env.MAIL_FROM);
    const r = await fetch('https://api.mailjet.com/v3.1/send', { method: 'POST',
      headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ Messages: [{ From: { Email: f.email, Name: f.name }, To: [{ Email: to }], Subject: subject, HTMLPart: html }] }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || (d.Messages && d.Messages[0] && d.Messages[0].Status !== 'success')) throw new Error('Mailjet API ' + r.status + ': ' + JSON.stringify(d).slice(0, 250));
    return;
  }
  if (process.env.MAILTRAP_API_TOKEN && process.env.MAILTRAP_INBOX_ID) { // Mailtrap sandbox over HTTPS (testing only; nothing reaches real inboxes)
    const r = await fetch('https://sandbox.api.mailtrap.io/api/send/' + encodeURIComponent(process.env.MAILTRAP_INBOX_ID.trim()), { method: 'POST',
      headers: { 'Api-Token': process.env.MAILTRAP_API_TOKEN.trim(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: exports.parseFrom(process.env.MAIL_FROM), to: [{ email: to }], subject, html }) });
    if (!r.ok) throw new Error('Mailtrap API ' + r.status + ': ' + (await r.text()).slice(0, 200));
    return;
  }
  if (gmailReady()) return gmailSend(to, subject, html);
  return smtp.sendMail({ from: process.env.MAIL_FROM, to, subject, html });
};

// Every send is logged (recipient partly masked) so the server log always shows what happened.
const providerName = () => process.env.BREVO_API_KEY ? 'brevo-api' : (process.env.MAILJET_API_KEY && process.env.MAILJET_SECRET_KEY) ? 'mailjet-api'
  : (process.env.MAILTRAP_API_TOKEN && process.env.MAILTRAP_INBOX_ID) ? 'mailtrap-api' : `smtp ${process.env.SMTP_HOST}:${smtpPort}`;
const deliver = exports.sendMail;
exports.sendMail = async (to, subject, html) => {
  const who = providerName(), masked = String(to).replace(/^(.).*(@.*)$/, '$1***$2');
  try { const r = await deliver(to, subject, html); console.log(`Email accepted by ${who} for ${masked}: ${subject}`); return r; }
  catch (e) { console.error(`Email FAILED via ${who} to ${masked}: ${e.code || ''} ${e.message}`); throw e; }
};
