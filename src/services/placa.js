// Autocompletar datos del vehículo a partir de la placa.
// 1) Primero busca en los vehículos ya atendidos por SOS (gratis, sin límites).
// 2) Si hay un proveedor externo configurado (PLACA_API_URL + PLACA_API_TOKEN), lo consulta.
//    No existe una API oficial gratuita de SUNARP; los proveedores privados son de pago.
import { config } from '../config.js';
import { Vehiculo, normalizarPlaca } from '../models/Vehiculo.js';

export async function buscarPorPlaca(placaRaw) {
  const placa = normalizarPlaca(placaRaw);
  if (placa.length < 5) return null;

  const local = await Vehiculo.findOne({ placa }).lean();
  if (local) {
    return {
      fuente: 'historial',
      placa,
      marca: local.marca,
      modelo: local.modelo,
      color: local.color,
      cliente: local.ultimoCliente,
    };
  }

  if (config.placaApi.url && config.placaApi.token) {
    try {
      const url = config.placaApi.url.replace('{placa}', encodeURIComponent(placa));
      const res = await fetch(url, { headers: { Authorization: `Bearer ${config.placaApi.token}` } });
      if (res.ok) {
        const data = await res.json();
        // Ajustar este mapeo al formato del proveedor elegido
        const d = data.data || data;
        return {
          fuente: 'proveedor',
          placa,
          marca: d.marca || d.brand || '',
          modelo: d.modelo || d.model || '',
          color: d.color || '',
        };
      }
    } catch (err) {
      console.warn('[placa] error consultando proveedor externo:', err.message);
    }
  }
  return null;
}

// Guarda o actualiza el vehículo para autocompletar en el próximo servicio
export async function recordarVehiculo(vehiculo, cliente) {
  const placa = normalizarPlaca(vehiculo.placa);
  if (!placa) return;
  await Vehiculo.updateOne(
    { placa },
    {
      $set: {
        placa,
        marca: vehiculo.marca || '',
        modelo: vehiculo.modelo || '',
        color: vehiculo.color || '',
        ultimoCliente: { nombre: cliente?.nombre || '', correo: cliente?.correo || '', telefono: cliente?.telefono || '' },
      },
    },
    { upsert: true },
  );
}
