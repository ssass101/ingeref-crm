import { Fragment, Suspense } from 'react';
import Link from 'next/link';
import { requireEquipo } from '@/lib/auth';
import { q } from '@/lib/db';
import { ETAPAS, ETAPA_LABEL, leadDe, listarBandeja, chatDe, archivosDe, estadoCharla, notasDe, eventosDe, tareasDe, otrasOportunidades, colegasDe, usuariosAsignables } from '@/lib/leads';
import { listarEmbudos, nombresDeEmbudos, datosDeLead } from '@/lib/embudos';
import { cuentasDeCharlas } from '@/lib/conexiones';
import { mensajeriaConfigurada } from '@/lib/mensajeria';
import { fmtFecha } from '@/lib/format';
import { ENVIOS } from '@/lib/archivos-tipos';
import { FormEtapa, FormNota, FormTarea, ListaTareas, FormAsignar } from '../Formularios';
import { FichaDatos, FormOportunidad } from '../Datos';
import Filtros from '../Filtros';
import Icono from '../../../Icono';
import Ayuda from '../../Ayuda';
import { AYUDA, AYUDA_ETAPA } from '@/lib/ayudas';
import Encabezado from '../../Encabezado';
import { Avatar, Canal, Etapa, Linea } from '../Pastillas';
import Bandeja from './Bandeja';
import { ConexionTablero, Buscando } from '../../Conexion';
import { estadosRespuesta } from '@/lib/alertas';
import { metaAnunciosConfigurado } from '@/lib/meta-anuncios';
import { capiDe, capiVentasActivo, EVENTO_LABEL } from '@/lib/capi-ventas';

export const dynamic = 'force-dynamic';

function textoEvento(e, nombres) {
  if (e.tipo === 'alta') return `Entró como ${ETAPA_LABEL[e.a] || e.a}${e.detalle ? ` (${e.detalle})` : ''}`;
  if (e.tipo === 'etapa') {
    const base = `${ETAPA_LABEL[e.de] || e.de || '—'} → ${ETAPA_LABEL[e.a] || e.a}`;
    return e.detalle ? `${base} (${e.detalle})` : base;
  }
  if (e.tipo === 'nota') return 'Nota agregada';
  if (e.tipo === 'linea') return `Línea de negocio: ${nombres[e.a] || e.a || 'sin definir'}`;
  return e.detalle || e.tipo;
}

// De dónde vino el lead: si fue un anuncio de Meta, campaña, conjunto y anuncio (los nombres
// los completa el panel con la API de Meta) y lo que decía el anuncio.
// Qué se le avisó a Meta de este lead (CAPI) y si la charla trae el click id del anuncio,
// que es lo que le permite a Meta atribuirlo a la campaña.
const ESTADO_CAPI = { enviado: 'enviado', pendiente: 'en cola', error: 'no se pudo enviar', previo: 'enviado antes', omitido: 'no se envía' };
function Meta({ lead, capi }) {
  if (!lead.origen_tipo && capi.eventos.length === 0) return null;
  const clid = lead.origen_tipo === 'ad'
    ? (capi.conClid ? 'Sí: Meta lo puede atribuir al anuncio.' : 'No vino: Meta intenta unirlo por el teléfono.')
    : 'No es de un anuncio.';
  return (
    <div className="card d-sec">
      <div className="d-tit"><Icono nombre="meta" size={13} />Meta (conversiones)<Ayuda tema="Meta (conversiones)" texto={AYUDA.meta} /></div>
      <dl className="origen-datos">
        <dt>Click id</dt><dd>{clid}</dd>
        {capi.eventos.map((e) => (
          <Fragment key={e.evento}>
          <dt>{EVENTO_LABEL[e.evento] || e.evento}</dt>
          <dd title={e.error || ''}>
            {ESTADO_CAPI[e.estado] || e.estado}{e.enviado_en ? ` · ${fmtFecha(e.enviado_en)}` : ''}
            {e.estado === 'pendiente' && e.error ? ` (reintentando: ${e.error.slice(0, 80)})` : ''}
            {e.estado === 'error' && e.error ? ` (${e.error.slice(0, 120)})` : ''}
          </dd>
          </Fragment>
        ))}
      </dl>
      {capi.eventos.length === 0 && (
        <p className="nota-meta" style={{ margin: '6px 0 0' }}>Al pasar a Calificado se le avisa a Meta; a Visita o reunión, también; a Ganado, con el monto cargado o confirmado por el equipo.</p>
      )}
      {!capiVentasActivo() && (
        <p className="nota-meta" style={{ margin: '6px 0 0' }}>El envío a Meta está apagado (falta META_TOKEN o CAPI_VENTAS=off).</p>
      )}
    </div>
  );
}

