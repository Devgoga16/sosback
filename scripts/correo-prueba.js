// Envía un correo de prueba con un acta PDF de ejemplo para comprobar el envío real.
// Uso: npm run correo:prueba -- destinatario@correo.com
import { enviarCorreo, correoConfigurado } from '../src/services/mailer.js';
import { generarActa } from '../src/services/acta.js';
import { config } from '../src/config.js';

const destino = process.argv[2];
if (!destino || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(destino)) {
  console.error('Indica un correo de destino: npm run correo:prueba -- tu@correo.com');
  process.exit(1);
}
if (!correoConfigurado()) {
  console.error('SMTP no configurado en .env');
  process.exit(1);
}

const ahora = new Date();
const ejemplo = {
  numero: 0,
  cliente: { nombre: 'Cliente de ejemplo', correo: destino },
  vehiculo: { placa: 'ABC123', marca: 'Toyota', modelo: 'Yaris', color: 'Gris' },
  conductor: { nombre: 'Conductor de ejemplo' },
  programadoPara: ahora, origen: 'Miraflores', destino: 'Santiago de Surco',
  inicio: { fecha: ahora, inspeccion: { fecha: ahora, combustible: 'alto', danos: [{ x: 0.3, y: 0.12, nota: 'Rayón en parachoques (ejemplo)' }], fotos: [], lunasPolarizadas: true, observaciones: '' } },
  fin: { fecha: ahora, inspeccion: { fecha: ahora, combustible: 'medio', danos: [{ x: 0.3, y: 0.12, nota: 'Rayón en parachoques (ejemplo)' }], fotos: [], lunasPolarizadas: true, observaciones: '' } },
  conformidad: null,
};

const pdf = await generarActa(ejemplo);
const r = await enviarCorreo({
  to: destino,
  subject: 'Prueba de correo · SOS Conductores',
  text:
    'Hola,\n\nEste es un correo de prueba de la plataforma de SOS Conductores. ' +
    'Si lo recibes, el envío de actas de conformidad está funcionando.\n\n' +
    'Se adjunta un acta de ejemplo (datos ficticios).\n\nSOS Conductores',
  attachments: [{ filename: 'acta-ejemplo.pdf', content: pdf }],
});
console.log(r.enviado ? `Correo enviado a ${destino} desde ${config.smtp.from}` : `No se envió: ${r.motivo}`);
process.exit(r.enviado ? 0 : 1);
