// Error con código HTTP: lánzalo desde cualquier ruta y el manejador central responde.
export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (msg, details) => new HttpError(400, msg, details);
export const unauthorized = (msg = 'No autenticado') => new HttpError(401, msg);
export const forbidden = (msg = 'No tienes permiso para esta acción') => new HttpError(403, msg);
export const notFound = (msg = 'No encontrado') => new HttpError(404, msg);
export const conflict = (msg, details) => new HttpError(409, msg, details);

// Lee un texto obligatorio del body
export function req(body, campo, etiqueta = campo) {
  const v = body?.[campo];
  if (v === undefined || v === null || String(v).trim() === '') throw badRequest(`Falta: ${etiqueta}`);
  return typeof v === 'string' ? v.trim() : v;
}
