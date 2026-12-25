// Textos de ayuda del panel: lo que se lee al pasar el cursor (Ayuda.js) y los pasos del
// tutorial (Tutorial.js). Están juntos para que cambiar una explicación sea tocar un solo lugar.
// Si cambia cómo se comporta algo (pausas, etapas, avisos), hay que actualizar el texto acá.

export const AYUDA = {
  // Menú y barra superior
  bandeja: 'Todas las charlas de WhatsApp e Instagram. Acá leés, contestás y ves los datos de cada contacto.',
  embudo: 'Los contactos ordenados por etapa, de Nuevo a Ganado. Sirve para ver de un vistazo en qué está cada venta.',
  contactos: 'La lista de todas las personas, con buscador y filtros. Tocá un nombre para ver su resumen. También muestra cuántos contactos trajo cada campaña.',
  tareas: 'Lo que quedó agendado con cada contacto: llamar, visitar, mandar un presupuesto. El número rojo cuenta las de hoy y las vencidas.',
  usuarios: 'Quién puede entrar al CRM, a qué embudos y de cuáles recibe avisos por mail. Solo lo ve la agencia.',
  embudos: 'Qué datos se piden en cada línea de negocio y quién los completa. También se crean campos propios y embudos nuevos. Solo lo ve la agencia.',
  pantallaAgente: 'Cómo habla el agente, qué sabe del negocio y un chat para probarlo sin WhatsApp. Solo lo ve la agencia.',
  conexion: 'El WhatsApp o Instagram por donde entran las consultas de este embudo. El estado se le pregunta a Meta: verde, funciona; rojo, hay algo para arreglar; gris, todavía no hay ninguno o no se pudo comprobar.',
  pausarAgentes: 'Freno de emergencia: todos los agentes dejan de contestar en todas las charlas hasta que los reanudes. Para frenar una sola charla, usá los botones de esa charla.',
  tema: 'Claro u Oscuro lo dejan fijo. Auto copia lo que tenga configurado tu computadora o celular. Se guarda en este navegador.',
  cuenta: 'Tu cuenta: cambiar la contraseña y configurar la verificación en dos pasos.',
  tutorial: 'Vuelve a mostrar el recorrido por el CRM. Podés cerrarlo cuando quieras.',

  // Filtros
  filtroLinea: 'Muestra solo los contactos de una línea de negocio. La pone el agente según la charla y se corrige en Datos.',
  filtroCanal: 'Muestra solo las charlas que entraron por WhatsApp, por Instagram o por un número en particular. Cada charla se contesta siempre por el canal por el que entró.',
  filtroAsignado: 'Muestra los contactos según quién los atiende. «Asignados a mí» son los tuyos y «Sin asignar», los que todavía no tomó nadie.',
  cargarContacto: 'Para sumar a mano a alguien que llegó por otro lado: una llamada, un mail o una recomendación. Queda asignado a vos.',

  // Tarjetas del embudo
  dias: 'Días que lleva en esta etapa.',
  moverA: 'Cambia el contacto de etapa. Es lo mismo que arrastrar la tarjeta.',
  origenAnuncio: 'Llegó por un anuncio de Meta. Si ya se conoce, acá figura el nombre de la campaña.',
  origenOrganico: 'Llegó por una publicación o un link, no por un anuncio pago.',
  semaforo: 'Mide cuánto tarda el equipo en contactarlo. Gris: esperando. Rojo: se avisó por mail y nadie lo abrió. Amarillo: abrieron el aviso, pero no contestaron desde acá. Verde: respondido.',

  // Charla
  cuentaCharla: 'El WhatsApp o Instagram de Ingeref al que escribió el cliente. Le contestás desde esa misma cuenta.',
  agente: 'Dice si el agente de IA está contestando esta charla. Si le escribís vos, se pausa solo 12 horas para no pisarte.',
  pausar12: 'El agente deja de contestar esta charla por 12 horas y después vuelve solo.',
  pausarSiempre: 'El agente no contesta más esta charla hasta que toques «Retomar agente».',
  retomar: 'El agente vuelve a contestar esta charla cuando el cliente escriba.',

  colores: 'Blanco: lo que escribe el cliente. Violeta: lo que contestó el agente de IA. Azul: lo que contestó alguien del equipo, con su nombre.',

  adjuntar: 'Mandale un archivo por este mismo chat: PDF, Word, Excel, fotos o videos. Queda anotado qué se mandó, quién y cuándo.',
  envioTipo: 'Es para el registro del equipo: el cliente no lo ve. Si mandás un presupuesto, después te ofrecemos pasar el contacto a «Presupuesto enviado».',

  // Ficha del contacto
  archivos: 'Todo lo que se mandó y se recibió por el chat, con fecha y quién lo mandó. Tocá el nombre para abrirlo.',
  asignado: 'Quién se ocupa de este contacto. Si nadie lo tiene y contestás vos, queda asignado a vos.',
  etapa: 'El agente puede pasarlo a Calificado o a Perdido; los demás cambios los hace el equipo.',
  ficha: 'Lo que el agente fue anotando de la charla: tipo de instalación, equipo, metros. Conviene leerla antes de llamar.',
  origen: 'De dónde vino este contacto: qué anuncio vio, o si llegó por su cuenta.',
  meta: 'Lo que se le informa a Meta cuando el contacto avanza de etapa. Le sirve para mostrar los anuncios a gente parecida.',
  tarea: 'Agendá el próximo paso con este contacto. Aparece en Tareas el día que elijas.',
  notas: 'Apuntes internos del equipo. El cliente no los ve.',
  datos: 'La IA los completa leyendo la charla. Los que cargó ella dicen «IA»: tocá esa marca para ver la frase de donde salió y confirmarlo. Lo que corrige el equipo no se pisa.',
  oportunidades: 'Otros pedidos de la misma persona, en las líneas de negocio que ves. Cada uno tiene su etapa, su monto y su responsable, y comparten los datos del contacto y la empresa.',
  historial: 'Todo lo que pasó con este contacto, con fecha y autor: etapas, notas, tareas, archivos mandados y avisos.',

  // Tareas
  agendarTarea: 'Las tareas se agendan desde la ficha de cada contacto: abrí la charla y usá la sección Tareas de la ficha.',
  tareasGrupo: {
    vencidas: 'Se pasó la fecha y nadie las tildó. Conviene empezar por estas.',
    hoy: 'Lo que hay que hacer hoy. Junto con las vencidas, son las que cuenta el número rojo del menú.',
    proximas: 'Lo que viene en las próximas dos semanas. Pasa solo a Para hoy cuando llega la fecha.',
  },

  // Contactos
  columnaEtapa: 'En qué punto de la venta está. Los colores son los mismos del embudo. Dejá el cursor sobre cada etapa para ver qué significa.',
  columnaTareas: 'Cuántas tareas pendientes tiene agendadas.',
  exportar: 'Descarga la lista en un archivo que se abre con Excel, con los filtros que tengas puestos.',
  campanas: 'Cuántos contactos trajo cada campaña y hasta qué etapa llegaron. Ayuda a ver qué anuncio trae clientes y no solo consultas.',

  // Embudos
  modoCampo: '«La IA lo pregunta»: el agente lo averigua en la charla. «Lo anota si aparece»: no lo pregunta, pero lo carga si alguien lo menciona. «Lo carga el equipo»: la IA no lo toca. «Apagado»: no se ve en la ficha; si tenía datos, se conservan.',

  // Agente
  estilo: '«Según las instrucciones» deja lo que dice el texto de Avanzado. Si elegís otra opción, manda la que elegiste.',
  conocimiento: 'Es lo único que el agente puede afirmar del negocio. Si preguntan algo que no está, dice que lo confirma el equipo.',
  probar: 'Contesta el mismo agente que atiende a los clientes, con lo que ves en pantalla, aunque no lo hayas guardado. No manda WhatsApp, no crea contactos ni avisa a nadie. Cada mensaje consume saldo de Claude, igual que uno real.',

  // Usuarios
  estadoUsuario: 'Un usuario inactivo no puede entrar al CRM. Sus notas y tareas no se borran.',
  cambiarClave: 'Le pone una contraseña nueva a ese usuario, de 10 caracteres o más. Pasásela por un canal seguro.',
  rol: 'Equipo Ingeref usa la bandeja, el embudo, los contactos y las tareas de los embudos que le marques. La agencia ve todo y, además, administra usuarios y puede pausar los agentes.',
  accesos: '«Entra»: ve los contactos de ese embudo. «Avisos»: le llega un mail cuando un contacto califica o queda sin respuesta. Con al menos un aviso marcado recibe también el resumen diario, con los números de sus embudos.',
  dosPasos: 'Un código del celular que se pide además de la contraseña. «Resetear» lo borra para configurarlo de nuevo, por ejemplo si cambió de teléfono.',
};

