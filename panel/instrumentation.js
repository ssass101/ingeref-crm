// Al iniciar el servidor: crea o actualiza el esquema, arranca las tareas programadas y, si
// todavia no hay ningun usuario de la agencia y estan definidas ADMIN_EMAIL y ADMIN_PASSWORD,
// crea el primero. Despues conviene borrar ADMIN_PASSWORD.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  // Esquema completo: base (usuarios, mensajes, cuentas...) y CRM (leads, alertas, CAPI).
  try {
    const { q } = await import('./lib/db.js');
    const { migrarBase } = await import('./lib/schema.js');
    await migrarBase(q);
    const { migrarCampos } = await import('./lib/campos-schema.js');
    await migrarCampos(q);
    const { migrarLeads } = await import('./lib/leads-schema.js');
    await migrarLeads(q);
    const { migrarMetaAnuncios } = await import('./lib/meta-anuncios.js');
    await migrarMetaAnuncios(q);
    const { migrarCapiVentas } = await import('./lib/capi-ventas.js');
    await migrarCapiVentas(q);
    const { migrarAgente } = await import('./lib/agente-schema.js');
    await migrarAgente(q);
  } catch (err) {
    console.error('[panel] migracion de la base:', err.message);
  }

  // Copia de seguridad (cada 48 h, cifrada, por mail) y borrado de conversaciones con
  // mas de 12 meses sin mensajes. Se revisa cada hora; cada tarea anota cuando corrio.
  if (!globalThis.__mantenimiento) {
    const correr = async () => {
      const { hacerCopia, borrarAntiguos } = await import('./lib/backup.js');
      try {
        const r = await hacerCopia();
        if (r) console.log('[panel] Copia de seguridad:', r.ok ? `${Math.round(r.bytes / 1024)} KB` : r.motivo);
      } catch (err) {
        console.error('[panel] copia de seguridad:', err.message);
      }
      try {
        const b = await borrarAntiguos();
        if (b) console.log('[panel] Borrado por antigüedad:', JSON.stringify(b));
      } catch (err) {
        console.error('[panel] borrado por antigüedad:', err.message);
      }
    };
    setTimeout(correr, 3 * 60 * 1000);
    globalThis.__mantenimiento = setInterval(correr, 60 * 60 * 1000);
  }

  // Alertas de ventas (lead calificado, sin respuesta) y resumen diario: cada minuto.
  if (!globalThis.__alertasVentas) {
    globalThis.__alertasVentas = setInterval(async () => {
      try {
        const { revisarAlertas } = await import('./lib/alertas.js');
        const r = await revisarAlertas();
        if (r && (r.calificado || r.sin_respuesta || r.resumen)) console.log('[panel] Alertas de ventas:', JSON.stringify(r));
      } catch (err) {
        console.error('[panel] alertas de ventas:', err.message);
      }
    }, 60 * 1000);
  }

  // Datos de los contactos: la IA lee las charlas con mensajes nuevos y completa la ficha.
  if (!globalThis.__extractor) {
    globalThis.__extractor = setInterval(async () => {
      try {
        const { leerCharlas } = await import('./lib/extractor.js');
        const r = await leerCharlas();
        if (r.leidas || r.errores) console.log('[panel] Lectura de charlas:', JSON.stringify(r));
      } catch (err) {
        console.error('[panel] lectura de charlas:', err.message);
      }
    }, 60 * 1000);
  }

  // Archivos que mandan los clientes: se guardan antes de que Meta los borre.
  if (!globalThis.__archivos) {
    globalThis.__archivos = setInterval(async () => {
      try {
        const { guardarRecibidos } = await import('./lib/archivos.js');
        const r = await guardarRecibidos();
        if (r.guardados || r.errores) console.log('[panel] Archivos recibidos:', JSON.stringify(r));
      } catch (err) {
        console.error('[panel] archivos recibidos:', err.message);
      }
    }, 60 * 1000);
  }

  // Conversiones de Meta (CAPI) por etapa de los leads de ventas: cada minuto.
  if (!globalThis.__capiVentas) {
    globalThis.__capiVentas = setInterval(async () => {
      try {
        const { enviarPendientes } = await import('./lib/capi-ventas.js');
        const r = await enviarPendientes();
        if (r.enviados || r.errores) console.log('[panel] CAPI de ventas:', JSON.stringify(r));
      } catch (err) {
        console.error('[panel] CAPI de ventas:', err.message);
      }
    }, 60 * 1000);
  }

  // Nombres de campaña/conjunto/anuncio de Meta para los leads que vienen de un anuncio:
  // cada 10 minutos (solo si esta META_ADS_TOKEN).
  if (!globalThis.__metaAnuncios) {
    const correr = async () => {
      try {
        const { resolverAnuncios } = await import('./lib/meta-anuncios.js');
        const n = await resolverAnuncios();
        if (n) console.log('[panel] Anuncios de Meta revisados:', n);
      } catch (err) {
        console.error('[panel] anuncios de Meta:', err.message);
      }
    };
    setTimeout(correr, 60 * 1000);
    globalThis.__metaAnuncios = setInterval(correr, 10 * 60 * 1000);
  }

  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || !password) return;

  try {
    const { q } = await import('./lib/db.js');
    const bcrypt = (await import('bcryptjs')).default;
    const admins = await q("SELECT id FROM hestia.usuarios WHERE rol = 'admin' LIMIT 1");
    if (admins.length > 0) return;
    if (password.length < 10) {
      console.error('[panel] ADMIN_PASSWORD debe tener al menos 10 caracteres; no se creo el admin.');
      return;
    }
    const hash = await bcrypt.hash(password, 12);
    await q(
      `INSERT INTO hestia.usuarios (email, nombre, password_hash, rol, activo)
       VALUES ($1, $2, $3, 'admin', true)
       ON CONFLICT DO NOTHING`,
      [email, 'Administrador', hash]
    );
    console.log('[panel] Administrador inicial creado:', email);
  } catch (err) {
    console.error('[panel] No se pudo crear el administrador inicial:', err.message);
  }
}
