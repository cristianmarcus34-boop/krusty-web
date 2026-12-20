// components/AppInitializer.tsx
"use client";

import { useEffect, useState, useRef, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/authStore';
import { useCartStore } from '@/store/cartStore';
import {
    registrarServiceWorker,
    suscribirNotificaciones,
    limpiarSuscripcionesViejas,
} from '@/lib/notificaciones';

export default function AppInitializer() {
    const [mounted, setMounted] = useState(false);
    const { forzarActualizacion, user, isAuthenticated } = useAuthStore();
    const { setItems } = useCartStore();

    const suscribiendoUserRef = useRef<string | null>(null);
    const limpiandoRef = useRef(false);

    const cargarCarritoDesdeDB = useCallback(async (userId: string) => {
        try {
            const { data, error } = await supabase
                .from('carritos')
                .select('items')
                .eq('usuario_id', userId)
                .maybeSingle();

            if (!error && data?.items && data.items.length > 0) {
                setItems(data.items);
            }
        } catch {
            // Silencioso
        }
    }, [setItems]);

    const suscribirSeguro = useCallback(async (userId: string) => {
        if (!userId || suscribiendoUserRef.current === userId) return;
        suscribiendoUserRef.current = userId;
        try {
            await suscribirNotificaciones(userId);
        } catch {
            // Silencioso; el detalle debe loguearse en @/lib/notificaciones
        } finally {
            if (suscribiendoUserRef.current === userId) {
                suscribiendoUserRef.current = null;
            }
        }
    }, []);

    useEffect(() => {
        setMounted(true);

        const iniciarSesion = async () => {
            try {
                const { data: { session } } = await supabase.auth.getSession();

                if (session?.user) {
                    const { data: perfilData, error } = await supabase
                        .from('perfiles')
                        .select('*')
                        .eq('id', session.user.id)
                        .maybeSingle();

                    if (!error && perfilData) {
                        forzarActualizacion({
                            user: session.user,
                            perfil: perfilData || undefined,
                            session,
                        });
                        await cargarCarritoDesdeDB(session.user.id);
                    }
                }
            } catch {
                // Silencioso
            } finally {
                useAuthStore.setState({ isLoading: false, cargando: false });
            }
        };

        iniciarSesion();
    }, [cargarCarritoDesdeDB, forzarActualizacion]);

    useEffect(() => {
        if (!mounted || !user?.id) return;

        let cancelado = false;

        const initNotifications = async () => {
            try {
                const swRegistered = await registrarServiceWorker();
                if (!swRegistered || cancelado) return;

                if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                    await suscribirSeguro(user.id);
                }
            } catch {
                // Silencioso
            }
        };

        initNotifications();

        return () => {
            cancelado = true;
        };
    }, [mounted, user?.id, suscribirSeguro]);

    useEffect(() => {
        if (!mounted) return;

        const { data: { subscription } } = supabase.auth.onAuthStateChange(
            async (event, session) => {
                useAuthStore.setState({ isLoading: false, cargando: false });

                if (event === 'SIGNED_IN' && session?.user) {
                    const { data: perfilData, error } = await supabase
                        .from('perfiles')
                        .select('*')
                        .eq('id', session.user.id)
                        .maybeSingle();

                    if (!error && perfilData) {
                        forzarActualizacion({
                            user: session.user,
                            perfil: perfilData || undefined,
                            session,
                        });
                        await cargarCarritoDesdeDB(session.user.id);

                        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                            await suscribirSeguro(session.user.id);
                        }
                    }
                } else if (event === 'SIGNED_OUT') {
                    suscribiendoUserRef.current = null;
                    forzarActualizacion({ user: null, perfil: undefined, session: null });

                    const { clearCart } = useCartStore.getState();
                    clearCart();

                    localStorage.removeItem('krusty-cart-storage-v5');
                    localStorage.removeItem('krusty-auth-storage');
                    localStorage.removeItem('krusty-carrito-abierto');
                    localStorage.removeItem('krusty-customer-v5');
                    localStorage.removeItem('krusty_user_telefono');
                    localStorage.removeItem('ultimo_pedido_krusty');

                    useAuthStore.setState({
                        user: null,
                        perfil: null,
                        session: null,
                        isAuthenticated: false,
                        isLoading: false,
                        cargando: false,
                    });

                    useCartStore.setState({ items: [] });
                }
            }
        );

        return () => subscription.unsubscribe();
    }, [mounted, cargarCarritoDesdeDB, forzarActualizacion, suscribirSeguro]);

    useEffect(() => {
        const limpiarSesionCorrupta = async () => {
            try {
                const { data: { session }, error } = await supabase.auth.getSession();

                if (error && (
                    error.message?.includes('Invalid Refresh Token') ||
                    error.message?.includes('Refresh Token Not Found') ||
                    error.message?.includes('JWT expired') ||
                    error.message?.includes('session_not_found')
                )) {
                    console.warn('⚠️ [Auth] Token inválido o expirado, limpiando sesión...');

                    await supabase.auth.signOut();

                    localStorage.removeItem('krusty-auth-storage');
                    localStorage.removeItem('krusty-cart-storage-v5');
                    localStorage.removeItem('krusty-carrito-abierto');
                    localStorage.removeItem('krusty-customer-v5');

                    useAuthStore.setState({
                        user: null,
                        perfil: null,
                        session: null,
                        isAuthenticated: false,
                        isLoading: false,
                        cargando: false,
                    });

                    useCartStore.setState({ items: [] });

                    if (typeof window !== 'undefined') window.location.reload();
                }

                useAuthStore.setState({ isLoading: false, cargando: false });
            } catch (error) {
                console.error('❌ [Auth] Error limpiando sesión corrupta:', error);
                useAuthStore.setState({ isLoading: false, cargando: false });
            }
        };

        limpiarSesionCorrupta();

        const handleAuthError = (event: any) => {
            const errorMessage = event?.reason?.message || event?.error?.message || event?.message || '';
            if (
                errorMessage.includes('Invalid Refresh Token') ||
                errorMessage.includes('Refresh Token Not Found') ||
                errorMessage.includes('JWT expired')
            ) {
                console.warn('⚠️ [Auth] Error de autenticación detectado, limpiando...');
                limpiarSesionCorrupta();
            }
        };

        window.addEventListener('unhandledrejection', handleAuthError);
        window.addEventListener('error', handleAuthError);

        return () => {
            window.removeEventListener('unhandledrejection', handleAuthError);
            window.removeEventListener('error', handleAuthError);
        };
    }, []);

    useEffect(() => {
        if (!mounted) return;

        const mpRedirect = localStorage.getItem('krusty_mp_redirect');
        const mpTimestamp = localStorage.getItem('krusty_mp_timestamp');

        if (mpRedirect === 'true' && mpTimestamp) {
            const timeElapsed = Date.now() - parseInt(mpTimestamp, 10);

            if (timeElapsed > 3000) {
                console.log('🔙 [APP] Detectado retorno de Mercado Pago');

                localStorage.removeItem('krusty_mp_redirect');
                localStorage.removeItem('krusty_mp_timestamp');
                localStorage.removeItem('krusty-customer-v5');
                localStorage.removeItem('krusty_user_telefono');

                useAuthStore.setState({ isLoading: false, cargando: false });

                if (isAuthenticated && !user) window.location.reload();
            }
        }

        const handlePopState = () => {
            console.log('🔙 [APP] Evento popstate detectado');

            localStorage.removeItem('krusty_mp_redirect');
            localStorage.removeItem('krusty_mp_timestamp');
            localStorage.removeItem('krusty-customer-v5');
            localStorage.removeItem('krusty_user_telefono');

            useAuthStore.setState({ isLoading: false, cargando: false });
        };

        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, [mounted, isAuthenticated, user]);

    useEffect(() => {
        if (!mounted) return;

        const ejecutarLimpieza = async () => {
            if (limpiandoRef.current) return;
            limpiandoRef.current = true;
            try {
                await limpiarSuscripcionesViejas();
            } catch {
                // Silencioso
            } finally {
                limpiandoRef.current = false;
            }
        };

        const timeoutId = setTimeout(ejecutarLimpieza, 5000);
        const intervalo = setInterval(() => {
            if (document.visibilityState === 'visible') {
                ejecutarLimpieza();
            }
        }, 24 * 60 * 60 * 1000);

        return () => {
            clearTimeout(timeoutId);
            clearInterval(intervalo);
        };
    }, [mounted]);

    return null;
}