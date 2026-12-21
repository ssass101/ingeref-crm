import { redirect } from 'next/navigation';

// El CRM arranca en la bandeja: ahi estan las charlas que esperan respuesta.
export default function Inicio() {
  redirect('/ventas/bandeja');
}
