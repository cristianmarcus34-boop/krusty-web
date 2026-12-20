// lib/recargoSuper.ts
import { supabase } from '@/lib/supabase';

export const RECARGO_SUPER_DEFAULT = 2000;
const TTL_MS = 60_000; // 1 minuto de caché en memoria para no golpear la DB en cada render

let cacheValor: number | null = null;
let cacheExpiraEn = 0;

function normalizarMonto(valor: unknown): number {
    const num = Number(valor);
    if (!Number.isFinite(num) || num < 0) return RECARGO_SUPER_DEFAULT;
    return Math.round(num);
}

/**
 * Lee `recargo_super` desde `configuracion_envios`.
 * Prioriza la fila `id = 1` (o `tipo = 'domicilio'`) y cae en `RECARGO_SUPER_DEFAULT` si falla.
 */
export async function obtenerRecargoSuper(options?: { force?: boolean }): Promise<number> {
    const ahora = Date.now();
    if (!options?.force && cacheValor !== null && ahora < cacheExpiraEn) {
        return cacheValor;
    }

    try {
        const { data, error } = await supabase
            .from('configuracion_envios')
            .select('id, tipo, activo, recargo_super')
            .order('id', { ascending: true })
            .limit(5);

        if (error || !data || data.length === 0) {
            return cacheValor ?? RECARGO_SUPER_DEFAULT;
        }

        const filaPrincipal =
            data.find((r: any) => Number(r.id) === 1) ??
            data.find((r: any) => String(r.tipo || '').toLowerCase() === 'domicilio') ??
            data[0];

        const valor = normalizarMonto(filaPrincipal?.recargo_super);
        cacheValor = valor;
        cacheExpiraEn = ahora + TTL_MS;
        return valor;
    } catch {
        return cacheValor ?? RECARGO_SUPER_DEFAULT;
    }
}

export function invalidarCacheRecargoSuper() {
    cacheValor = null;
    cacheExpiraEn = 0;
}