import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireEquipo } from '@/lib/auth';
import { ETAPAS, ETAPA_LABEL, colegasDe, leadDe, resumenDePersona } from '@/lib/leads';
import { datosDeLead, embudosDe, nombresDeEmbudos } from '@/lib/embudos';
import { archivosDePersona, historialDe, oportunidadesDe, parecidosA, unidosA } from '@/lib/contactos';
import { ENVIOS } from '@/lib/archivos-tipos';
import { diaKey } from '@/lib/format';
import Icono from '../../../../Icono';
import { Avatar, Etapa } from '../../Pastillas';
import { FormEtapa } from '../../Formularios';
import { FichaDatos, FormOportunidad } from '../../Datos';
import Historial from './Historial';
import Pestanas from './Pestanas';
import ProximoPaso from './ProximoPaso';
import Repetidos from './Repetidos';

export const dynamic = 'force-dynamic';

const FILTROS = ['q', 'etapa', 'origen', 'campana', 'linea', 'dato'];
const NOMBRE_ARCHIVO = { image: 'Foto', video: 'Video', document: 'Documento' };
const ICONO_ARCHIVO = { image: 'imagen', video: 'video', document: 'presupuesto' };

// "lunes 28/12". Mediodía en Argentina, para que el día no se corra por la zona horaria.
const semana = new Intl.DateTimeFormat('es-AR', { weekday: 'long', timeZone: 'America/Argentina/Buenos_Aires' });
const diaTarea = (vence, dia) => `${semana.format(new Date(`${vence}T12:00:00-03:00`))} ${dia}`;

// "24/12", o "24/12/25" si no es de este año.
function diaCorto(ts) {
  const [a, m, d] = diaKey(ts).split('-');
  return a === diaKey(new Date()).slice(0, 4) ? `${d}/${m}` : `${d}/${m}/${a.slice(2)}`;
}
const pesos = (n) => `$ ${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`;

function llegoPor(lead) {
  if (lead.origen === 'manual') return 'lo cargó el equipo a mano';
  if (lead.origen_tipo === 'ad') return `el anuncio ${lead.origen_campana || lead.origen_headline || 'de Meta'}`;
  if (lead.origen_tipo) return 'una publicación o un link, sin anuncio';
  return null;
}

