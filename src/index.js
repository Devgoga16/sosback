import { config } from './config.js';
import { connectDb } from './db.js';
import { crearApp } from './app.js';

await connectDb();
crearApp().listen(config.port, () => {
  console.log(`API de SOS Conductores en http://localhost:${config.port}`);
});
