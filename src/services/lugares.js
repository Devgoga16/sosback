// Búsqueda de direcciones para el formulario del servicio.
// - Con GOOGLE_MAPS_API_KEY: Google Places API (New), lo más preciso en Perú.
// - Sin clave: Photon (OpenStreetMap), gratis y sin registro, menos preciso.
const KEY = process.env.GOOGLE_MAPS_API_KEY || '';
const LIMA = { lat: -12.0464, lng: -77.0428 };

export const proveedorLugares = () => (KEY ? 'google' : 'osm');

export async function buscarLugares(q, sesion) {
  const texto = String(q || '').trim();
  if (texto.length < 3) return [];
  return KEY ? buscarGoogle(texto, sesion) : buscarPhoton(texto);
}

export async function detalleLugar(id, sesion) {
  if (!KEY) return null; // Photon ya devuelve coordenadas en la búsqueda
  const url = `https://places.googleapis.com/v1/places/${encodeURIComponent(id)}?languageCode=es${sesion ? `&sessionToken=${encodeURIComponent(sesion)}` : ''}`;
  const r = await fetch(url, { headers: { 'X-Goog-Api-Key': KEY, 'X-Goog-FieldMask': 'id,formattedAddress,location,displayName' } });
  if (!r.ok) throw new Error(`Google Places ${r.status}`);
  const d = await r.json();
  return {
    id: d.id,
    direccion: limpiar(d.formattedAddress || d.displayName?.text || ''),
    lat: d.location?.latitude,
    lng: d.location?.longitude,
  };
}

async function buscarGoogle(input, sesion) {
  const r = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY },
    body: JSON.stringify({
      input,
      languageCode: 'es',
      regionCode: 'pe',
      includedRegionCodes: ['pe'],
      locationBias: { circle: { center: { latitude: LIMA.lat, longitude: LIMA.lng }, radius: 50000 } },
      ...(sesion ? { sessionToken: sesion } : {}),
    }),
  });
  if (!r.ok) throw new Error(`Google Places ${r.status}`);
  const d = await r.json();
  return (d.suggestions || []).filter((s) => s.placePrediction).slice(0, 6).map(({ placePrediction: p }) => ({
    id: p.placeId,
    principal: p.structuredFormat?.mainText?.text || p.text?.text,
    secundario: limpiar(p.structuredFormat?.secondaryText?.text || ''),
  }));
}

async function buscarPhoton(q) {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lat=${LIMA.lat}&lon=${LIMA.lng}&bbox=-77.4,-12.6,-76.6,-11.6`;
  const r = await fetch(url, { headers: { 'User-Agent': 'SOSConductores/1.0' } });
  if (!r.ok) throw new Error(`Photon ${r.status}`);
  const d = await r.json();
  return (d.features || []).map((f) => {
    const p = f.properties || {};
    const calle = [p.street, p.housenumber].filter(Boolean).join(' ');
    const principal = p.name || calle || p.district || p.city;
    const secundario = [...new Set([p.name && calle ? calle : null, p.district || p.locality, p.city].filter(Boolean))]
      .filter((x) => x !== principal).join(', ');
    return {
      id: `osm:${p.osm_type}${p.osm_id}`,
      principal,
      secundario,
      direccion: [principal, secundario].filter(Boolean).join(', '),
      lat: f.geometry?.coordinates?.[1],
      lng: f.geometry?.coordinates?.[0],
    };
  }).filter((x) => x.principal);
}

const limpiar = (s) => s.replace(/,?\s*Perú$/i, '').replace(/\s+\d{5}(?=,|$)/, '');
