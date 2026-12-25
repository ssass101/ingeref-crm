import { Suspense } from 'react';
import Link from 'next/link';
import { requireEquipo } from '@/lib/auth';
import { ETAPAS, ETAPA_LABEL, listarContactos, campanasConLeads, resumenPorCampana } from '@/lib/leads';
import { fmtFecha } from '@/lib/format';
import { embudosDe, nombresDeEmbudos, camposEnUso } from '@/lib/embudos';
import { estadosRespuesta } from '@/lib/alertas';
import Semaforo from '../Semaforo';
import Icono from '../../../Icono';
import FormFiltros from './FormFiltros';
import PanelLado from './PanelLado';
import Resumen from './Resumen';
import Encabezado from '../../Encabezado';
import { Avatar, Etapa, Linea } from '../Pastillas';
import Ayuda from '../../Ayuda';
import { AYUDA } from '@/lib/ayudas';

export const dynamic = 'force-dynamic';

const ORIGENES = [['', 'Todos'], ['anuncio', 'Anuncio'], ['organico', 'Orgánico'], ['manual', 'Cargado a mano']];

function Origen({ c }) {
  if (c.origen === 'manual') return <span className="dato-icono"><Icono nombre="manual" size={14} />A mano</span>;
  if (c.origen_tipo === 'ad') return <span className="dato-icono es-anuncio"><Icono nombre="anuncio" size={14} />{c.campana || 'Anuncio'}</span>;
  if (c.origen_tipo) return <span className="dato-icono es-organico"><Icono nombre="organico" size={14} />Orgánico</span>;
  return <Vacio />;
}

const Vacio = () => <span className="apagado">—</span>;
const Th = ({ icono, children }) => <th><span className="th-icono"><Icono nombre={icono} size={13} />{children}</span></th>;

// Lista de contactos: una fila por persona (las oportunidades del mismo contacto o teléfono se juntan).
export default async function Contactos({ searchParams }) {
  const user = await requireEquipo();
  const sp = await searchParams;
  const filtros = { q: sp.q || '', etapa: sp.etapa || '', origen: sp.origen || '', campana: sp.campana || '', linea: sp.linea || '', dato: sp.dato || '' };
  const [contactos, campanas, resumen, embudos, nombres, campos] = await Promise.all([
    listarContactos({ ...filtros, user }), campanasConLeads(user), resumenPorCampana({ user }), embudosDe(user), nombresDeEmbudos(), camposEnUso(user),
  ]);
  const listas = campos.filter((c) => c.tipo === 'lista');
  const usa = (clave) => campos.some((c) => c.clave === clave);
  const est = contactos.length ? await estadosRespuesta(contactos.map((c) => c.id)) : {};
  const qs = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v)).toString();
  // El contacto abierto en el panel del costado viaja en la dirección: Atrás lo cierra.
  const ver = Number(sp.ver) > 0 ? Number(sp.ver) : null;
  const lista = `/ventas/contactos${qs ? `?${qs}` : ''}`;
  const verHref = (id) => `/ventas/contactos?${qs ? `${qs}&` : ''}ver=${id}`;

  return (
    <>
      <Encabezado icono="contactos" titulo="Contactos" acciones={(
        <>
          <a href={`/api/ventas/contactos${qs ? `?${qs}` : ''}`} className="btn small" data-ayuda={AYUDA.exportar}><Icono nombre="descargar" size={14} />Exportar CSV</a>
          <Link href="/ventas/nuevo" className="btn small primary" data-ayuda={AYUDA.cargarContacto}><Icono nombre="mas" size={14} />Cargar contacto</Link>
        </>
      )}>
        Todas las personas que escribieron o cargaste a mano. Tocá un nombre para ver su resumen sin salir de la lista.
      </Encabezado>

      <FormFiltros key={qs}>
        <label className="filtro filtro-principal"><span className="filtro-tit"><Icono nombre={filtros.linea || 'etiqueta'} size={14} />Línea de negocio</span>
        <select name="linea" className={filtros.linea ? 'puesto' : undefined} defaultValue={filtros.linea}>
          <option value="">Todas</option>
          {embudos.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
        </select>
        </label>
        <label className="filtro"><span className="filtro-tit">Etapa</span>
        <select name="etapa" className={filtros.etapa ? 'puesto' : undefined} defaultValue={filtros.etapa}>
          <option value="">Todas</option>
          {ETAPAS.map((e) => <option key={e.key} value={e.key}>{e.label}</option>)}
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
            <option value="">Todas</option>
            {campanas.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          </label>
        )}
        {qs && <Link href="/ventas/contactos" className="filtro-limpiar">Limpiar filtros</Link>}
        <div className="filtro-busca">
          <label className="filtro"><span className="filtro-tit">Buscar</span>
            <input type="search" name="q" defaultValue={filtros.q} placeholder="Nombre, teléfono, empresa o zona" />
          </label>
          <button>Buscar</button>
        </div>
      </FormFiltros>

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="tabla-contactos">
          <thead>
            <tr>
              <Th icono="contactos">Contacto</Th>
              {usa('empresa') && <Th icono="edificio">Empresa</Th>}
              {usa('zona') && <Th icono="zona">Zona</Th>}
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
              <tr key={c.id} className={c.id === ver ? 'abierto' : undefined}>
                <td>
                  <div className="quien">
                    <Avatar nombre={c.nombre} etapa={c.etapa} canal={c.origen} />
                    <div>
                      <Link id={`contacto-${c.id}`} href={verHref(c.id)} scroll={false}>{c.nombre || 'Sin nombre'}</Link>
                      {c.oportunidades > 1 && <span className="nota-meta"> · {c.oportunidades} oportunidades</span>}
                      <div className="nota-meta">{c.telefono || 'Sin teléfono'}</div>
                    </div>
                  </div>
                </td>
                {usa('empresa') && <td>{c.empresa || <Vacio />}</td>}
                {usa('zona') && <td>{c.ciudad || <Vacio />}</td>}
                <td><Linea linea={c.linea} label={nombres[c.linea]} /></td>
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
            Cuenta un lead como Calificado, Visita, etc. si llegó a esa etapa aunque después haya avanzado o se haya perdido. Cada oportunidad es un lead.
          </p>
        </>
      )}

      {ver && (
        <PanelLado contacto={ver} cerrarHref={lista}>
          <Suspense key={ver} fallback={<p className="nota-meta" role="status">Buscando el contacto…</p>}>
            <Resumen user={user} id={ver} nombres={nombres} qs={qs} />
          </Suspense>
        </PanelLado>
      )}
    </>
  );
}
