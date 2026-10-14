const nodemailer = require('nodemailer');
const smtp = nodemailer.createTransport({
  host: process.env.SMTP_HOST, port: +process.env.SMTP_PORT || 587,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
});
exports.esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// If BREVO_API_KEY is set, mail goes out over HTTPS (works on Render's free tier, which blocks SMTP ports 25/465/587).
// Otherwise it falls back to SMTP using the SMTP_* variables.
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
  return smtp.sendMail({ from: process.env.MAIL_FROM, to, subject, html });
};
