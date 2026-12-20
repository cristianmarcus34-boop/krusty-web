// ============================================================
// 📦 SERVICE WORKER - KRUSTY BURGER
// ============================================================

const CACHE_NAME = 'krusty-cache-v3';

const STATIC_ASSETS = [
    '/android-icon-192x192.png',
    '/android-icon-72x72.png',
    '/sounds/woo-hoo.mp3',
];

const msg = (err) => (err instanceof Error ? err.message : String(err ?? 'Error desconocido'));

// ============================================================
// 📌 INSTALACIÓN (CACHÉ ROBUSTO + SKIP WAITING)
// ============================================================

self.addEventListener('install', (event) => {
    event.waitUntil(
        (async () => {
            try {
                const cache = await caches.open(CACHE_NAME);
                await Promise.allSettled(
                    STATIC_ASSETS.map(async (url) => {
                        try {
                            const response = await fetch(url, { cache: 'no-store' });
                            if (response.ok) {
                                await cache.put(url, response);
                            }
                        } catch (error) {
                            console.warn(`[SW] No se pudo cachear ${url}:`, msg(error));
                        }
                    })
                );
            } finally {
                await self.skipWaiting();
            }
        })()
    );
});

// ============================================================
// 📌 ACTIVACIÓN (LIMPIEZA DE CACHÉ + CLAIM + AVISO)
// ============================================================

self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            try {
                const cacheNames = await caches.keys();
                await Promise.all(
                    cacheNames
                        .filter((name) => name !== CACHE_NAME)
                        .map((name) => caches.delete(name))
                );
            } catch (error) {
                console.warn('[SW] Error limpiando cachés:', msg(error));
            }

            await self.clients.claim();

            const clients = await self.clients.matchAll({
                type: 'window',
                includeUncontrolled: true,
            });

            for (const client of clients) {
                try {
                    if (client && !client.closed) {
                        client.postMessage({
                            type: 'NEW_VERSION_AVAILABLE',
                            message: '¡Nueva versión disponible! Recargando...',
                        });
                    }
                } catch {
                    // Silencioso
                }
            }
        })()
    );
});

// ============================================================
// 📌 MENSAJES A CLIENTES
// ============================================================

const sendMessageToAllClients = async (title, body, url) => {
    try {
        const clients = await self.clients.matchAll({
            type: 'window',
            includeUncontrolled: true,
        });

        await Promise.allSettled(
            (clients || []).map(async (client) => {
                if (!client || client.closed) return;
                client.postMessage({
                    type: 'PUSH_NOTIFICATION',
                    payload: {
                        title: title || '📢 Krusty Burger',
                        body: body || 'Actualización de tu pedido',
                        url: url || '/',
                    },
                });
            })
        );
    } catch (error) {
        console.warn('[SW] Error enviando mensajes:', msg(error));
    }
};

const playWooHoo = async () => {
    try {
        const clients = await self.clients.matchAll({
            type: 'window',
            includeUncontrolled: true,
        });

        for (const client of clients || []) {
            try {
                if (client && !client.closed) {
                    client.postMessage({ type: 'PLAY_WOO_HOO' });
                }
            } catch {
                // Silencioso
            }
        }
    } catch (error) {
        console.warn('[SW] Error reproduciendo woo-hoo:', msg(error));
    }
};

// ============================================================
// 📌 PUSH
// ============================================================

self.addEventListener('push', (event) => {
    if (!event) return;

    let data = {};
    try {
        data = event.data ? event.data.json() : {};
    } catch (error) {
        console.warn('[SW] Error parseando datos push:', msg(error));
        data = {};
    }

    const title = data.title || '📢 Krusty Burger';
    const body = data.body || 'Actualización de tu pedido';
    const url = data.url || '/';

    const options = {
        body,
        icon: '/android-icon-192x192.png',
        badge: '/android-icon-72x72.png',
        vibrate: [200, 100, 200],
        data: { url, timestamp: Date.now() },
        actions: [{ action: 'ver', title: '👀 Ver pedido' }],
        requireInteraction: true,
        tag: 'pedido-update',
        renotify: true,
        silent: false,
    };

    event.waitUntil(
        (async () => {
            try {
                await playWooHoo();
                await sendMessageToAllClients(title, body, url);
            } catch (error) {
                console.warn('[SW] Error notificando clientes:', msg(error));
            }
            return self.registration.showNotification(title, options);
        })()
    );
});

// ============================================================
// 📌 CLICK EN NOTIFICACIÓN
// ============================================================

self.addEventListener('notificationclick', (event) => {
    if (!event) return;
    event.notification.close();

    const urlToOpen = event.notification?.data?.url || '/';

    event.waitUntil(
        (async () => {
            try {
                const clientList = await self.clients.matchAll({
                    type: 'window',
                    includeUncontrolled: true,
                });

                for (const client of clientList) {
                    try {
                        if (client.url === urlToOpen && client.focus) {
                            await client.focus();
                            return;
                        }
                    } catch {
                        // Continuar
                    }
                }

                if (self.clients.openWindow) {
                    await self.clients.openWindow(urlToOpen);
                }
            } catch (error) {
                console.warn('[SW] Error abriendo ventana:', msg(error));
                try {
                    if (self.clients.openWindow) {
                        await self.clients.openWindow('/');
                    }
                } catch {
                    // Silencioso
                }
            }
        })()
    );
});

// ============================================================
// 📌 MENSAJES DESDE EL CLIENTE
// ============================================================

self.addEventListener('message', (event) => {
    if (!event || !event.data) return;

    if (event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});