// Qué significa cada etapa. Coincide con ventas_registrar (leads-schema.js) y con la
// definición de contacto calificado de los prompts (prompts.js).
export const AYUDA_ETAPA = {
  nuevo: 'Escribió y el agente está averiguando qué necesita. Todos los que escriben entran acá.',
  calificado: 'Dejó su nombre, qué necesita y cómo contactarlo. Lo pasa el agente y se avisa por mail al equipo: es momento de llamarlo.',
  visita: 'Se coordinó una visita o una reunión. Lo mueve el equipo.',
  presupuesto: 'Ya tiene el presupuesto y falta su respuesta. Lo mueve el equipo.',
  ganado: 'Aceptó: es una venta. Lo mueve el equipo; antes, cargá el monto en Datos.',
  perdido: 'No avanzó o no era cliente. Lo puede pasar el agente (otro rubro, fuera de zona) o el equipo, con el motivo.',
};

// Pasos del tutorial. `ancla` es el data-tour del elemento que se ilumina; sin ancla, la
// tarjeta va al centro. Los pasos cuyo elemento no está en pantalla se saltean solos
// (por ejemplo, Usuarios para quien no es de la agencia).
export const PASOS_TUTORIAL = [
  { icono: 'hola', titulo: 'Bienvenido al CRM de Ingeref', texto: 'Acá llegan las consultas de WhatsApp e Instagram. Un agente de IA las contesta primero y el equipo sigue con las que valen la pena. En un minuto te mostramos dónde está cada cosa.' },
  { ancla: 'bandeja', icono: 'bandeja', titulo: 'Bandeja', texto: 'Acá encontrás todas las charlas. Leés, contestás y cargás notas sin salir de la pantalla. Cuando contestás vos, el agente se calla 12 horas en esa charla.' },
  { ancla: 'embudo', icono: 'embudo', titulo: 'Embudo', texto: 'Acá ves en qué etapa está cada venta: Nuevo, Calificado, Visita o reunión, Presupuesto enviado, Ganado o Perdido. Arrastrás la tarjeta para cambiarla de etapa.' },
  { ancla: 'contactos', icono: 'contactos', titulo: 'Contactos', texto: 'Acá buscás a cualquier persona por nombre, teléfono, empresa o zona. Tocá un nombre para ver su resumen al costado. También podés descargar la lista.' },
  { ancla: 'tareas', icono: 'tareas', titulo: 'Tareas', texto: 'Acá está lo que agendaste con cada contacto. Las de hoy y las vencidas aparecen primero.' },
  { ancla: 'usuarios', icono: 'usuarios', titulo: 'Usuarios', texto: 'Acá das de alta a la gente de Ingeref y elegís a qué embudos entra cada uno y de cuáles recibe avisos por mail. Esta sección la ve solo la agencia.' },
  { ancla: 'embudos', icono: 'embudos', titulo: 'Embudos y datos', texto: 'Elegís qué datos se piden en cada línea de negocio y si los pregunta la IA, los anota o los carga el equipo. También creás campos propios y embudos nuevos.' },
  { ancla: 'agente', icono: 'agente', titulo: 'Agente', texto: 'Elegís cómo habla el agente, cargás lo que sabe del negocio y lo probás en un chat interno antes de guardar.' },
  { ancla: 'pausar', icono: 'pausar', titulo: 'Pausar agentes', texto: 'Si algo sale mal, este botón frena a todos los agentes al instante, en todas las charlas. Pide confirmación antes.' },
  { ancla: 'tema', icono: 'claro', titulo: 'Claro u oscuro', texto: 'Elegís cómo ver el CRM. En Auto copia lo que use tu computadora o celular.' },
  { ancla: 'tutorial', icono: 'tutorial', titulo: 'Listo', texto: 'Si te queda una duda, dejá el cursor sobre un botón o un título, o tocá el signo de pregunta, y aparece una explicación. Este recorrido lo volvés a ver desde acá.' },
];
