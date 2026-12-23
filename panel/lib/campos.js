// Catálogo de datos del CRM: qué se puede guardar de un contacto, de su empresa y de cada
// oportunidad. Cada embudo elige cuáles usa y quién los completa, desde
// Administración > Embudos. Los que crea el administrador se suman en la misma tabla
// (hestia.campos, propio = true) y funcionan igual que estos.
//
// Los textos de `instruccion` los lee la IA: dicen qué cuenta como ese dato y qué no.

export const AMBITOS = ['contacto', 'empresa', 'oportunidad'];
export const AMBITO_LABEL = { contacto: 'Contacto', empresa: 'Empresa', oportunidad: 'Oportunidad' };
export const TIPOS = ['texto', 'numero', 'fecha', 'lista'];
export const TIPO_LABEL = { texto: 'Texto', numero: 'Número', fecha: 'Fecha', lista: 'Lista de opciones' };

export const MODOS = ['pregunta', 'ia', 'equipo', 'apagado'];
export const MODO_LABEL = {
  pregunta: 'La IA lo pregunta',
  ia: 'La IA lo anota si aparece',
  equipo: 'Lo carga el equipo',
  apagado: 'Apagado',
};

// Más preguntas que estas alargan la charla y el cliente la abandona: la pantalla avisa.
export const PREGUNTAS_RECOMENDADAS = 6;

// fijo: se pide siempre, en todos los embudos, y no se puede apagar. Obligatorio es pedirlo, no que
// el cliente lo dé: si no quiere, queda anotado (contactos.rechazos) y la charla sigue.
export const CATALOGO = [
  { clave: 'nombre', nombre: 'Nombre y apellido', ambito: 'contacto', tipo: 'texto', fijo: true, instruccion: 'Nombre completo de la persona que escribe.' },
  { clave: 'telefono', nombre: 'Celular', ambito: 'contacto', tipo: 'texto', fijo: true, instruccion: 'Celular de la persona. Por WhatsApp ya lo tenemos: pedilo solo si escribe por Instagram.' },
  { clave: 'email', nombre: 'Correo', ambito: 'contacto', tipo: 'texto', fijo: true, instruccion: 'Dirección de correo.' },
  { clave: 'necesidad', nombre: 'Qué necesita', ambito: 'oportunidad', tipo: 'texto', fijo: true, instruccion: 'Qué pide o qué problema tiene, en una frase corta.' },

  { clave: 'zona', nombre: 'Zona', ambito: 'contacto', tipo: 'texto', instruccion: 'Barrio, localidad o provincia del trabajo.' },
  { clave: 'direccion', nombre: 'Dirección', ambito: 'contacto', tipo: 'texto', instruccion: 'Calle y número del lugar del trabajo.' },
  { clave: 'cargo', nombre: 'Cargo', ambito: 'contacto', tipo: 'texto', instruccion: 'Puesto que ocupa en la empresa.' },
  { clave: 'rol_compra', nombre: 'Rol en la compra', ambito: 'contacto', tipo: 'lista', opciones: ['Decide', 'Influye', 'Usa'], instruccion: 'Solo si dice quién decide la compra. Decide: la aprueba. Influye: la recomienda o la gestiona. Usa: va a usar el equipo.' },
  { clave: 'permiso', nombre: 'Permiso para enviarle novedades', ambito: 'contacto', tipo: 'lista', opciones: ['Sí', 'No'], instruccion: 'Solo si el cliente acepta o rechaza de forma expresa recibir novedades o promociones. Que pida un presupuesto o deje su mail no es un permiso.' },

  { clave: 'empresa', nombre: 'Empresa', ambito: 'empresa', tipo: 'texto', instruccion: 'Nombre comercial de la empresa para la que trabaja.' },
  { clave: 'telefono_fijo', nombre: 'Teléfono fijo e interno', ambito: 'empresa', tipo: 'texto', instruccion: 'Teléfono de línea de la empresa, con el interno si lo da. No es el celular de la persona.' },
  { clave: 'rubro', nombre: 'Rubro', ambito: 'empresa', tipo: 'texto', instruccion: 'A qué se dedica la empresa: supermercado, hotel, frigorífico, oficinas.' },
  { clave: 'cuit', nombre: 'CUIT', ambito: 'empresa', tipo: 'texto', instruccion: 'Los 11 números del CUIT de la empresa.' },
  { clave: 'razon_social', nombre: 'Razón social', ambito: 'empresa', tipo: 'texto', instruccion: 'Nombre legal, el que va en la factura.' },
  { clave: 'tamano', nombre: 'Tamaño y sedes', ambito: 'empresa', tipo: 'texto', instruccion: 'Cantidad de empleados, sucursales o plantas.' },
  { clave: 'web', nombre: 'Web o LinkedIn', ambito: 'empresa', tipo: 'texto', instruccion: 'Sitio web o página de LinkedIn de la empresa.' },

  { clave: 'plazo', nombre: 'Plazo', ambito: 'oportunidad', tipo: 'texto', instruccion: 'Para cuándo lo necesita.' },
  { clave: 'tipo_trabajo', nombre: 'Tipo de trabajo', ambito: 'oportunidad', tipo: 'lista', opciones: ['Obra nueva', 'Reemplazo', 'Mantenimiento'], instruccion: 'Obra nueva incluye ampliaciones. Reemplazo: cambia un equipo que ya tiene. Mantenimiento incluye reparaciones.' },
  { clave: 'monto', nombre: 'Monto estimado (ARS)', ambito: 'oportunidad', tipo: 'numero', instruccion: 'Total en pesos argentinos del trabajo, presupuestado por el equipo o que el cliente dijo tener. Si está en dólares u otra moneda, no lo cargues.' },
  { clave: 'proveedor', nombre: 'Proveedor actual', ambito: 'oportunidad', tipo: 'texto', instruccion: 'Quién le hace hoy el trabajo o con quién lo está comparando.' },
  { clave: 'producto', nombre: 'Producto de interés', ambito: 'oportunidad', tipo: 'texto', instruccion: 'Producto o servicio puntual por el que consulta.' },
];

