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

// Renglón bajo los filtros del tablero. Con una línea elegida, sus canales y cómo están. Con
// todas, nada: solo avisa si se cortó un canal que ya venía recibiendo mensajes.
export async function ConexionTablero({ embudos, linea, esAdmin }) {
  const mapa = await conexionesDe(embudos);
  const embudo = embudos.find((e) => e.id === linea);

  if (!embudo) {
    const cortados = new Map();
    for (const e of embudos) {
      for (const c of mapa[e.id]) if (c.estado === 'error' && c.ultimo) cortados.set(c.id, { ...c, embudo: e });
    }
    return [...cortados.values()].map((c) => (
      <p key={c.id} className="cx-aviso" role="alert">
        <Icono nombre="alerta" size={15} />
        <span>
          <strong>Se cortó {c.canal === 'instagram' ? 'el Instagram' : 'el WhatsApp'} {c.numero}</strong> ({lista([c.embudo.nombre, ...c.compartido])}). {c.detalle}{' '}
          {esAdmin && <Link href={`/admin/embudos?e=${c.embudo.id}`}>Ver detalle</Link>}
        </span>
      </p>
    ));
  }

  const cuentas = mapa[embudo.id];
  return (
    <p className="cx-linea">
      {cuentas.map((c) => (
        <span key={c.id} className="cx-canal" data-ayuda={[c.detalle, cuando(c.ultimo), c.compartido.length > 0 && `Compartido con ${lista(c.compartido)}.`].filter(Boolean).join(' ')}>
          <Canal canal={c.canal} /><span className="cx-numero">{c.numero}</span><Estado estado={c.estado} />
        </span>
      ))}
      {!cuentas.some((c) => c.canal === 'whatsapp') && (
        <span className="cx-canal" data-ayuda="Esta línea de negocio todavía no tiene un WhatsApp propio."><Canal canal="whatsapp" conTexto /><Estado estado="ninguno" /></span>
      )}
      {esAdmin && <Link href={`/admin/embudos?e=${embudo.id}`}>Ver detalle</Link>}
    </p>
  );
}
