import Link from 'next/link';
import { requireEquipo } from '@/lib/auth';
import { ETAPAS, ETAPA_LABEL, listarContactos, campanasConLeads, resumenPorCampana } from '@/lib/leads';
import { fmtFecha } from '@/lib/format';
import { listarEmbudos, nombresDeEmbudos, camposEnUso } from '@/lib/embudos';
import { estadosRespuesta } from '@/lib/alertas';
import Semaforo from '../Semaforo';
import Icono from '../../../Icono';
import Ayuda from '../../Ayuda';
import { AYUDA, AYUDA_ETAPA } from '@/lib/ayudas';

export const dynamic = 'force-dynamic';

const ORIGENES = [['', 'Todos los orígenes'], ['anuncio', 'Anuncio'], ['organico', 'Orgánico'], ['manual', 'Cargado a mano']];

function origenDe(c) {
  if (c.origen === 'manual') return 'A mano';
  if (c.origen_tipo === 'ad') return c.campana ? `Anuncio · ${c.campana}` : 'Anuncio';
  if (c.origen_tipo) return 'Orgánico';
  return '—';
}

// Lista de contactos: una fila por persona (las oportunidades del mismo contacto o teléfono se juntan).
export default async function Contactos({ searchParams }) {
  await requireEquipo();
  const sp = await searchParams;
  const filtros = { q: sp.q || '', etapa: sp.etapa || '', origen: sp.origen || '', campana: sp.campana || '', linea: sp.linea || '', dato: sp.dato || '' };
  const [contactos, campanas, resumen, embudos, nombres, campos] = await Promise.all([
    listarContactos(filtros), campanasConLeads(), resumenPorCampana(), listarEmbudos(), nombresDeEmbudos(), camposEnUso(),
  ]);
  const listas = campos.filter((c) => c.tipo === 'lista');
  const usa = (clave) => campos.some((c) => c.clave === clave);
  const est = contactos.length ? await estadosRespuesta(contactos.map((c) => c.id)) : {};
  const qs = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v)).toString();

  return (
    <>
      <div className="spread">
        <div>
          <h1>Contactos</h1>
          <p className="sub">Todas las personas que escribieron o cargaste a mano. Cada una aparece una sola vez, aunque tenga más de una oportunidad.</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <a href={`/api/ventas/contactos${qs ? `?${qs}` : ''}`} className="btn small" data-ayuda={AYUDA.exportar}><Icono nombre="descargar" size={14} />Exportar CSV</a>
          <Link href="/ventas/nuevo" className="btn small primary" data-ayuda={AYUDA.cargarContacto}><Icono nombre="mas" size={14} />Cargar contacto</Link>
        </div>
      </div>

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
          {embudos.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
        </select>
        </label>
        {listas.length > 0 && (
          <label className="filtro"><span className="filtro-tit">Dato</span>
          <select name="dato" className={filtros.dato ? 'puesto' : undefined} defaultValue={filtros.dato}>
            <option value="">Todos</option>
            {listas.map((c) => (
              <optgroup key={c.clave} label={c.nombre}>
                {c.opciones.map((o) => <option key={o} value={`${c.clave}:${o}`}>{o}</option>)}
              </optgroup>
            ))}
          </select>
          </label>
        )}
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
        <button>Filtrar</button>
        {qs && <Link href="/ventas/contactos" className="filtro-limpiar">Limpiar filtros</Link>}
      </form>

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>Nombre</th><th>Teléfono</th>{usa('empresa') && <th>Empresa</th>}{usa('zona') && <th>Zona</th>}<th>Línea de negocio</th><th>Etapa</th><th>Origen</th><th>Último mensaje</th><th>Respuesta<Ayuda tema="la columna Respuesta" texto={AYUDA.semaforo} /></th><th>Tareas</th>
            </tr>
          </thead>
          <tbody>
            {contactos.length === 0 && (
              <tr><td colSpan={10} className="empty">{qs ? 'Nada coincide con la búsqueda.' : 'Todavía no hay contactos.'}</td></tr>
            )}
            {contactos.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link href={`/ventas/bandeja?lead=${c.id}`}>{c.nombre || 'Sin nombre'}</Link>
                  {c.oportunidades > 1 && <span className="nota-meta"> · {c.oportunidades} oportunidades</span>}
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>{c.telefono || '—'}</td>
                {usa('empresa') && <td>{c.empresa || '—'}</td>}
                {usa('zona') && <td>{c.ciudad || '—'}</td>}
                <td>{nombres[c.linea] || '—'}</td>
                <td><span className="badge" data-ayuda={AYUDA_ETAPA[c.etapa]}>{ETAPA_LABEL[c.etapa] || c.etapa}</span></td>
                <td title={[c.conjunto && `Conjunto: ${c.conjunto}`, c.anuncio && `Anuncio: ${c.anuncio}`].filter(Boolean).join('\n') || undefined}>{origenDe(c)}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{fmtFecha(c.ultimo_contacto)}</td>
                <td>{est[c.id]?.color ? <Semaforo s={est[c.id]} corto /> : est[c.id]?.primerContacto ? <span className="nota-meta">Contactado {fmtFecha(est[c.id].primerContacto)}</span> : ''}</td>
                <td>{c.tareas > 0 ? c.tareas : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="sub" style={{ fontSize: 12, marginTop: 8 }}>{contactos.length} {contactos.length === 1 ? 'contacto' : 'contactos'}.</p>

      {resumen.length > 0 && (
        <>
          <h2 className="bloque" style={{ marginTop: 24 }}>Por campaña <span>últimos 90 días · cuántos leads trajo cada una y hasta dónde llegaron</span><Ayuda tema="el resumen por campaña" texto={AYUDA.campanas} /></h2>
          <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
            <table className="resumen-campanas">
              <thead>
                <tr><th>Origen</th><th className="n">Leads</th><th className="n">Calificados</th><th className="n">Visita o reunión</th><th className="n">Presupuesto</th><th className="n">Ganados</th></tr>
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
            Cuenta un lead como Calificado, Visita, etc. si llegó a esa etapa aunque después haya avanzado o se haya perdido. Cada oportunidad es un lead.
          </p>
        </>
      )}
    </>
  );
}
