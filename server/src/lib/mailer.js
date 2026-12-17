import nodemailer from 'nodemailer';
import { config } from '../config.js';

let transporter;
// Captured only under NODE_ENV=test so tests can read reset links.
export const testOutbox = [];

export async function sendMail({ to, subject, text }) {
  if (config.nodeEnv === 'test') {
    testOutbox.push({ to, subject, text });
    return;
  }
  if (!config.smtpUrl) {
    if (config.nodeEnv !== 'production') console.log(`[mail:dev] to=${to}\nsubject: ${subject}\n${text}`);
    else console.warn('SMTP_URL is not configured; email was not sent.');
    return;
  }
  transporter ||= nodemailer.createTransport(config.smtpUrl);
  await transporter.sendMail({ from: config.mailFrom, to, subject, text });
}
