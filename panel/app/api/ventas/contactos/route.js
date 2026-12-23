import { getUser, falta2fa } from '@/lib/auth';
import { LINEA_LABEL } from '@/lib/lineas';
import { ETAPA_LABEL, listarContactos } from '@/lib/leads';

export const dynamic = 'force-dynamic';

// Exporta la lista de contactos (con los mismos filtros de la pantalla) como CSV para Excel.
const celda = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // que Excel no lo tome como formula
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const fecha = (d) => (d ? new Date(d).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) : '');

export async function GET(req) {
  const user = await getUser();
  if (!user || falta2fa(user)) {
    return new Response('Sin acceso', { status: 401 });
  }
  const sp = new URL(req.url).searchParams;
  const filas = await listarContactos({ q: sp.get('q') || '', etapa: sp.get('etapa') || '', origen: sp.get('origen') || '', campana: sp.get('campana') || '', linea: sp.get('linea') || '' });
  const cab = ['Nombre', 'Teléfono', 'Empresa', 'Zona', 'Línea de negocio', 'Etapa', 'Origen', 'Campaña', 'Conjunto', 'Anuncio', 'Id anuncio', 'Alta', 'Último contacto', 'Charlas', 'Tareas pendientes'];
  const lineas = filas.map((c) => [
    c.nombre, c.telefono, c.empresa, c.ciudad, LINEA_LABEL[c.linea] || '', ETAPA_LABEL[c.etapa] || c.etapa,
    c.origen === 'manual' ? 'A mano' : c.origen_tipo === 'ad' ? 'Anuncio' : c.origen_tipo ? 'Orgánico' : '',
    c.campana, c.conjunto, c.anuncio, c.ad_id,
    fecha(c.creado_en), fecha(c.ultimo_contacto), c.charlas, c.tareas,
  ].map(celda).join(';'));
  const csv = '﻿' + [cab.join(';'), ...lineas].join('\r\n');
  const dia = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="contactos-hestia-${dia}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
