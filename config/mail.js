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
// Next choice is the Mailtrap HTTPS API (MAILTRAP_API_TOKEN + MAILTRAP_INBOX_ID). Otherwise it falls back to SMTP using the SMTP_* variables.
exports.parseFrom = from => {
  const m = String(from || '').match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { name: m[1].trim() || 'Northlight', email: m[2].trim() } : { email: String(from || '').trim() };
};
exports.sendMail = async (to, subject, html) => {
  if (process.env.BREVO_API_KEY) {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY.trim(), 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: exports.parseFrom(process.env.MAIL_FROM), to: [{ email: to }], subject, htmlContent: html }) });
    if (!r.ok) throw new Error('Brevo API ' + r.status + ': ' + (await r.text()).slice(0, 200));
    return;
  }
  if (process.env.MAILTRAP_API_TOKEN && process.env.MAILTRAP_INBOX_ID) { // Mailtrap sandbox over HTTPS (testing only; nothing reaches real inboxes)
    const r = await fetch('https://sandbox.api.mailtrap.io/api/send/' + encodeURIComponent(process.env.MAILTRAP_INBOX_ID.trim()), { method: 'POST',
      headers: { 'Api-Token': process.env.MAILTRAP_API_TOKEN.trim(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: exports.parseFrom(process.env.MAIL_FROM), to: [{ email: to }], subject, html }) });
    if (!r.ok) throw new Error('Mailtrap API ' + r.status + ': ' + (await r.text()).slice(0, 200));
    return;
  }
  return smtp.sendMail({ from: process.env.MAIL_FROM, to, subject, html });
};
