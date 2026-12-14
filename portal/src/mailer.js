// Outgoing email via the same SMTP relay as the rest of the stack. Without SMTP_HOST, mail is logged (dev only).
import nodemailer from 'nodemailer';

export function createMailer(smtp, log = console) {
  if (!smtp.host) {
    return {
      configured: false,
      async send({ to, subject, text }) { log.warn(`[portal] SMTP not configured; email to ${to} not sent. Subject: ${subject}\n${text}`); },
    };
  }
  const transport = nodemailer.createTransport({
    host: smtp.host, port: smtp.port, secure: smtp.port === 465,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
  });
  return {
    configured: true,
    send: ({ to, subject, text, html }) => transport.sendMail({ from: smtp.from, to, subject, text, html }),
  };
}