// Lo que el agente fue anotando de la charla ([[DATOS:...]]): tipo de instalacion,
// antiguedad, refrigerante, potencia, plazos... Las claves son libres; se muestran tal cual.
function FichaTecnica({ ficha }) {
  const filas = Object.entries(ficha || {}).filter(([, v]) => v !== null && v !== '' && typeof v !== 'object');
  if (filas.length === 0) return null;
  const etiqueta = (k) => k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  return (
    <div className="card d-sec">
      <div className="d-tit"><Icono nombre="ficha" size={13} />Ficha del agente<Ayuda tema="la ficha del agente" texto={AYUDA.ficha} /></div>
      <dl className="origen-datos">
        {filas.map(([k, v]) => (
          <Fragment key={k}><dt>{etiqueta(k)}</dt><dd>{String(v)}</dd></Fragment>
        ))}
      </dl>
    </div>
  );
}

function Origen({ lead }) {
  if (lead.origen_tipo !== 'ad') {
    return (
      <div className="card d-sec">
        <div className="d-tit"><Icono nombre="anuncio" size={13} />Origen<Ayuda tema="el origen" texto={AYUDA.origen} /></div>
        <p className="nota-meta" style={{ margin: 0 }}>Orgánico (publicación o link, no un anuncio) · {fmtFecha(lead.origen_ts)}</p>
      </div>
    );
  }
  const corto = (t, n) => (t && t.length > n ? `${t.slice(0, n)}…` : t);
  let aviso = '';
  if (!lead.origen_campana) {
    aviso = !metaAnunciosConfigurado()
      ? 'Falta conectar la cuenta de Meta para ver el nombre de la campaña.'
      : lead.origen_error ? `Meta no devolvió los nombres: ${corto(lead.origen_error, 120)}` : 'Buscando los nombres en Meta…';
  }
  return (
    <div className="card d-sec">
      <div className="d-tit"><Icono nombre="anuncio" size={13} />Origen: anuncio<Ayuda tema="el origen" texto={AYUDA.origen} /></div>
      <dl className="origen-datos">
        {lead.origen_campana && (<><dt>Campaña</dt><dd>{lead.origen_campana}</dd></>)}
        {lead.origen_conjunto && (<><dt>Conjunto</dt><dd>{lead.origen_conjunto}</dd></>)}
        {lead.origen_anuncio && (<><dt>Anuncio</dt><dd>{lead.origen_anuncio}</dd></>)}
        {!lead.origen_anuncio && lead.origen_ad_id && (<><dt>Id anuncio</dt><dd>{lead.origen_ad_id}</dd></>)}
        {lead.origen_headline && (<><dt>Título</dt><dd>{lead.origen_headline}</dd></>)}
        {lead.origen_texto && (<><dt>Texto</dt><dd title={lead.origen_texto}>{corto(lead.origen_texto, 140)}</dd></>)}
        <dt>Llegó</dt><dd>{fmtFecha(lead.origen_ts)}</dd>
      </dl>
      {lead.origen_url && (
        <p className="nota-meta" style={{ margin: '6px 0 0' }}>
          <a href={lead.origen_url} target="_blank" rel="noopener noreferrer">Ver el anuncio ↗</a>
        </p>
      )}
      {aviso && <p className="nota-meta" style={{ margin: '6px 0 0' }}>{aviso}</p>}
    </div>
  );
}

const NOMBRE_ARCHIVO = { image: 'Foto', video: 'Video', document: 'Documento' };
function Archivos({ archivos }) {
  return (
    <div className="card d-sec">
      <div className="d-tit"><Icono nombre="adjuntar" size={13} />Archivos<Ayuda tema="los archivos" texto={AYUDA.archivos} /></div>
      {archivos.length === 0 && <p className="nota-meta" style={{ margin: 0 }}>Todavía no se mandó ni se recibió ninguno.</p>}
      {[['Mandados', archivos.filter((a) => a.direccion === 'saliente')], ['Recibidos', archivos.filter((a) => a.direccion === 'entrante')]].map(([titulo, filas]) => filas.length > 0 && (
        <Fragment key={titulo}>
          <div className="archivos-tit">{titulo}</div>
          <ul className="archivos">
            {filas.map((a) => (
              <li key={a.id}>
                <Icono nombre={a.media_tipo === 'image' ? 'imagen' : a.media_tipo === 'video' ? 'video' : 'presupuesto'} size={16} />
                <div>
                  <a href={`/api/media/${a.id}`} target="_blank" rel="noopener noreferrer">{a.media_nombre || NOMBRE_ARCHIVO[a.media_tipo]}</a>
                  {a.envio_tipo && <div>{[ENVIOS[a.envio_tipo], a.envio_detalle].filter(Boolean).join(' · ')}</div>}
                  <div className="nota-meta">{a.usuario ? `${a.usuario} · ` : ''}{fmtFecha(a.ts)}</div>
                </div>
              </li>
            ))}
          </ul>
        </Fragment>
      ))}
    </div>
  );
}

