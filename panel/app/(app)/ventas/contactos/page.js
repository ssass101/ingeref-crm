import Link from 'next/link';
import { requireEquipo } from '@/lib/auth';
import { ETAPAS, ETAPA_LABEL, listarContactos, campanasConLeads, resumenPorCampana } from '@/lib/leads';
import { fmtFecha } from '@/lib/format';
import { LINEAS, LINEA_LABEL } from '@/lib/lineas';
import { estadosRespuesta } from '@/lib/alertas';
import Semaforo from '../Semaforo';
import Icono from '../../../Icono';
import Encabezado from '../../Encabezado';
import { Avatar, Etapa, Linea } from '../Pastillas';
import Ayuda from '../../Ayuda';
import { AYUDA } from '@/lib/ayudas';

export const dynamic = 'force-dynamic';

const ORIGENES = [['', 'Todos los orígenes'], ['anuncio', 'Anuncio'], ['organico', 'Orgánico'], ['manual', 'Cargado a mano']];

function Origen({ c }) {
  if (c.origen === 'manual') return <span className="dato-icono"><Icono nombre="manual" size={14} />A mano</span>;
  if (c.origen_tipo === 'ad') return <span className="dato-icono es-anuncio"><Icono nombre="anuncio" size={14} />{c.campana || 'Anuncio'}</span>;
  if (c.origen_tipo) return <span className="dato-icono es-organico"><Icono nombre="organico" size={14} />Orgánico</span>;
  return <Vacio />;
}

const Vacio = () => <span className="apagado">—</span>;
const Th = ({ icono, children }) => <th><span className="th-icono"><Icono nombre={icono} size={13} />{children}</span></th>;

