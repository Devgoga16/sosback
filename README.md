# sosback · API de SOS Conductores

API de la plataforma de servicios de chofer de reemplazo: el administrador crea y asigna servicios, el conductor registra la inspección del vehículo y el cliente firma la conformidad. Al terminar se genera un acta en PDF y se envía al correo del cliente.

**Stack:** Node.js (≥ 22) · Express 5 · MongoDB (Mongoose) · JWT · PDFKit · Nodemailer.

## Puesta en marcha

```bash
npm install
cp .env.example .env      # ajusta los valores
npm run seed              # crea 1 administrador y 2 conductores de prueba (usa SEED_* de .env)
npm run dev               # http://localhost:4000 (se reinicia al guardar)
```

Necesitas MongoDB en `MONGODB_URI` (por defecto `mongodb://127.0.0.1:27017/sos`).

## Despliegue en servidor

Con Docker (incluye `Dockerfile`):

```bash
docker build -t sosback .
docker run -d --name sosback -p 4000:4000 --env-file .env --restart unless-stopped sosback
```

Sin Docker: `npm ci --omit=dev` y `npm start` (por ejemplo con PM2).

En producción revisa estas variables del `.env`:

- `JWT_SECRET`: obligatoria, cadena larga y aleatoria.
- `CORS_ORIGIN`: el dominio del frontend en Vercel (puedes poner varios separados por comas).
- `PUBLIC_URL`: la URL pública de esta API.
- Ponla detrás de HTTPS (Nginx, Caddy, Traefik o el proxy de tu panel).
- Ejecuta `npm run seed` una sola vez para crear el administrador, y `npm run verificar` para probar las conexiones.

## Flujo del servicio

`programado` → `asignado` → `en_curso` → `finalizado` → `conforme` / `con_observaciones` (o `cancelado`)

- **Asignar:** el sistema bloquea dos servicios del mismo conductor que se crucen en horario (según la duración estimada).
- **Iniciar / finalizar:** el conductor registra combustible, daños sobre el diagrama, fotos, lunas polarizadas y observaciones.
- **Conformidad:** calificación 1–5, recomendación, comentarios, firma, nombre y DNI. Queda «con observaciones» si la nota es ≤ 3 o no lo recomendaría.
- **Acta:** PDF generado al confirmar y enviado al correo del cliente si hay SMTP configurado.

## Endpoints

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| POST | `/api/auth/login` | — | Inicia sesión, devuelve `token` |
| GET | `/api/auth/me` | todos | Usuario actual |
| GET / POST | `/api/conductores` | admin | Listar / crear conductores |
| PATCH | `/api/conductores/:id` | admin | Editar, activar/desactivar, cambiar contraseña |
| GET | `/api/servicios` | admin | Lista con filtros `estado`, `q`, `conductor`, `desde`, `hasta` + conteo por estado |
| POST | `/api/servicios` | admin | Crear (y asignar) servicio |
| PATCH | `/api/servicios/:id` | admin | Editar / reasignar (antes de iniciar) |
| POST | `/api/servicios/:id/cancelar` | admin | Cancelar |
| GET | `/api/servicios/agenda/disponibilidad` | admin | ¿Conductor libre en ese horario? |
| POST | `/api/servicios/:id/acta/enviar` | admin | Regenerar y reenviar el acta |
| GET | `/api/servicios/mios` | conductor | Servicios del conductor (`?historial=1`) |
| POST | `/api/servicios/:id/iniciar` | conductor | Inspección de recojo + inicio |
| POST | `/api/servicios/:id/finalizar` | conductor | Inspección de entrega + fin |
| POST | `/api/servicios/:id/conformidad` | conductor | Firma y calificación del cliente |
| GET | `/api/servicios/:id` · `/:id/acta` | admin / su conductor | Detalle · acta PDF |
| POST | `/api/uploads` | todos | Subir foto (campo `archivo`) |
| GET | `/api/vehiculos/placa/:placa` | admin | Autocompletar datos por placa |

## Imágenes (Cloudflare R2)

Las fotos, firmas y actas pasan por `src/services/storage.js`:

- `STORAGE_DRIVER=local`: se guardan en `uploads/` (desarrollo).
- `STORAGE_DRIVER=r2`: se suben a Cloudflare R2 con las variables `R2_*`. El bucket necesita acceso público (URL `r2.dev` o dominio propio) en `R2_PUBLIC_BASE_URL` para que las fotos se vean en la app.

Los nombres de archivo son aleatorios de 128 bits, así que las URLs no se pueden adivinar.

## Verificar la configuración

```bash
npm run verificar
```

Comprueba la conexión a MongoDB, las credenciales del correo (sin enviar nada) y sube, lee y borra un archivo de prueba en el almacenamiento, sin mostrar claves.

## Consulta por placa

No existe una API oficial y gratuita de SUNARP: la consulta vehicular gratuita es solo en su portal web (con captcha). Los proveedores privados que ofrecen API por placa (por ejemplo Verifik o Croma) son de pago y requieren token.

Por eso el autocompletado funciona así:
1. **Historial propio (gratis):** si la placa ya tuvo un servicio, completa marca, modelo, color y cliente.
2. **Proveedor externo (opcional):** si se define `PLACA_API_URL` (con `{placa}` en la URL) y `PLACA_API_TOKEN`, lo consulta. Ajusta el mapeo de campos en `src/services/placa.js` al proveedor elegido.

## Correo

Configura `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` y `MAIL_FROM`. Sin SMTP, el acta se genera igual y el panel avisa que no se envió.
