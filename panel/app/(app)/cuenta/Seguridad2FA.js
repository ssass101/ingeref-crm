'use client';

import { useActionState } from 'react';
import { iniciar2FA, confirmar2FA, regenerarCodigos2FA, desactivar2FA } from '@/lib/actions';

function Codigos({ codigos, continuar }) {
  return (
    <div className="stack">
      <div className="msg-ok">Verificación en dos pasos activada.</div>
      <p style={{ margin: 0 }}>
        <strong>Guardá estos códigos de respaldo en un lugar seguro.</strong> Cada uno sirve una sola vez si perdés el celular.
        No se vuelven a mostrar.
      </p>
      <pre className="codigos-respaldo">{codigos.join('\n')}</pre>
      <div className="row">
        <button type="button" className="small" onClick={() => navigator.clipboard?.writeText(codigos.join('\n'))}>Copiar</button>
        {continuar && <button type="button" className="primary" onClick={() => { location.href = '/'; }}>Ya los guardé, continuar</button>}
      </div>
    </div>
  );
}

function Alta({ obligatorio }) {
  const [ini, iniAction, iniPending] = useActionState(iniciar2FA, null);
  const [conf, confAction, confPending] = useActionState(confirmar2FA, null);

  if (conf?.codigos) return <Codigos codigos={conf.codigos} continuar />;

  const qr = conf?.qr || ini?.qr;
  const secreto = conf?.secreto || ini?.secreto;
  if (!qr) {
    return (
      <form action={iniAction} className="stack">
        <p style={{ margin: 0 }}>
          Sumá un segundo paso al ingresar: un código de 6 dígitos que genera una app de autenticación en tu celular
          (Google Authenticator, Microsoft Authenticator, 1Password, Authy).
        </p>
        {ini?.error && <div className="msg-error">{ini.error}</div>}
        <div className="row">
          <button className="primary" disabled={iniPending}>{iniPending ? 'Generando…' : obligatorio ? 'Configurar ahora' : 'Activar'}</button>
        </div>
      </form>
    );
  }
  return (
    <form action={confAction} className="stack">
      <ol className="guia">
        <li>Abrí tu app de autenticación y escaneá este QR.</li>
        <li>Ingresá abajo el código de 6 dígitos que muestra la app.</li>
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qr} alt="Código QR para la app de autenticación" width={220} height={220} style={{ background: '#fff', borderRadius: 8 }} />
      <details className="guia-det">
        <summary>¿No podés escanear el QR?</summary>
        <p className="sub">Ingresá esta clave a mano en la app (tipo de clave: basada en tiempo):</p>
        <code style={{ overflowWrap: 'anywhere' }}>{secreto}</code>
      </details>
      <label>
        Código de 6 dígitos
        <input name="codigo" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={7} required placeholder="123456" />
      </label>
      {conf?.error && <div className="msg-error">{conf.error}</div>}
      <div className="row">
        <button className="primary" disabled={confPending}>{confPending ? 'Verificando…' : 'Activar'}</button>
      </div>
    </form>
  );
}

function Activo({ puedeDesactivar }) {
  const [reg, regAction, regPending] = useActionState(regenerarCodigos2FA, null);
  const [des, desAction, desPending] = useActionState(desactivar2FA, null);
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div><span className="badge ok">Activa</span></div>
      {reg?.codigos ? <Codigos codigos={reg.codigos} /> : (
        <form action={regAction} className="stack" style={{ maxWidth: 420 }}>
          <label>
            Generar códigos de respaldo nuevos (anulan los anteriores)
            <input name="codigo" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={7} required placeholder="Código de tu app" />
          </label>
          {reg?.error && <div className="msg-error">{reg.error}</div>}
          <div className="row"><button className="small" disabled={regPending}>Generar códigos</button></div>
        </form>
      )}
      {puedeDesactivar && (
        <form action={desAction} className="stack" style={{ maxWidth: 420 }}>
          <label>
            Desactivar (pide tu contraseña)
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          {des?.error && <div className="msg-error">{des.error}</div>}
          {des?.ok && <div className="msg-ok">{des.ok}</div>}
          <div className="row"><button className="small danger" disabled={desPending}>Desactivar</button></div>
        </form>
      )}
    </div>
  );
}

export default function Seguridad2FA({ activo, obligatorio = false, puedeDesactivar = true }) {
  return activo ? <Activo puedeDesactivar={puedeDesactivar} /> : <Alta obligatorio={obligatorio} />;
}
