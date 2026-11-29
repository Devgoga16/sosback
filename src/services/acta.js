// Genera el acta de conformidad en PDF (equivalente digital de la hoja «Conformidad de servicio»)
import PDFDocument from 'pdfkit';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { storage } from './storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO = path.resolve(__dirname, '../../assets/logo.png');

const AMBER = '#FFB33D';
const INK = '#151514';
const MUTED = '#6B6B67';
const LINE = '#E2DDD1';

export const numeroTexto = (n) => `N° ${String(n).padStart(4, '0')}`;

export function fechaLima(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('es-PE', {
    timeZone: 'America/Lima',
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

const COMB = { bajo: 'Bajo', medio: 'Medio', alto: 'Alto' };

async function imagenBuffer(url) {
  if (!url) return null;
  const local = storage.localPath?.(url);
  if (local && fs.existsSync(local)) return fs.readFileSync(local);
  try {
    const r = await fetch(url);
    if (r.ok) return Buffer.from(await r.arrayBuffer());
  } catch { /* imagen no disponible */ }
  return null;
}

function fila(doc, x, y, w, etiqueta, valor) {
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(etiqueta.toUpperCase(), x, y, { width: w });
  doc.font('Helvetica-Bold').fontSize(10.5).fillColor(INK).text(valor || '—', x, y + 11, { width: w });
}

function titulo(doc, texto, y) {
  doc.rect(40, y, 4, 14).fill(AMBER);
  doc.font('Helvetica-Bold').fontSize(12).fillColor(INK).text(texto, 52, y + 1);
  return y + 24;
}

// Diagrama simple del auto visto desde arriba con los daños marcados
function diagrama(doc, x, y, danos = []) {
  const w = 70, h = 130;
  doc.save();
  doc.roundedRect(x, y, w, h, 26).lineWidth(1.5).strokeColor(INK).fillAndStroke('#F3F0E8', INK);
  doc.roundedRect(x + 10, y + 26, w - 20, 26, 6).fill('#C9D6E0');
  doc.roundedRect(x + 10, y + 86, w - 20, 20, 6).fill('#C9D6E0');
  danos.forEach((d, i) => {
    const cx = x + d.x * w, cy = y + d.y * h;
    doc.circle(cx, cy, 7).fill('#B3261E');
    doc.font('Helvetica-Bold').fontSize(7).fillColor('#FFFFFF').text(String(i + 1), cx - 7, cy - 3.5, { width: 14, align: 'center' });
  });
  doc.restore();
  doc.font('Helvetica').fontSize(7.5).fillColor(MUTED)
    .text('Frente', x, y - 11, { width: w, align: 'center' })
    .text('Posterior', x, y + h + 3, { width: w, align: 'center' });
}

function bloqueInspeccion(doc, nombre, insp, x, y) {
  const colW = 245;
  doc.font('Helvetica-Bold').fontSize(10.5).fillColor(INK).text(nombre, x, y);
  if (!insp) {
    doc.font('Helvetica').fontSize(9.5).fillColor(MUTED).text('Sin registro', x, y + 16);
    return;
  }
  diagrama(doc, x, y + 34, insp.danos);
  const tx = x + 88, tw = colW - 88;
  let ty = y + 22;
  const linea = (k, v) => {
    doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(k, tx, ty, { width: tw });
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text(v, tx, ty + 10, { width: tw });
    ty = doc.y + 6;
  };
  linea('Hora', fechaLima(insp.fecha));
  linea('Combustible', COMB[insp.combustible] || '—');
  linea('Lunas polarizadas', insp.lunasPolarizadas ? 'Sí' : 'No');
  linea('Fotos', insp.fotos?.length ? `${insp.fotos.length} adjunta(s)` : 'Ninguna');
  if (insp.danos?.length) {
    linea('Daños', insp.danos.map((d, i) => `${i + 1}. ${d.nota || 'Sin detalle'}`).join('\n'));
  }
  if (insp.observaciones) linea('Observaciones', insp.observaciones);
}

export async function generarActa(servicio) {
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Acta de conformidad ${numeroTexto(servicio.numero)}`, Author: 'SOS Conductores' } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve) => doc.on('end', resolve));

  // Encabezado
  if (fs.existsSync(LOGO)) doc.image(LOGO, 40, 34, { width: 110 });
  doc.font('Helvetica-Bold').fontSize(17).fillColor(INK).text('Conformidad de servicio', 200, 44, { width: 355, align: 'right' });
  doc.font('Helvetica').fontSize(10).fillColor(MUTED).text(`${numeroTexto(servicio.numero)} · Chofer de reemplazo`, 200, 66, { width: 355, align: 'right' });
  doc.moveTo(40, 112).lineTo(555, 112).lineWidth(1).strokeColor(LINE).stroke();

  // Datos del servicio
  let y = titulo(doc, 'Datos del servicio', 126);
  const c = servicio.cliente, v = servicio.vehiculo;
  fila(doc, 40, y, 170, 'Cliente', c.nombre);
  fila(doc, 215, y, 170, 'Placa', v.placa);
  fila(doc, 390, y, 165, 'Marca / modelo', [v.marca, v.modelo].filter(Boolean).join(' ') || '—');
  y += 34;
  fila(doc, 40, y, 170, 'Color', v.color);
  fila(doc, 215, y, 170, 'Conductor', servicio.conductor?.nombre);
  fila(doc, 390, y, 165, 'Fecha / hora programada', fechaLima(servicio.programadoPara));
  y += 34;
  fila(doc, 40, y, 170, 'Lugar origen (recojo)', servicio.origen);
  fila(doc, 215, y, 170, 'Lugar destino', servicio.destino);
  fila(doc, 390, y, 165, 'Inicio / culminación', `${fechaLima(servicio.inicio?.fecha)}\n${fechaLima(servicio.fin?.fecha)}`);
  y += 52;

  // Inspecciones
  y = titulo(doc, 'Estado del vehículo', y);
  bloqueInspeccion(doc, 'Al recoger', servicio.inicio?.inspeccion, 40, y);
  const yAfterLeft = doc.y;
  bloqueInspeccion(doc, 'Al entregar', servicio.fin?.inspeccion, 310, y);
  y = Math.max(yAfterLeft, doc.y, y + 190) + 14;

  // Calificación
  const conf = servicio.conformidad;
  y = titulo(doc, 'Calificación del servicio', y);
  if (conf) {
    fila(doc, 40, y, 170, 'Calificación (1 a 5)', `${conf.calificacion} de 5`);
    fila(doc, 215, y, 170, '¿Recomendaría el servicio?', conf.recomienda ? 'Sí' : 'No');
    fila(doc, 390, y, 165, 'Fecha de conformidad', fechaLima(conf.fecha));
    y += 36;
    doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text('COMENTARIOS O SUGERENCIAS', 40, y);
    doc.font('Helvetica').fontSize(10.5).fillColor(INK).text(conf.comentarios || '—', 40, y + 11, { width: 515 });
    y = doc.y + 18;

    // Firma
    const firma = await imagenBuffer(conf.firmaUrl);
    if (y > 680) { doc.addPage(); y = 50; }
    doc.roundedRect(40, y, 250, 90, 8).lineWidth(1).strokeColor(LINE).stroke();
    if (firma) { try { doc.image(firma, 50, y + 6, { fit: [230, 78], align: 'center', valign: 'center' }); } catch { /* firma ilegible */ } }
    doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text('Firma del cliente al término del servicio en señal de conformidad', 40, y + 96, { width: 250 });
    fila(doc, 320, y + 10, 235, 'Nombre', conf.nombre);
    fila(doc, 320, y + 46, 235, 'DNI', conf.dni);
  } else {
    doc.font('Helvetica').fontSize(10).fillColor(MUTED).text('Pendiente de conformidad del cliente.', 40, y);
  }

  // Pie de página dentro del margen inferior (sin provocar una página nueva)
  doc.page.margins.bottom = 0;
  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(
    'Documento generado por la plataforma de SOS Conductores.',
    40, 810, { width: 515, align: 'center', lineBreak: false },
  );
  doc.end();
  await done;
  return Buffer.concat(chunks);
}
