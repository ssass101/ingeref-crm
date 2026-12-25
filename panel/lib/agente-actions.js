'use server';

import { revalidatePath } from 'next/cache';
import { q } from './db';
import { requireAdmin } from './auth';
import { validarAjustes } from './agente';

// Guarda los ajustes de un agente. Rigen desde el próximo mensaje que conteste.
export async function guardarAgente(perfil, ajustes) {
  const user = await requireAdmin();
  const { error, valores: v } = validarAjustes(ajustes);
  if (error) return { error };
  try {
    const filas = await q(
      `UPDATE hestia.perfiles
          SET estilo = $2::jsonb, informacion = $3, respuestas_fijas = $4, temas_no_tratar = $5, system_prompt = $6,
              recontacto_horas = $7, recontacto_texto = $8, actualizado_en = now(), editado_en = now(), editado_por = $9
        WHERE perfil = $1 RETURNING perfil`,
      [String(perfil), JSON.stringify(v.estilo), v.informacion, v.respuestas_fijas, v.temas_no_tratar, v.system_prompt,
        v.recontacto_horas, v.recontacto_texto, user.nombre || user.email]
    );
    if (!filas.length) return { error: 'Ese agente ya no existe.' };
  } catch (err) {
    console.error('[panel] guardar agente:', err.message);
    return { error: 'No se pudo guardar. El agente sigue como estaba.' };
  }
  revalidatePath('/admin/agente');
  return { ok: 'Guardado. Ya rige para los próximos mensajes.' };
}
