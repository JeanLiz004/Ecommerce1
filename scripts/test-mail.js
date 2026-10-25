// Sends one test email with your current mail settings and prints the exact result.
// Usage: node scripts/test-mail.js you@example.com
require('dotenv').config();
const { sendMail } = require('../config/mail');
const to = process.argv[2];
if (!to) { console.log('Usage: node scripts/test-mail.js you@example.com'); process.exit(1); }
console.log('Using:', process.env.BREVO_API_KEY ? 'Brevo API' : process.env.MAILJET_API_KEY ? 'Mailjet API' : process.env.MAILTRAP_API_TOKEN ? 'Mailtrap API' : process.env.GMAIL_REFRESH_TOKEN ? 'Gmail API' : `SMTP ${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 587} as ${process.env.SMTP_USER}`);
sendMail(to, 'Northlight test email', '<p>If you can read this, your mail settings work.</p>')
  .then(() => console.log('Provider accepted the test email for', to, '- check inbox, spam, and provider activity for final delivery status.'))
  .catch(e => { console.error('FAILED:', e.code || '', e.message); process.exit(1); });