// Lista de contactos: una fila por persona (las charlas del mismo teléfono se juntan).
export default async function Contactos({ searchParams }) {
  await requireEquipo();
  const sp = await searchParams;
  const filtros = { q: sp.q || '', etapa: sp.etapa || '', origen: sp.origen || '', campana: sp.campana || '', linea: sp.linea || '' };
  const [contactos, campanas, resumen] = await Promise.all([listarContactos(filtros), campanasConLeads(), resumenPorCampana()]);
  const est = contactos.length ? await estadosRespuesta(contactos.map((c) => c.id)) : {};
  const qs = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v)).toString();

  return (
    <>
      <Encabezado icono="contactos" titulo="Contactos" acciones={(
        <>
          <a href={`/api/ventas/contactos${qs ? `?${qs}` : ''}`} className="btn small" data-ayuda={AYUDA.exportar}><Icono nombre="descargar" size={14} />Exportar CSV</a>
          <Link href="/ventas/nuevo" className="btn small primary" data-ayuda={AYUDA.cargarContacto}><Icono nombre="mas" size={14} />Cargar contacto</Link>
        </>
      )}>
        Todas las personas que escribieron o cargaste a mano. Si alguien escribió más de una vez, aparece una sola vez.
      </Encabezado>

      <form className="filtros-barra" method="get">
        <label className="filtro filtro-busca"><span className="filtro-tit">Buscar</span>
          <input type="search" name="q" defaultValue={filtros.q} placeholder="Nombre, teléfono, empresa o zona" />
        </label>
        <label className="filtro"><span className="filtro-tit">Etapa</span>
        <select name="etapa" className={filtros.etapa ? 'puesto' : undefined} defaultValue={filtros.etapa}>
          <option value="">Todas las etapas</option>
          {ETAPAS.map((e) => <option key={e.key} value={e.key}>{e.label}</option>)}
        </select>
        </label>
        <label className="filtro"><span className="filtro-tit">Línea de negocio</span>
        <select name="linea" className={filtros.linea ? 'puesto' : undefined} defaultValue={filtros.linea}>
          <option value="">Todas</option>
          {LINEAS.map((l) => <option key={l} value={l}>{LINEA_LABEL[l]}</option>)}
        </select>
        </label>
        <label className="filtro"><span className="filtro-tit">Origen</span>
        <select name="origen" className={filtros.origen ? 'puesto' : undefined} defaultValue={filtros.origen}>
          {ORIGENES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
        </label>
        {campanas.length > 0 && (
          <label className="filtro"><span className="filtro-tit">Campaña</span>
          <select name="campana" className={filtros.campana ? 'puesto' : undefined} defaultValue={filtros.campana}>
            <option value="">Todas las campañas</option>
            {campanas.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          </label>
        )}
        <button><Icono nombre="filtro" size={13} />Filtrar</button>
        {qs && <Link href="/ventas/contactos" className="filtro-limpiar">Limpiar filtros</Link>}
      </form>

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="tabla-contactos">
          <thead>
            <tr>
              <Th icono="contactos">Contacto</Th>
              <Th icono="edificio">Empresa</Th>
              <Th icono="zona">Zona</Th>
              <Th icono="etiqueta">Línea de negocio</Th>
              <Th icono="embudo">Etapa<Ayuda tema="la columna Etapa" texto={AYUDA.columnaEtapa} /></Th>
              <Th icono="anuncio">Origen<Ayuda tema="la columna Origen" texto={AYUDA.origen} /></Th>
              <Th icono="reloj">Último mensaje</Th>
              <Th icono="mensaje">Respuesta<Ayuda tema="la columna Respuesta" texto={AYUDA.semaforo} /></Th>
              <Th icono="tareas">Tareas<Ayuda tema="la columna Tareas" texto={AYUDA.columnaTareas} /></Th>
            </tr>
          </thead>
          <tbody>
            {contactos.length === 0 && (
              <tr><td colSpan={9}>
                <div className="kb-vacio kb-nuevo"><Icono nombre="contactos" size={24} />{qs ? 'Nada coincide con la búsqueda. Probá con otra palabra o limpiá los filtros.' : 'Todavía no hay contactos. Aparecen solos cuando alguien escribe, o los sumás con «Cargar contacto».'}</div>
              </td></tr>
            )}
            {contactos.map((c) => (
              <tr key={c.id}>
                <td>
                  <div className="quien">
                    <Avatar nombre={c.nombre} etapa={c.etapa} canal={c.origen} />
                    <div>
                      <Link href={`/ventas/bandeja?lead=${c.id}`}>{c.nombre || 'Sin nombre'}</Link>
                      {c.charlas > 1 && <span className="nota-meta"> · {c.charlas} charlas</span>}
                      <div className="nota-meta">{c.telefono || 'Sin teléfono'}</div>
                    </div>
                  </div>
                </td>
                <td>{c.empresa || <Vacio />}</td>
                <td>{c.ciudad || <Vacio />}</td>
                <td><Linea linea={c.linea} label={LINEA_LABEL[c.linea]} /></td>
                <td><Etapa etapa={c.etapa} label={ETAPA_LABEL[c.etapa]} /></td>
                <td title={[c.conjunto && `Conjunto: ${c.conjunto}`, c.anuncio && `Anuncio: ${c.anuncio}`].filter(Boolean).join('\n') || undefined}><Origen c={c} /></td>
                <td style={{ whiteSpace: 'nowrap' }}>{fmtFecha(c.ultimo_contacto)}</td>
                <td>{est[c.id]?.color ? <Semaforo s={est[c.id]} corto /> : est[c.id]?.primerContacto ? <span className="nota-meta">Contactado {fmtFecha(est[c.id].primerContacto)}</span> : <Vacio />}</td>
                <td>{c.tareas > 0 ? <span className="dato-icono es-tarea"><Icono nombre="tareas" size={14} />{c.tareas}</span> : <Vacio />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="sub" style={{ fontSize: 12, marginTop: 8 }}>{contactos.length} {contactos.length === 1 ? 'contacto' : 'contactos'}.</p>

      {resumen.length > 0 && (
        <>
          <h2 className="bloque con-icono" style={{ marginTop: 24 }}><Icono nombre="anuncio" size={17} />Por campaña <span>últimos 90 días · cuántos leads trajo cada una y hasta dónde llegaron</span><Ayuda tema="el resumen por campaña" texto={AYUDA.campanas} /></h2>
          <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
            <table className="resumen-campanas">
              <thead>
                <tr>
                  <th>Origen</th>
                  {[['nuevo', 'Leads'], ['calificado', 'Calificados'], ['visita', 'Visita o reunión'], ['presupuesto', 'Presupuesto'], ['ganado', 'Ganados']].map(([k, t]) => (
                    <th key={k} className="n"><span className={`kb-tit kb-${k}`}><Icono nombre={k} size={13} />{t}</span></th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {resumen.map((r) => (
                  <tr key={r.campana}>
                    <td>
                      {r.es_anuncio && r.campana !== 'Anuncio sin nombre'
                        ? <Link href={`/ventas/contactos?campana=${encodeURIComponent(r.campana)}`}>{r.campana}</Link>
                        : r.campana}
                    </td>
                    <td className="n">{r.leads}</td>
                    <td className="n">{r.calificados}{r.leads ? <span className="nota-meta"> · {Math.round((100 * r.calificados) / r.leads)}%</span> : null}</td>
                    <td className="n">{r.visitas}</td>
                    <td className="n">{r.presupuestos}</td>
                    <td className="n">{r.ganados}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="sub" style={{ fontSize: 12, marginTop: 8 }}>
            Cuenta un lead como Calificado, Visita, etc. si llegó a esa etapa aunque después haya avanzado o se haya perdido. Cada charla es un lead.
          </p>
        </>
      )}
    </>
  );
}