export const FIJOS = CATALOGO.filter((c) => c.fijo).map((c) => c.clave);

// Configuraciones de arranque. Lo que no figura queda apagado.
const SIEMPRE = { nombre: 'pregunta', telefono: 'pregunta', email: 'pregunta', necesidad: 'pregunta', monto: 'ia', permiso: 'ia' };
export const PLANTILLAS = {
  empresas: {
    nombre: 'Empresas',
    modos: {
      ...SIEMPRE, empresa: 'pregunta', zona: 'pregunta', plazo: 'pregunta',
      direccion: 'ia', rubro: 'ia', cargo: 'ia', rol_compra: 'ia', telefono_fijo: 'ia', cuit: 'ia', razon_social: 'ia',
      tamano: 'ia', web: 'ia', tipo_trabajo: 'ia', proveedor: 'ia',
    },
  },
  hogares: { nombre: 'Hogares', modos: { ...SIEMPRE, zona: 'pregunta', direccion: 'pregunta', plazo: 'pregunta' } },
  comercio: { nombre: 'Venta de productos', modos: { ...SIEMPRE, zona: 'pregunta', producto: 'pregunta' } },
};

// Embudos con los que arranca el CRM. Cada uno tiene su propia configuración de datos; los
// demás se crean desde Administración > Embudos. `perfil` es el agente que lo atiende: el de
// empresas atiende climatización y CO2, y decide cuál es con la `descripcion`.
export const EMBUDOS_INICIALES = [
  { id: 'hvac', nombre: 'Climatización', perfil: 'b2b', plantilla: 'empresas', descripcion: 'Climatización de oficinas, comercios, hoteles, clínicas, centros de datos y obras.' },
  { id: 'co2', nombre: 'Refrigeración CO2', perfil: 'b2b', plantilla: 'empresas', descripcion: 'Refrigeración comercial: supermercados, cámaras frigoríficas, frigoríficos, exhibidoras y góndolas.' },
  { id: 'hogar', nombre: 'Instalación hogar', perfil: 'b2c', plantilla: 'hogares', descripcion: 'Instalación de aire acondicionado en una casa o departamento.' },
];

// Cuántas preguntas suma un embudo. El celular no cuenta: por WhatsApp llega solo.
export const contarPreguntas = (modos) =>
  Object.entries(modos).filter(([clave, modo]) => modo === 'pregunta' && clave !== 'telefono').length;
