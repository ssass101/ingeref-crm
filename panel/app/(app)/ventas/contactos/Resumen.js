import Link from 'next/link';
import { ETAPAS, ETAPA_LABEL, leadDe, otrasOportunidades, resumenDePersona, textoEvento, usuariosAsignables } from '@/lib/leads';
import { datosDeLead } from '@/lib/embudos';
import { fmtFecha } from '@/lib/format';
import { AYUDA, AYUDA_ETAPA } from '@/lib/ayudas';
import Icono from '../../../Icono';
import Ayuda from '../../Ayuda';
import { Avatar } from '../Pastillas';
import { FormAsignar, FormEtapa } from '../Formularios';
import { DatosResumen } from '../Datos';

const LLEGO = { manual: 'Cargado a mano', instagram: 'Escribió por Instagram', whatsapp: 'Escribió por WhatsApp' };

// Resumen de una persona para mirarla sin salir de la lista: quién es, en qué está, qué sigue
// y lo último que pasó. La etapa y el responsable son los de su oportunidad más reciente.
export default async function Resumen({ id, nombres }) {
  const lead = await leadDe(id);
  if (!lead) return <p className="nota-meta">Ese contacto ya no existe.</p>;
  const [datos, usuarios, otras, { tarea, eventos }] = await Promise.all([
    datosDeLead(lead.id), usuariosAsignables(), otrasOportunidades(lead), resumenDePersona(lead),
  ]);
  const dato = (clave) => datos.find((d) => d.clave === clave)?.valor;
  const nombre = lead.nombre || lead.telefono || 'Sin nombre';
  const manual = lead.origen === 'manual';
  const quien = [dato('cargo'), dato('empresa')].filter(Boolean).join(' en ') || LLEGO[manual ? 'manual' : lead.canal] || LLEGO.whatsapp;

  return (
    <>
      <div className="ficha-cab">
        <Avatar nombre={nombre} etapa={lead.etapa} grande />
        <div>
          <h2>{nombre}</h2>
          <div className="pc-quien">{quien}</div>
        </div>
      </div>

      <Link href={`/ventas/bandeja?lead=${lead.id}`} className="btn primary"><Icono nombre="mensaje" size={14} />{manual ? 'Abrir en la bandeja' : 'Abrir chat'}</Link>

      <div>
        <div className="pc-dos">
          <div>
            <div className="dt-sub"><Icono nombre="embudo" size={13} />Etapa<Ayuda tema="la etapa" texto={`${ETAPA_LABEL[lead.etapa]}: ${AYUDA_ETAPA[lead.etapa]} ${AYUDA.etapa}`} /></div>
            <FormEtapa key={`e-${lead.id}-${lead.etapa}`} leadId={lead.id} etapa={lead.etapa} motivo={lead.motivo_perdida || ''} etapas={ETAPAS} montoConfirmado={datos.find((d) => d.clave === 'monto')?.fuente?.por === 'equipo'} discreto />
          </div>
          <div>
            <div className="dt-sub"><Icono nombre="responsable" size={13} />Responsable<Ayuda tema="el responsable" texto={AYUDA.asignado} /></div>
            <FormAsignar key={`a-${lead.id}-${lead.asignado_a || 0}`} leadId={lead.id} asignado={lead.asignado_a} usuarios={usuarios} discreto />
          </div>
        </div>
        {otras.length > 0 && <p className="nota-meta" style={{ margin: '8px 0 0' }}>Son los de su oportunidad más reciente. Tiene {otras.length + 1} en total.</p>}
      </div>

      <section>
        <h3><Icono nombre="datos" size={15} />Datos</h3>
        <DatosResumen key={lead.id} campos={datos.filter((d) => !(d.clave === 'nombre' && d.valor))} />
      </section>

      <section>
        <h3><Icono nombre="hoy" size={15} />Lo que sigue</h3>
        {tarea ? (
          <div>
            {tarea.texto}
            <div className={`nota-meta${tarea.vencida ? ' pc-vencida' : tarea.hoy ? ' pc-hoy' : ''}`}>
              {tarea.vencida ? `Venció el ${tarea.dia}` : tarea.hoy ? 'Es para hoy' : `Vence el ${tarea.dia}`}
              {tarea.pendientes > 1 && ` · y ${tarea.pendientes - 1} más`}
            </div>
          </div>
        ) : <div>No tiene tareas pendientes.</div>}
      </section>

      <section>
        <h3><Icono nombre="historial" size={15} />Lo último que pasó</h3>
        {eventos.length === 0 && <div>Todavía no hay movimientos.</div>}
        <ul className="historial">
          {eventos.map((e) => (
            <li key={e.id}>
              <span>{e.tipo === 'etapa' ? `Pasó a ${ETAPA_LABEL[e.a] || e.a}${e.detalle ? ` (${e.detalle})` : ''}` : textoEvento(e, nombres)}</span>
              <span className="nota-meta">{e.autor ? `${e.autor} · ` : ''}{fmtFecha(e.ts)}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
