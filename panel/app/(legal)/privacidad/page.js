// Politica de privacidad del CRM y de los agentes de Ingeref. Meta la pide como URL publica
// de la app (WhatsApp e Instagram). Revisar con Ingeref antes de publicar: el mail de
// contacto sale de PRIVACIDAD_MAIL.
export const metadata = {
  title: 'Política de privacidad · Ingeref',
  description: 'Qué datos tratamos cuando escribís a Ingeref por WhatsApp o Instagram, para qué y cómo ejercer tus derechos.',
};

const MAIL = process.env.PRIVACIDAD_MAIL || '';

export default function PrivacidadPage() {
  return (
    <>
      <h1>Política de privacidad</h1>
      <p className="legal-fecha">Última actualización: 21 de diciembre de 2026</p>

      <h2>1. Quiénes somos</h2>
      <p>
        Esta política cubre las conversaciones con Ingeref Termomecánica («Ingeref») por WhatsApp
        e Instagram, y el sistema donde el equipo de Ingeref las gestiona. Ingeref es responsable de
        los datos. Canvas Digital Experiences, de Sergio Sassone (CUIT 20-20226386-1), opera el
        sistema por encargo de Ingeref.
        {MAIL && <> Podés escribirnos a <a href={`mailto:${MAIL}`}>{MAIL}</a>.</>}
      </p>

      <h2>2. Qué datos tratamos</h2>
      <ul>
        <li>Lo que nos escribís: mensajes, audios, fotos, videos y documentos que mandás por WhatsApp o Instagram.</li>
        <li>Tus datos de contacto: nombre, teléfono o usuario de Instagram, y los que nos des (mail, empresa, cargo, dirección).</li>
        <li>Datos de tu consulta: zona, tipo de instalación, equipos, plazos.</li>
        <li>Si llegaste por un anuncio de Meta, qué anuncio fue.</li>
      </ul>

      <h2>3. Para qué</h2>
      <p>
        Para responderte, entender qué necesitás, coordinar una visita o un presupuesto y hacer el
        seguimiento. Las primeras respuestas las da un asistente automático con inteligencia
        artificial en nombre de Ingeref; en cualquier momento podés pedir hablar con una persona del equipo.
        También usamos datos agregados para medir y mejorar nuestras campañas: a Meta le informamos
        si una conversación que vino de un anuncio avanzó (por ejemplo, a una visita), sin el contenido de la charla.
      </p>

      <h2>4. Con quién los compartimos</h2>
      <table className="legal-tabla">
        <thead><tr><th>Proveedor</th><th>Para qué</th></tr></thead>
        <tbody>
          <tr><td>Meta (WhatsApp, Instagram)</td><td>Recibir y enviar los mensajes; medir anuncios</td></tr>
          <tr><td>Anthropic</td><td>Modelo de IA que redacta las respuestas automáticas y ordena en tu ficha los datos que contás en la charla</td></tr>
          <tr><td>Groq</td><td>Transcribir audios</td></tr>
          <tr><td>Railway</td><td>Servidores donde se guardan las conversaciones</td></tr>
          <tr><td>Resend</td><td>Avisos por mail al equipo de Ingeref</td></tr>
        </tbody>
      </table>
      <p>No vendemos tus datos ni los usamos para mandarte publicidad por WhatsApp sin que lo pidas.</p>

      <h2>5. Cuánto tiempo</h2>
      <p>Las conversaciones se borran a los 12 meses del último mensaje, salvo que sigas siendo cliente o haya una obligación legal de conservarlas.</p>

      <h2>6. Tus derechos</h2>
      <p>
        Podés pedir acceso, corrección o supresión de tus datos (Ley 25.326) escribiéndonos
        {MAIL ? <> a <a href={`mailto:${MAIL}`}>{MAIL}</a></> : ' por el mismo WhatsApp'}. La Agencia de Acceso a
        la Información Pública, órgano de control de la Ley 25.326, atiende las denuncias y reclamos
        de quienes vean afectados sus derechos.
      </p>
    </>
  );
}
