import nodemailer from 'nodemailer';
import { config } from '../config.js';

let transport = null;
if (config.smtp.host) {
  transport = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.port === 465,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
  });
}

export const correoConfigurado = () => Boolean(transport);

// Comprueba la conexión y el usuario SMTP sin enviar ningún correo
export async function verificarCorreo() {
  if (!transport) return { ok: false, motivo: 'SMTP no configurado' };
  await transport.verify();
  return { ok: true };
}

// Envía un correo. Sin SMTP configurado, no envía y devuelve { enviado: false }.
export async function enviarCorreo({ to, subject, text, html, attachments }) {
  if (!transport) {
    console.log(`[correo] SMTP no configurado: no se envió «${subject}» a ${to}`);
    return { enviado: false, motivo: 'SMTP no configurado' };
  }
  await transport.sendMail({ from: config.smtp.from, to, subject, text, html, attachments });
  return { enviado: true };
}
