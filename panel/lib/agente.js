// Opciones de Administración > Agente. Los valores se guardan en hestia.perfiles.estilo y el
// agente los lee tal cual (hestia.agente_ajustes). Vacío = lo que digan las instrucciones.

export const ESTILO = {
  tono: { nombre: 'Tono', opciones: ['Cálido y profesional', 'Formal y sobrio', 'Cercano e informal', 'Entusiasta y comercial'] },
  trato: { nombre: 'Trato', opciones: ['Vos', 'Usted'] },
  emojis: { nombre: 'Emojis', opciones: ['Ninguno', 'Pocos', 'Moderados', 'Muchos'] },
  largo: { nombre: 'Largo de las respuestas', opciones: ['Muy cortas', 'Cortas', 'Medias', 'Detalladas'] },
};

export const LARGO_MAXIMO = { informacion: 40000, respuestas_fijas: 8000, temas_no_tratar: 2000, system_prompt: 40000, recontacto_texto: 500 };
export const RECONTACTO_MAX_HORAS = 22; // WhatsApp deja escribir hasta 24 h después del último mensaje

export const PRUEBA = { mensajes: 60, largo: 2000 };

// Sin estas marcas el agente contesta igual, pero el CRM no se entera de nada.
const MARCAS_NECESARIAS = ['[[DATOS:', '[[CALIFICADO]]'];

// Valida lo que llega de la pantalla. Devuelve { error } o { valores }.
export function validarAjustes(d) {
  const estilo = {};
  for (const [k, { opciones }] of Object.entries(ESTILO)) {
    const v = d?.estilo?.[k];
    if (opciones.includes(v)) estilo[k] = v;
  }
  const valores = { estilo };
  for (const [k, max] of Object.entries(LARGO_MAXIMO)) {
    valores[k] = typeof d?.[k] === 'string' ? d[k].replace(/\r\n/g, '\n').trim() : '';
    if (valores[k].length > max) return { error: `Hay un texto demasiado largo: el máximo es ${max.toLocaleString('es-AR')} caracteres.` };
  }
  const horas = Number(d?.recontacto_horas);
  if (d?.recontacto_horas === '' || !Number.isInteger(horas) || horas < 0 || horas > RECONTACTO_MAX_HORAS) {
    return { error: `Las horas del recontacto van de 0 a ${RECONTACTO_MAX_HORAS}.` };
  }
  valores.recontacto_horas = horas;
  if (!valores.system_prompt) return { error: 'Las instrucciones no pueden quedar vacías.' };
  if (MARCAS_NECESARIAS.some((m) => !valores.system_prompt.includes(m))) {
    return { error: 'A las instrucciones les faltan las marcas [[DATOS:...]] o [[CALIFICADO]]. Sin ellas el CRM no anota los datos ni avisa al equipo.' };
  }
  if (horas > 0 && !valores.recontacto_texto) return { error: 'Escribí el mensaje de recontacto, o poné 0 horas para no mandarlo.' };
  return { valores };
}