// Bandeja de ventas: charlas a la izquierda, la charla con la caja para contestar en el
// medio y, al costado, la etapa del embudo, los datos y las notas del lead.
export default async function BandejaPage({ searchParams }) {
  const user = await requireEquipo();
  const sp = await searchParams;
  const filtros = {};
  const [embudos, nombres] = await Promise.all([listarEmbudos(), nombresDeEmbudos()]);
  if (nombres[sp?.linea]) filtros.linea = sp.linea;
  if (sp?.asignado) filtros.asignado = String(sp.asignado).slice(0, 10);
  if (sp?.canal) filtros.canal = String(sp.canal).slice(0, 40);
  const [filas, usuarios, cuentas] = await Promise.all([
    listarBandeja({ ...filtros, userId: user.id }),
    usuariosAsignables(),
    cuentasDeCharlas(),
  ]);
  const est = filas.length ? await estadosRespuesta(filas.map((l) => l.id)) : {};
  const lista = filas.map((l) => ({ ...l, sem: est[l.id] || null }));
  const canales = Object.entries(cuentas).map(([id, c]) => ({
    value: id,
    label: [c.canal === 'instagram' ? 'Instagram' : 'WhatsApp', c.nombre, c.numero].filter(Boolean).join(' · '),
  }));
  const pedido = Number(sp?.lead) || lista[0]?.id || null;
  const lead = pedido ? await leadDe(pedido) : null;
  const conChat = lead && lead.origen !== 'manual';

  let mensajes = [], estado = null, notas = [], eventos = [], tareas = [], otras = [], datos = [], colegas = [], archivos = [], capi = { eventos: [], conClid: false };
  if (lead) {
    if (conChat) {
      await q('UPDATE hestia.leads SET leido_hasta = now() WHERE id = $1', [lead.id]);
      [mensajes, estado, capi, archivos] = await Promise.all([chatDe(lead), estadoCharla(lead), capiDe(lead), archivosDe(lead)]);
    }
    [notas, eventos, tareas, otras, datos, colegas] = await Promise.all([
      notasDe(lead.id), eventosDe(lead.id), tareasDe(lead.id), otrasOportunidades(lead), datosDeLead(lead.id), colegasDe(lead),
    ]);
  }
  const dato = (clave) => datos.find((d) => d.clave === clave)?.valor;
  const nombre = lead ? lead.nombre || lead.telefono || 'Sin nombre' : '';

  return (
    <>
      <Encabezado icono="bandeja" titulo="Bandeja">
        Los mensajes de WhatsApp e Instagram. Elegí una charla, contestala y, en la ficha del contacto, asignala, cambiala de etapa o agendá una tarea.
      </Encabezado>
      <Filtros base="/ventas/bandeja" filtros={filtros} usuarios={usuarios} embudos={embudos} canales={canales} />
      <Suspense key={filtros.linea || ''} fallback={<Buscando />}>
        <ConexionTablero embudos={embudos} linea={filtros.linea} esAdmin={user.rol === 'admin'} />
      </Suspense>

      <div className="bandeja">
        <Bandeja
          key={`${lead?.id || 0}-${filtros.linea || ''}-${filtros.asignado || ''}-${filtros.canal || ''}`}
          listaInicial={lista.map((l) => ({ ...l, sin_leer: l.id === lead?.id ? 0 : l.sin_leer }))}
          leadId={conChat ? lead.id : null}
          cuentasIniciales={cuentas}
          cuentaId={conChat ? lead.account_id : null}
          linea={lead?.linea}
          nombre={nombre}
          mensajesIniciales={mensajes}
          estadoInicial={estado}
          etapaLabels={ETAPA_LABEL}
          lineaLabels={nombres}
          filtros={filtros}
          configurada={mensajeriaConfigurada()}
          manual={Boolean(lead && !conChat)}
        />

        {lead && (
          <aside className="bandeja-lado" aria-label="Lead">
            <div className="card d-sec">
              <div className="ficha-cab">
                <Avatar nombre={nombre} etapa={lead.etapa} grande />
                <div>
                  <h2>{nombre}</h2>
                  <Etapa etapa={lead.etapa} label={ETAPA_LABEL[lead.etapa]} />
                </div>
              </div>
              <ul className="ficha-datos">
                <li className={lead.telefono ? undefined : 'apagado'}><Icono nombre="telefono" size={14} />{lead.telefono || 'Sin teléfono'}</li>
                {(dato('empresa') || dato('cargo')) && <li><Icono nombre="edificio" size={14} />{[dato('empresa'), dato('cargo')].filter(Boolean).join(' · ')}</li>}
                {dato('zona') && <li><Icono nombre="zona" size={14} />{dato('zona')}</li>}
                <li><Linea linea={lead.linea} label={nombres[lead.linea]} /></li>
                <li><Canal canal={lead.origen === 'manual' ? 'manual' : lead.canal} size={14} conTexto /></li>
              </ul>
              <div className="d-tit"><Icono nombre="responsable" size={14} />Asignado a<Ayuda tema="la asignación" texto={AYUDA.asignado} /></div>
              <FormAsignar key={`a-${lead.id}-${lead.asignado_a || 0}`} leadId={lead.id} asignado={lead.asignado_a} usuarios={usuarios} />
              <div className="d-tit"><Icono nombre="embudo" size={14} />Etapa<Ayuda tema="la etapa" texto={`${ETAPA_LABEL[lead.etapa]}: ${AYUDA_ETAPA[lead.etapa]} ${AYUDA.etapa}`} /></div>
              <FormEtapa leadId={lead.id} etapa={lead.etapa} motivo={lead.motivo_perdida || ''} etapas={ETAPAS} montoConfirmado={datos.find((d) => d.clave === 'monto')?.fuente?.por === 'equipo'} />
              <p className="nota-meta" style={{ margin: '6px 0 0' }}>
                Desde {fmtFecha(lead.etapa_desde)}
                {lead.origen_tipo ? ` · ${lead.origen_tipo === 'ad' ? 'Anuncio' : 'Orgánico'}` : ''}
              </p>
              {!lead.vigente && (
                <p className="nota-meta" style={{ margin: '6px 0 0' }}>Es una oportunidad anterior de esta charla: los mensajes nuevos cuentan para la más reciente.</p>
              )}
            </div>

            <div className="card d-sec">
              <div className="d-tit"><Icono nombre="datos" size={13} />Datos<Ayuda tema="la sección Datos" texto={AYUDA.datos} /></div>
              <FichaDatos key={lead.id} leadId={lead.id} linea={lead.linea} campos={datos} embudos={embudos} colegas={colegas} />
            </div>

            {conChat && <Archivos archivos={archivos} />}

            <div className="card d-sec">
              <div className="d-tit"><Icono nombre="oportunidad" size={13} />Otras oportunidades<Ayuda tema="las otras oportunidades" texto={AYUDA.oportunidades} /></div>
              {otras.length > 0 && (
                <ul className="historial">
                  {otras.map((o) => (
                    <li key={o.id}>
                      <Link href={`/ventas/bandeja?lead=${o.id}`}>{o.necesidad || nombres[o.linea] || 'Sin detalle'}</Link>
                      <span className="nota-meta">{[nombres[o.linea], ETAPA_LABEL[o.etapa] || o.etapa, fmtFecha(o.creado_en).slice(0, 8)].filter(Boolean).join(' · ')}</span>
                    </li>
                  ))}
                </ul>
              )}
              <FormOportunidad key={lead.id} leadId={lead.id} embudos={embudos} />
            </div>

            <FichaTecnica ficha={lead.ficha} />

            {lead.origen_tipo && <Origen lead={lead} />}
            {conChat && <Meta lead={lead} capi={capi} />}

            <div className="card d-sec">
              <div className="d-tit"><Icono nombre="tareas" size={13} />Tareas<Ayuda tema="una tarea" texto={AYUDA.tarea} /></div>
              <FormTarea leadId={lead.id} />
              {tareas.length > 0 && <ListaTareas tareas={tareas} />}
            </div>

            <div className="card d-sec">
              <div className="d-tit"><Icono nombre="notas" size={13} />Notas<Ayuda tema="una nota" texto={AYUDA.notas} /></div>
              <FormNota leadId={lead.id} />
              {notas.length > 0 && (
                <ul className="notas">
                  {notas.map((n) => (
                    <li key={n.id}>
                      <div className="nota-meta">{n.autor || '—'} · {fmtFecha(n.ts)}</div>
                      <div className="msg-texto">{n.texto}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <details className="card d-sec">
              <summary className="d-tit"><Icono nombre="historial" size={13} />Historial<Ayuda tema="el historial" texto={AYUDA.historial} /></summary>
              <ul className="historial">
                {eventos.map((e) => (
                  <li key={e.id}>
                    <span>{textoEvento(e, nombres)}</span>
                    <span className="nota-meta">{e.autor || '—'} · {fmtFecha(e.ts)}</span>
                  </li>
                ))}
              </ul>
            </details>
          </aside>
        )}
      </div>
    </>
  );
}