// Ficha completa de una persona. El id es el de una de sus oportunidades: la etapa y los datos del
// pedido son de esa; el historial, los archivos y el próximo paso juntan todas.
export default async function FichaContacto({ params, searchParams }) {
  const user = await requireEquipo();
  const lead = await leadDe(user, (await params).id);
  if (!lead) notFound();
  const sp = await searchParams;
  const qs = new URLSearchParams(FILTROS.filter((k) => typeof sp[k] === 'string' && sp[k]).map((k) => [k, sp[k]])).toString();
  const nombres = await nombresDeEmbudos();
  const [datos, embudos, colegas, { tarea }, historial, archivos, oportunidades, parecidos, unidos] = await Promise.all([
    datosDeLead(lead.id), embudosDe(user), colegasDe(lead), resumenDePersona(lead), historialDe(lead, nombres),
    archivosDePersona(lead), oportunidadesDe(lead), parecidosA(lead), unidosA(lead),
  ]);
  const dato = (clave) => datos.find((d) => d.clave === clave)?.valor;
  const nombre = lead.nombre || lead.telefono || 'Sin nombre';
  const origen = llegoPor(lead);

  return (
    <div className="fc">
      <Link href={`/ventas/contactos${qs ? `?${qs}` : ''}`} className="fc-volver"><Icono nombre="volver" size={15} />Contactos</Link>

      <header className="fc-cab">
        <Avatar nombre={nombre} etapa={lead.etapa} grande />
        <div className="fc-quien">
          <h1>{nombre}</h1>
          <p>{[dato('empresa'), dato('zona')].filter(Boolean).join(', ') || lead.telefono || 'Todavía sin empresa ni zona'}</p>
        </div>
        <div className="fc-acciones">
          <div className={`fc-etapa kb-${lead.etapa}`}>
            <FormEtapa key={`${lead.id}-${lead.etapa}`} leadId={lead.id} etapa={lead.etapa} motivo={lead.motivo_perdida || ''} etapas={ETAPAS} montoConfirmado={datos.find((d) => d.clave === 'monto')?.fuente?.por === 'equipo'} discreto />
          </div>
          <Link href={`/ventas/bandeja?lead=${lead.id}`} className="btn"><Icono nombre="mensaje" size={15} />{lead.origen === 'manual' ? 'Abrir en la bandeja' : 'Abrir chat'}</Link>
        </div>
      </header>

      <ProximoPaso
        key={tarea?.id || 0}
        leadId={lead.id}
        tarea={tarea && {
          id: tarea.id, texto: tarea.texto, vencida: tarea.vencida, responsable: tarea.responsable,
          dia: tarea.hoy ? 'hoy' : diaTarea(tarea.vence, tarea.dia),
        }}
      />

      <Pestanas
        nombres={{ historial: 'Historial', datos: 'Datos', archivos: 'Archivos', oportunidades: 'Oportunidades' }}
        historial={<Historial key={lead.id} leadId={lead.id} filas={historial.map((h) => ({ ...h, dia: diaCorto(h.ts) }))} />}
        datos={(
          <>
            <div className="fc-datos">
              <FichaDatos key={lead.id} leadId={lead.id} linea={lead.linea} campos={datos} embudos={embudos} colegas={colegas} verColega="/ventas/contactos/" />
            </div>
            {origen && <p className="fc-meta">Llegó por: {origen}.</p>}
            <Repetidos key={`r-${lead.id}`} leadId={lead.id} parecidos={parecidos} unidos={unidos} />
          </>
        )}
        archivos={archivos.length === 0 ? <p className="fc-meta">Todavía no se mandó ni se recibió ninguno.</p> : (
          <ul className="fc-lista">
            {archivos.map((a) => {
              const mandado = a.direccion === 'saliente';
              return (
                <li key={a.id}>
                  <Icono nombre={ICONO_ARCHIVO[a.media_tipo]} size={18} />
                  <div>
                    <a href={`/api/media/${a.id}`} target="_blank" rel="noopener noreferrer">{a.media_nombre || NOMBRE_ARCHIVO[a.media_tipo]}</a>
                    {a.envio_tipo && <div className="fc-meta">{[ENVIOS[a.envio_tipo], a.envio_detalle].filter(Boolean).join(', ')}</div>}
                  </div>
                  <span className="fc-meta">{mandado ? 'Mandado' : 'Recibido'} el {diaCorto(a.ts)}</span>
                </li>
              );
            })}
          </ul>
        )}
        oportunidades={(
          <>
            <ul className="fc-lista">
              {oportunidades.map((o) => (
                <li key={o.id}>
                  <div>
                    {o.id === lead.id
                      ? <strong>{o.necesidad || 'Sin detalle'}</strong>
                      : <Link href={`/ventas/contactos/${o.id}${qs ? `?${qs}` : ''}`}>{o.necesidad || 'Sin detalle'}</Link>}
                    <div className="fc-meta">
                      {[nombres[o.linea] || 'Línea sin definir', o.monto ? pesos(o.monto) : 'sin monto', o.responsable || 'sin responsable'].join(', ')}
                      {oportunidades.length > 1 && o.id === lead.id && '. Es la que estás viendo'}
                    </div>
                  </div>
                  <Etapa etapa={o.etapa} label={ETAPA_LABEL[o.etapa]} />
                </li>
              ))}
            </ul>
            <FormOportunidad key={`o-${lead.id}`} leadId={lead.id} embudos={embudos} />
          </>
        )}
      />
    </div>
  );
}
