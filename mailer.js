// mailer.js - sends the "Forgot password" emails to RPMC (sales@rpmc.co.in).
// Uses Resend (free plan: https://resend.com). Set these in Vercel -> Settings -> Environment Variables:
//   RESEND_API_KEY  = the API key from Resend (starts with re_)
//   MAIL_TO         = where reset emails go (default sales@rpmc.co.in)
//   MAIL_FROM       = sender, e.g. "RPMC Portal <portal@rpmc.co.in>" once rpmc.co.in is verified in Resend.
//                     Until then leave it empty: Resend's test sender only delivers to the email you signed up with.
require('dotenv').config();

const MAIL_TO = process.env.MAIL_TO || 'sales@rpmc.co.in';
const MAIL_FROM = process.env.MAIL_FROM || 'RPMC Portal <onboarding@resend.dev>';
const ready = () => Boolean(process.env.RESEND_API_KEY);

async function sendMail(subject, text) {
  if (!ready()) throw new Error('MAIL_NOT_SET');
  const res = await fetch(process.env.RESEND_API_URL || 'https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: MAIL_FROM, to: [MAIL_TO], subject, text }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    console.error('Resend error', res.status, body.slice(0, 300));
    throw new Error('MAIL_FAILED');
  }
}

module.exports = { sendMail, ready, MAIL_TO };
