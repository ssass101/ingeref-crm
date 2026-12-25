// Qué archivos se pueden mandar por cada canal. Lo usan la bandeja (para avisar antes de subir)
// y el servidor. Formatos y tamaños: documentación de WhatsApp Cloud API y de Instagram Messaging.

const MB = 1024 * 1024;
export const MAX_ARCHIVO = 25 * MB; // tope propio: cada archivo queda guardado en la base

const office = (x) => `application/vnd.openxmlformats-officedocument.${x}`;
const MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  mp4: 'video/mp4', '3gp': 'video/3gpp', mov: 'video/quicktime',
  pdf: 'application/pdf', txt: 'text/plain',
  doc: 'application/msword', docx: office('wordprocessingml.document'),
  xls: 'application/vnd.ms-excel', xlsx: office('spreadsheetml.sheet'),
  ppt: 'application/vnd.ms-powerpoint', pptx: office('presentationml.presentation'),
};
const CANALES = {
  whatsapp: {
    nombre: 'WhatsApp', ext: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'jpg', 'jpeg', 'png', 'webp', 'mp4', '3gp'],
    max: { image: 5 * MB, video: 16 * MB, document: MAX_ARCHIVO }, lista: 'PDF, Word, Excel, PowerPoint, fotos JPG o PNG y videos MP4',
  },
  instagram: {
    nombre: 'Instagram', ext: ['pdf', 'jpg', 'jpeg', 'png', 'mp4', 'mov'],
    max: { image: 8 * MB, video: MAX_ARCHIVO, document: MAX_ARCHIVO }, lista: 'PDF, fotos JPG o PNG y videos MP4',
  },
};

export const ENVIOS = { documento: 'Documento', presupuesto: 'Presupuesto' };
const canalDe = (canal) => CANALES[canal] || CANALES.whatsapp;
export const aceptados = (canal) => canalDe(canal).ext.map((e) => `.${e}`).join(',');

export function fmtPeso(bytes) {
  return bytes >= MB ? `${(bytes / MB).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// Devuelve { mime, clase } ('image' | 'video' | 'document') o { error }.
export function revisarArchivo(canal, nombre, bytes) {
  const c = canalDe(canal);
  const ext = /\.([a-z0-9]+)$/i.exec(nombre || '')?.[1].toLowerCase() || '';
  if (!c.ext.includes(ext)) return { error: `${c.nombre} no permite mandar ese formato. Se puede: ${c.lista}. Un plano, pasalo a PDF.` };
  const mime = MIME[ext];
  const clase = /^(image|video)\//.exec(mime)?.[1] || 'document';
  if (!bytes) return { error: 'El archivo está vacío.' };
  if (bytes > c.max[clase]) {
    const que = { image: 'una foto', video: 'un video', document: 'un documento' }[clase];
    return { error: `Pesa ${fmtPeso(bytes)} y por ${c.nombre} ${que} puede pesar hasta ${fmtPeso(c.max[clase]).replace(',0', '')}.` };
  }
  return { mime, clase };
}
