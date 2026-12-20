// lib/notificaciones.ts
import { supabase } from './supabase';

let limpiezaEnProgreso = false;

type SubscriptionRow = {
    id: string;
    usuario_id?: string | null;
    endpoint?: string | null;
    subscription?: { endpoint?: string } | null;
};

const formatearError = (error: unknown) => {
    if (!error) return { message: 'Error desconocido' };
    if (error instanceof Error) {
        return {
            name: error.name,
            message: error.message,
            stack: error.stack,
        };
    }
    const err = error as Record<string, unknown>;
    return {
        code: err.code ?? null,
        message: err.message ?? String(error),
        details: err.details ?? null,
        hint: err.hint ?? null,
        status: err.status ?? null,
    };
};

function urlBase64ToUint8Array(base64String: string): Uint8Array {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

export const registrarServiceWorker = async () => {
    try {
        if (!('serviceWorker' in navigator)) {
            return false;
        }

        const existingRegistration = await navigator.serviceWorker.getRegistration();
        if (existingRegistration) {
            await navigator.serviceWorker.ready;
            return true;
        }

        await navigator.serviceWorker.register('/sw.js', {
            scope: '/',
            updateViaCache: 'none',
        });

        await navigator.serviceWorker.ready;
        return true;
    } catch (error) {
        console.error('❌ [SW] Error registrando:', formatearError(error));
        return false;
    }
};

export const suscribirNotificaciones = async (userId: string) => {
    try {
        if (!userId) return false;
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
            return false;
        }

        const registration = await navigator.serviceWorker.ready;
        let permission = Notification.permission;

        if (permission === 'default') {
            permission = await Notification.requestPermission();
        }

        if (permission !== 'granted') {
            return false;
        }

        const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
        const deviceName = isMobile ? '📱 Móvil' : '💻 Escritorio';

        let subscription = await registration.pushManager.getSubscription();

        if (subscription) {
            try {
                await subscription.getKey('p256dh');
                await guardarSuscripcionEnDB(userId, subscription, deviceName);
                return true;
            } catch {
                await subscription.unsubscribe();
                subscription = null;
            }
        }

        const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
        if (!publicKey) {
            console.warn('⚠️ [Push] NEXT_PUBLIC_VAPID_PUBLIC_KEY no configurada');
            return false;
        }

        subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
        });

        await guardarSuscripcionEnDB(userId, subscription, deviceName);
        return true;
    } catch (error) {
        console.warn('⚠️ [Push] Error en suscribirNotificaciones:', formatearError(error));
        return false;
    }
};

const guardarSuscripcionEnDB = async (
    userId: string,
    subscription: PushSubscription,
    deviceName: string
) => {
    const endpoint = subscription.endpoint;
    if (!endpoint) return;

    const subscriptionJSON =
        typeof subscription.toJSON === 'function'
            ? subscription.toJSON()
            : {
                endpoint,
                keys: {
                    p256dh: subscription.getKey
                        ? btoa(String.fromCharCode(...new Uint8Array(subscription.getKey('p256dh')!)))
                        : '',
                    auth: subscription.getKey
                        ? btoa(String.fromCharCode(...new Uint8Array(subscription.getKey('auth')!)))
                        : '',
                },
            };

    const ahora = new Date().toISOString();

    // 1) Buscar si ya existe el endpoint (mismo usuario u otro usuario en este dispositivo)
    const { data: existentes, error: selectError } = await supabase
        .from('push_subscriptions')
        .select('id, usuario_id, subscription')
        .filter('subscription->>endpoint', 'eq', endpoint)
        .limit(5);

    if (selectError) {
        console.warn('⚠️ [Push] Error en select:', formatearError(selectError));
        return;
    }

    const rows = (existentes || []) as SubscriptionRow[];
    const matchActual = rows.find((row) => row.usuario_id === userId) ?? rows[0];

    if (matchActual) {
        const { error: updateError } = await supabase
            .from('push_subscriptions')
            .update({
                usuario_id: userId,
                subscription: subscriptionJSON,
                device_name: deviceName,
                updated_at: ahora,
                last_used_at: ahora,
                is_active: true,
            })
            .eq('id', matchActual.id);

        if (updateError) {
            console.warn('⚠️ [Push] Error actualizando:', formatearError(updateError));
        }
        return;
    }

    // 2) Insertar si no existe; si otro request ganó la carrera (409 / 23505), actualizar sin romper
    const { error: insertError } = await supabase.from('push_subscriptions').insert({
        usuario_id: userId,
        subscription: subscriptionJSON,
        device_name: deviceName,
        created_at: ahora,
        updated_at: ahora,
        last_used_at: ahora,
        is_active: true,
    });

    if (insertError) {
        const code = String((insertError as { code?: string; status?: number }).code ?? '');
        const status = Number((insertError as { status?: number }).status ?? 0);

        if (code === '23505' || status === 409) {
            const { error: retryUpdateError } = await supabase
                .from('push_subscriptions')
                .update({
                    usuario_id: userId,
                    subscription: subscriptionJSON,
                    device_name: deviceName,
                    updated_at: ahora,
                    last_used_at: ahora,
                    is_active: true,
                })
                .filter('subscription->>endpoint', 'eq', endpoint);

            if (retryUpdateError) {
                console.warn('⚠️ [Push] Error en reintento update:', formatearError(retryUpdateError));
            }
            return;
        }

        console.warn('⚠️ [Push] Error insertando:', formatearError(insertError));
    }
};

export const desuscribirNotificaciones = async (userId: string) => {
    try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();

        if (subscription) {
            const { error } = await supabase
                .from('push_subscriptions')
                .delete()
                .eq('usuario_id', userId)
                .filter('subscription->>endpoint', 'eq', subscription.endpoint);

            if (error) {
                console.warn('⚠️ [Push] Error borrando suscripción:', formatearError(error));
                return false;
            }

            await subscription.unsubscribe();
        }

        return true;
    } catch (error) {
        console.warn('⚠️ [Push] Error desuscribiendo:', formatearError(error));
        return false;
    }
};

export const limpiarSuscripcionesViejas = async () => {
    if (limpiezaEnProgreso) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;

    limpiezaEnProgreso = true;
    try {
        const fechaLimite = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

        const { error } = await supabase
            .from('push_subscriptions')
            .delete()
            .eq('is_active', false)
            .lt('last_used_at', fechaLimite);

        if (error) {
            console.warn('⚠️ [Push] Error limpiando suscripciones viejas:', formatearError(error));
        }
    } finally {
        limpiezaEnProgreso = false;
    }
};

export const obtenerEstadoSuscripcion = async () => {
    try {
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
            return { suscrito: false, razon: 'no_soportado' };
        }

        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();

        if (subscription) {
            return { suscrito: true, endpoint: subscription.endpoint };
        }

        return { suscrito: false, razon: 'no_suscrito' };
    } catch (error) {
        console.warn('⚠️ [Push] Error obteniendo estado:', formatearError(error));
        return { suscrito: false, razon: 'error' };
    }
};