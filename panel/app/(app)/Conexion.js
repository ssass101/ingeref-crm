import Link from 'next/link';
import Icono from '../Icono';
import { Canal } from './ventas/Pastillas';
import { conexionesDe } from '@/lib/conexiones';
import { fmtDia, fmtHora, diaKey } from '@/lib/format';

// Qué WhatsApp o Instagram atiende cada embudo. Es informativo: conectar se hace en Meta.
// Le pregunta el estado a Meta, por eso va siempre dentro de <Suspense>.

const ESTADO = {
  conectado: 'Conectado',
  error: 'Con error',
  pausado: 'En pausa',
  sin_verificar: 'Sin comprobar',
  ninguno: 'Sin conectar',
};

const Estado = ({ estado }) => <span className={`cx-estado cx-${estado}`}>{ESTADO[estado]}</span>;

const cuando = (ts) => {
  if (!ts) return 'Todavía no recibió mensajes.';
  const hoy = diaKey(ts) === diaKey(new Date());
  return `Último mensaje recibido: ${hoy ? 'hoy' : fmtDia(ts)}, ${fmtHora(ts)}.`;
};

const lista = (xs) => new Intl.ListFormat('es').format(xs);

export const Buscando = () => <p className="sub" role="status">Comprobando los canales conectados…</p>;

export async function Conexion({ embudos, embudo }) {
  const cuentas = (await conexionesDe(embudos))[embudo.id];
  return (
    <div className="cx-lista">
      {cuentas.map((c) => (
        <div key={c.id} className="cx">
          <Canal canal={c.canal} size={18} conTexto />
          <span className="cx-numero">{c.numero}</span>
          <Estado estado={c.estado} />
          {c.detalle && <p className={`cx-meta${c.estado === 'error' ? ' cx-detalle' : ''}`}>{c.detalle}</p>}
          <p className="cx-meta">
            {cuando(c.ultimo)}
            {c.compartido.length > 0 && ` Compartido con ${lista(c.compartido)}: el agente reparte según la charla.`}
          </p>
        </div>
      ))}
      {!cuentas.some((c) => c.canal === 'whatsapp') && (
        <div className="cx">
          <Canal canal="whatsapp" size={18} conTexto />
          <Estado estado="ninguno" />
          <details>
            <summary>Conectar</summary>
            <ol>
              <li>Conseguí una línea que no esté usando WhatsApp y que pueda recibir un SMS o una llamada.</li>
              <li>La agencia la da de alta en su cuenta de Meta con el nombre que van a ver los clientes. Meta tiene que aprobar ese nombre.</li>
              <li>La agencia la vincula al agente «{embudo.agente || embudo.perfil}», que atiende este embudo. Cuando funcione, acá vas a ver el número en verde.</li>
            </ol>
          </details>
        </div>
      )}
    </div>
  );
}

// Renglón bajo los filtros del embudo y de la bandeja: qué canales están conectados y cómo
// están, aunque todavía no haya charlas. Con una línea elegida, los de esa línea; con todas,
// todos (cada canal una vez). Si se cortó un canal que ya venía recibiendo mensajes, además,
// un aviso en rojo. Instagram aparece aunque no esté conectado, para que se vea que falta.
const AVISA_FALTA = {
  whatsapp: (embudo) => (embudo ? 'Esta línea de negocio todavía no tiene un WhatsApp propio.' : 'Todavía no hay ningún WhatsApp conectado.'),
  instagram: () => 'Todavía no hay una cuenta de Instagram conectada: los mensajes de Instagram no llegan al CRM.',
};

export async function ConexionTablero({ embudos, linea, esAdmin }) {
  const mapa = await conexionesDe(embudos);
  const embudo = embudos.find((e) => e.id === linea);

  let cuentas;
  if (embudo) {
    cuentas = mapa[embudo.id];
  } else {
    const unicas = new Map();
    for (const e of embudos) for (const c of mapa[e.id]) if (!unicas.has(c.id)) unicas.set(c.id, { ...c, embudos: [] });
    for (const e of embudos) for (const c of mapa[e.id]) unicas.get(c.id).embudos.push(e.nombre);
    cuentas = [...unicas.values()];
  }
  const cortados = embudo ? [] : cuentas.filter((c) => c.estado === 'error' && c.ultimo);
  const faltan = ['whatsapp', 'instagram'].filter((canal) => !cuentas.some((c) => c.canal === canal));
  const ayuda = (c) => [
    c.detalle,
    cuando(c.ultimo),
    c.embudos ? `Atiende ${lista(c.embudos)}.` : c.compartido.length > 0 && `Compartido con ${lista(c.compartido)}.`,
  ].filter(Boolean).join(' ');

  return (
    <>
      {cortados.map((c) => (
        <p key={`corte-${c.id}`} className="cx-aviso" role="alert">
          <Icono nombre="alerta" size={15} />
          <span>
            <strong>Se cortó {c.canal === 'instagram' ? 'el Instagram' : 'el WhatsApp'} {c.numero}</strong> ({lista(c.embudos)}). {c.detalle}{' '}
            {esAdmin && <Link href="/admin/embudos">Ver detalle</Link>}
          </span>
        </p>
      ))}
      <p className="cx-linea" aria-label="Canales conectados">
        <span className="cx-titulo">Canales:</span>
        {cuentas.map((c) => (
          <span key={c.id} className="cx-canal" data-ayuda={ayuda(c)}>
            <Canal canal={c.canal} /><span className="cx-numero">{c.numero}</span><Estado estado={c.estado} />
          </span>
        ))}
        {faltan.map((canal) => (
          <span key={canal} className="cx-canal" data-ayuda={AVISA_FALTA[canal](embudo)}><Canal canal={canal} conTexto /><Estado estado="ninguno" /></span>
        ))}
        {esAdmin && <Link href={embudo ? `/admin/embudos?e=${embudo.id}` : '/admin/embudos'}>Ver detalle</Link>}
      </p>
    </>
  );
}
