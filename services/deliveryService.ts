// services/deliveryService.ts

// 📍 COORDENADAS EXACTAS DEL LOCAL (Calle 853 N° 1149, San Francisco Solano, Quilmes)
const LOCAL_LAT = -34.776528;
const LOCAL_LNG = -58.292194;

// 💰 Tarifas por kilómetro
export const TARIFAS = {
    base: 1000,           // Costo base de envío (hasta la distancia mínima)
    por_km: 1000,         // Costo adicional por cada km extra
    distancia_minima: 1,  // Distancia en km dentro de la cual se cobra tarifa base
    distancia_maxima: 7,  // Radio máximo de entrega en km
};

export interface Ubicacion {
    lat: number;
    lng: number;
    direccion: string;
}

export interface ResultadoEnvio {
    distancia_km: number;
    precio: number;
    tiempo_minutos: number;
    disponible: boolean;
    mensaje?: string;
    metodo_calculo?: 'GOOGLE_MAPS' | 'HAVERSINE_FALLBACK' | 'MANUAL';
}

function normalizarDireccionAR(direccion: string): string {
    const limpia = direccion.trim().replace(/\s+/g, ' ');
    const lower = limpia.toLowerCase();
    if (lower.includes('argentina') || lower.includes('buenos aires') || lower.includes('quilmes')) {
        return limpia;
    }
    return `${limpia}, Quilmes, Buenos Aires, Argentina`;
}

function calcularDistanciaHaversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

export async function geocodificarDireccion(direccion: string): Promise<Ubicacion | null> {
    try {
        const direccionLimpia = direccion.trim();
        if (direccionLimpia.length < 6) return null;

        const candidatos = [direccionLimpia, normalizarDireccionAR(direccionLimpia)];

        for (const query of candidatos) {
            const res = await fetch('/api/delivery', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'geocode', direccion: query }),
            });

            const data = await res.json().catch(() => ({}));

            if (res.ok && data.success && data.ubicacion) {
                return data.ubicacion;
            }

            // Si es error de billing/permisos en el servidor, no tiene sentido reintentar otro formato
            const errMsg = String(data?.error || data?.message || '').toLowerCase();
            if (res.status >= 500 || errMsg.includes('billing') || errMsg.includes('denied')) {
                console.warn('⚠️ [Delivery] Error de servicio/billing en /api/delivery:', data?.error || data?.message);
                return null;
            }
        }

        return null;
    } catch (error) {
        console.error('❌ Error en geocodificarDireccion:', error);
        return null;
    }
}

export async function calcularEnvio(
    cliente: string | Ubicacion
): Promise<ResultadoEnvio> {
    const direccionTexto = typeof cliente === 'string' ? cliente : cliente.direccion;

    try {
        const tieneCoordenadasValidas =
            typeof cliente !== 'string' &&
            Number.isFinite(cliente.lat) &&
            Number.isFinite(cliente.lng) &&
            cliente.lat !== 0 &&
            cliente.lng !== 0;

        const ubicacionCliente = tieneCoordenadasValidas
            ? cliente
            : await geocodificarDireccion(direccionTexto);

        if (!ubicacionCliente) {
            return {
                distancia_km: 0,
                precio: 0,
                tiempo_minutos: 0,
                disponible: false,
                mensaje: 'No pudimos geolocalizar esa dirección. Agregá localidad/barrio o usá dirección manual.',
            };
        }

        let distanciaKm = 0;
        let tiempoMinutos = 0;
        let usadoFallback = false;

        try {
            const res = await fetch('/api/delivery', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'calculate',
                    destinationLat: ubicacionCliente.lat,
                    destinationLng: ubicacionCliente.lng,
                }),
            });

            const data = await res.json().catch(() => ({}));

            if (res.ok && data.success) {
                distanciaKm = data.distanciaMetros / 1000;
                tiempoMinutos = Math.ceil(data.duracionSegundos / 60);
            } else {
                throw new Error(data.error || 'Falla en la respuesta de la API interna');
            }
        } catch {
            const distanciaDirecta = calcularDistanciaHaversine(
                LOCAL_LAT,
                LOCAL_LNG,
                ubicacionCliente.lat,
                ubicacionCliente.lng
            );
            distanciaKm = distanciaDirecta * 1.25;
            tiempoMinutos = Math.ceil(distanciaKm * 4) + 10;
            usadoFallback = true;
        }

        const distanciaFinalKm = Math.round(distanciaKm * 10) / 10;

        if (distanciaFinalKm > TARIFAS.distancia_maxima) {
            return {
                distancia_km: distanciaFinalKm,
                precio: 0,
                tiempo_minutos: tiempoMinutos,
                disponible: false,
                mensaje: `Tu ubicación está a ${distanciaFinalKm} km. Nuestro radio máximo de entrega es de ${TARIFAS.distancia_maxima} km.`,
                metodo_calculo: usadoFallback ? 'HAVERSINE_FALLBACK' : 'GOOGLE_MAPS',
            };
        }

        let precioBase = TARIFAS.base;
        if (distanciaFinalKm > TARIFAS.distancia_minima) {
            const kmAdicionales = distanciaFinalKm - TARIFAS.distancia_minima;
            precioBase += kmAdicionales * TARIFAS.por_km;
        }

        const precioFinal = Math.ceil(precioBase / 50) * 50;

        return {
            distancia_km: distanciaFinalKm,
            precio: precioFinal,
            tiempo_minutos: tiempoMinutos,
            disponible: true,
            metodo_calculo: usadoFallback ? 'HAVERSINE_FALLBACK' : 'GOOGLE_MAPS',
        };
    } catch (error) {
        console.error('❌ Error crítico en calcularEnvio:', error);
        return {
            distancia_km: 0,
            precio: 0,
            tiempo_minutos: 0,
            disponible: false,
            mensaje: 'Ocurrió un problema al calcular el envío. Podés continuar con dirección manual.',
        };
    }
}