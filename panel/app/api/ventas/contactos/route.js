import { getUser, falta2fa } from '@/lib/auth';
import { nombresDeEmbudos, camposEnUso } from '@/lib/embudos';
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
  const filtros = Object.fromEntries(['q', 'etapa', 'origen', 'campana', 'linea', 'dato'].map((k) => [k, sp.get(k) || '']));
  const [filas, nombres, campos] = await Promise.all([listarContactos({ ...filtros, user }), nombresDeEmbudos(), camposEnUso(user)]);
  // Una columna por dato prendido en algún embudo, incluidos los campos propios.
  const cab = [...campos.map((c) => c.nombre), 'Línea de negocio', 'Etapa', 'Origen', 'Campaña', 'Conjunto', 'Anuncio', 'Id anuncio', 'Alta', 'Último contacto', 'Oportunidades', 'Tareas pendientes'].map(celda);
  const valor = (c, campo) => (campo.clave === 'nombre' ? c.nombre : campo.clave === 'empresa' ? c.empresa
    : campo.tipo === 'numero' ? (c.datos[campo.clave] || '').replace('.', ',') : c.datos[campo.clave]);
  const lineas = filas.map((c) => [
    ...campos.map((campo) => valor(c, campo)), nombres[c.linea] || '', ETAPA_LABEL[c.etapa] || c.etapa,
    c.origen === 'manual' ? 'A mano' : c.origen_tipo === 'ad' ? 'Anuncio' : c.origen_tipo ? 'Orgánico' : '',
    c.campana, c.conjunto, c.anuncio, c.ad_id,
    fecha(c.creado_en), fecha(c.ultimo_contacto), c.oportunidades, c.tareas,
  ].map(celda).join(';'));
  const csv = '﻿' + [cab.join(';'), ...lineas].join('\r\n');
  const dia = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="contactos-ingeref-${dia}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
