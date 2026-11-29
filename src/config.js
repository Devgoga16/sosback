// Configuración leída de variables de entorno (.env)
const env = process.env;

export const config = {
  port: Number(env.PORT || 4000),
  mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/sos',
  jwtSecret: env.JWT_SECRET || 'dev-secret-cambiar',
  jwtExpiresIn: env.JWT_EXPIRES_IN || '7d',
  corsOrigin: (env.CORS_ORIGIN || 'http://localhost:5173').split(',').map((s) => s.trim()),
  publicUrl: (env.PUBLIC_URL || `http://localhost:${env.PORT || 4000}`).replace(/\/$/, ''),
  storageDriver: env.STORAGE_DRIVER || 'local',
  uploadDir: env.UPLOAD_DIR || 'uploads',
  r2: {
    accountId: env.R2_ACCOUNT_ID || '',
    accessKeyId: env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: env.R2_SECRET_ACCESS_KEY || '',
    bucket: env.R2_BUCKET || '',
    publicBaseUrl: (env.R2_PUBLIC_BASE_URL || '').replace(/\/$/, ''),
  },
  smtp: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT || 587),
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || 'SOS Conductores <no-responder@sosconductores.com>',
  },
  placaApi: {
    url: env.PLACA_API_URL || '',
    token: env.PLACA_API_TOKEN || '',
  },
};

if (!env.JWT_SECRET && env.NODE_ENV === 'production') {
  throw new Error('JWT_SECRET es obligatorio en producción');
}
