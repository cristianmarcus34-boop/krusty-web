// components/CartDrawer.tsx - VERSIÓN COMPLETA CON FALLBACK MANUAL DE DIRECCIÓN Y VARIANTES DINÁMICAS
"use client";

import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useCartStore } from '../store/cartStore';
import { useAuthStore } from '../store/authStore';
import { supabase } from '../lib/supabase';
import { useRouter } from 'next/navigation';
import LocationPicker from '@/components/LocationPicker';
import { calcularEnvio, ResultadoEnvio } from '@/services/deliveryService';
import { useGoogleMaps } from '@/lib/googleMapsLoader';
import { useBeneficios } from '../app/hooks/useBeneficios';
import { obtenerRecargoSuper, RECARGO_SUPER_DEFAULT } from '@/lib/recargoSuper';

declare global {
  interface Window {
    __whatsappInterval?: NodeJS.Timeout;
    gm_authFailure?: () => void;
  }
}

const ALIAS_TRANSFERENCIA = "krustyburger2025";
const DIRECCION_LOCAL = "CALLE 853 N° 1149, VILLA LA FLORIDA";
const MINIMO_ENVIO_GRATIS = 19000;

const MAX_DESCUENTO_TOTAL = 0.25;
const MINIMO_PARA_PUNTOS = 15000;

type VarianteBurger = 'regular' | 'super';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

function resolverVariante(
  item: any,
  recargoVigente: number
): { key: VarianteBurger; label: string; delta: number } {
  const raw = String(item?.variant ?? item?.variante ?? item?.tamano ?? '').toLowerCase();
  if (raw === 'super' || raw === 'súper') {
    return {
      key: 'super',
      label: 'Súper (125g · Fargo)',
      delta: recargoVigente,
    };
  }
  return {
    key: 'regular',
    label: 'Regular (85g · Sésamo)',
    delta: 0,
  };
}

export default function CartDrawer({ isOpen, onClose }: CartDrawerProps) {
  const router = useRouter();
  const { isLoaded, loadError } = useGoogleMaps();
  const [mounted, setMounted] = useState(false);

  const [recargoSuper, setRecargoSuper] = useState<number>(RECARGO_SUPER_DEFAULT);

  // Estado para fallback manual si Google Maps falla (ej. BillingNotEnabledMapError) o si el usuario lo elige
  const [mapsAuthError, setMapsAuthError] = useState(false);
  const [modoDireccionManual, setModoDireccionManual] = useState(false);

  const { items, total, clearCart, addItem, decreaseQuantity, setItems, mergeItems } = useCartStore();
  const [, setForceUpdate] = useState(0);

  const {
    user,
    perfil,
    actualizarPerfil,
    isAuthenticated,
    isLoading,
    forzarActualizacion,
  } = useAuthStore();

  const yaInicializado = useRef(false);
  const yaCargadoPuntos = useRef(false);
  const ultimoUserId = useRef<string | null>(null);
  const yaSincronizadoCarrito = useRef(false);

  const [puntosAUsar, setPuntosAUsar] = useState(0);
  const [descuentoPorPuntos, setDescuentoPorPuntos] = useState(0);
  const [mostrarSelectorPuntos, setMostrarSelectorPuntos] = useState(false);
  const [puntosDisponibles, setPuntosDisponibles] = useState(0);
  const [cargandoPuntos, setCargandoPuntos] = useState(false);
  const [errorPuntos, setErrorPuntos] = useState<string | null>(null);

  const [mostrarModalWhatsApp, setMostrarModalWhatsApp] = useState(false);
  const [mpUrl, setMpUrl] = useState('');
  const [mensajeWhatsApp, setMensajeWhatsApp] = useState('');
  const [numeroTelefonoWhatsApp, setNumeroTelefonoWhatsApp] = useState('');

  // Cargar recargo_super vigente desde DB al abrir el drawer o montar
  useEffect(() => {
    if (!isOpen && mounted) return;
    let activo = true;
    obtenerRecargoSuper({ force: true }).then((valor) => {
      if (activo) setRecargoSuper(valor);
    });
    return () => {
      activo = false;
    };
  }, [isOpen, mounted]);

  // Detectar errores de facturación/autenticación de Google Maps en tiempo de ejecución
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const prevHandler = window.gm_authFailure;
    window.gm_authFailure = () => {
      console.warn('⚠️ [MAPS] Google Maps sin facturación o API inválida. Activando modo dirección manual.');
      setMapsAuthError(true);
      setModoDireccionManual(true);
      if (typeof prevHandler === 'function') prevHandler();
    };

    return () => {
      window.gm_authFailure = prevHandler;
    };
  }, []);

  useEffect(() => {
    if (loadError) {
      setMapsAuthError(true);
      setModoDireccionManual(true);
    }
  }, [loadError]);

  const usarDireccionManual = mapsAuthError || Boolean(loadError) || modoDireccionManual;

  const cargarPuntosDelUsuario = useCallback(
    async (forzarRecarga = false) => {
      const userId = user?.id;
      if (!userId) return;
      if (!forzarRecarga && yaCargadoPuntos.current && ultimoUserId.current === userId) return;

      setCargandoPuntos(true);
      setErrorPuntos(null);

      try {
        const { data, error } = await supabase
          .from('perfiles')
          .select('puntos_disponibles, puntos_acumulados')
          .eq('id', userId)
          .maybeSingle();

        if (error) {
          console.error('❌ [CARRITO] Error cargando puntos:', error);
          setErrorPuntos(`Error: ${error.message || 'Error desconocido'}`);
          setPuntosDisponibles(0);
          setCargandoPuntos(false);
          return;
        }

        if (data) {
          setPuntosDisponibles(data.puntos_disponibles || 0);
          yaCargadoPuntos.current = true;
          ultimoUserId.current = userId;

          if (perfil && perfil.puntos_disponibles !== data.puntos_disponibles) {
            const perfilActualizado = { ...perfil, ...data };
            await actualizarPerfil(perfilActualizado);
          }
        }
      } catch (error) {
        console.error('❌ [CARRITO] Error inesperado:', error);
        setErrorPuntos('Error inesperado al cargar puntos');
        setPuntosDisponibles(0);
      } finally {
        setCargandoPuntos(false);
      }
    },
    [user?.id, perfil, actualizarPerfil]
  );

  const guardarCarritoEnDB = useCallback(async (userId: string, itemsCarrito: any[]) => {
    try {
      if (!userId || itemsCarrito.length === 0) return;

      const { error } = await supabase
        .from('carritos')
        .upsert({
          usuario_id: userId,
          items: itemsCarrito,
          updated_at: new Date().toISOString()
        }, { onConflict: 'usuario_id' });

      if (error) {
        console.error('❌ [CARRITO] Error guardando carrito:', error);
      }
    } catch (error) {
      console.error('❌ [CARRITO] Error en guardarCarritoEnDB:', error);
    }
  }, []);

  const cargarCarritoDesdeDB = useCallback(async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('carritos')
        .select('items')
        .eq('usuario_id', userId)
        .maybeSingle();

      if (error) {
        console.error('❌ [CARRITO] Error cargando carrito:', error);
        return null;
      }

      if (data?.items && data.items.length > 0) return data.items;
      return null;
    } catch (error) {
      console.error('❌ [CARRITO] Error en cargarCarritoDesdeDB:', error);
      return null;
    }
  }, []);

  const sincronizarCarritoConDB = useCallback(async (userId: string) => {
    try {
      if (!userId) return;
      if (yaSincronizadoCarrito.current && ultimoUserId.current === userId) return;

      const carritoLocal = items;
      const tieneItemsLocales = carritoLocal.length > 0;
      const carritoDB = await cargarCarritoDesdeDB(userId);

      if (carritoDB && carritoDB.length > 0 && tieneItemsLocales) {
        mergeItems(carritoDB);
        yaSincronizadoCarrito.current = true;
        ultimoUserId.current = userId;
        const itemsFusionados = useCartStore.getState().items;
        await guardarCarritoEnDB(userId, itemsFusionados);
      } else if (carritoDB && carritoDB.length > 0) {
        setItems(carritoDB);
        yaSincronizadoCarrito.current = true;
        ultimoUserId.current = userId;
      } else if (tieneItemsLocales) {
        await guardarCarritoEnDB(userId, carritoLocal);
        yaSincronizadoCarrito.current = true;
        ultimoUserId.current = userId;
      } else {
        yaSincronizadoCarrito.current = true;
        ultimoUserId.current = userId;
      }

      setForceUpdate(prev => prev + 1);
    } catch (error) {
      console.error('❌ [CARRITO] Error en sincronizarCarritoConDB:', error);
    }
  }, [items, cargarCarritoDesdeDB, guardarCarritoEnDB, setItems, mergeItems]);

  useEffect(() => {
    if (yaInicializado.current) return;
    yaInicializado.current = true;

    const verificarYForzarAuth = async () => {
      try {
        const { data: { session: supabaseSession } } = await supabase.auth.getSession();

        if (supabaseSession?.user) {
          const { data: perfilData, error } = await supabase
            .from('perfiles')
            .select('*')
            .eq('id', supabaseSession.user.id)
            .maybeSingle();

          if (error) {
            console.error('❌ [FIX] Error cargando perfil:', error);
            setErrorPuntos(`Error al cargar perfil: ${error.message}`);
            return;
          }

          if (perfilData && forzarActualizacion) {
            forzarActualizacion({
              user: supabaseSession.user,
              perfil: perfilData,
              session: supabaseSession,
            });
            setPuntosDisponibles(perfilData.puntos_disponibles || 0);
            yaCargadoPuntos.current = true;
            ultimoUserId.current = supabaseSession.user.id;
            await sincronizarCarritoConDB(supabaseSession.user.id);
          }
        }
      } catch (error) {
        console.error('❌ [FIX] Error:', error);
        setErrorPuntos('Error al verificar autenticación');
      }
    };

    verificarYForzarAuth();
  }, [forzarActualizacion, sincronizarCarritoConDB]);

  useEffect(() => {
    if (isAuthenticated && user?.id && items.length > 0) {
      const timeoutId = setTimeout(() => {
        guardarCarritoEnDB(user.id, items);
      }, 500);
      return () => clearTimeout(timeoutId);
    }
  }, [items, isAuthenticated, user?.id, guardarCarritoEnDB]);

  useEffect(() => {
    if (isOpen && isAuthenticated && user?.id) {
      if (ultimoUserId.current !== user.id || !yaCargadoPuntos.current) {
        yaCargadoPuntos.current = false;
        cargarPuntosDelUsuario(true);
      }
    }
  }, [isOpen, isAuthenticated, user?.id, cargarPuntosDelUsuario]);

  useEffect(() => {
    return () => {
      if (window.__whatsappInterval) {
        clearInterval(window.__whatsappInterval);
      }
    };
  }, []);

  const {
    nivel,
    beneficios,
    descripcionBeneficios,
  } = useBeneficios(perfil?.puntos_acumulados || 0, user?.id);

  const [isSending, setIsSending] = useState(false);
  const [montoEfectivo, setMontoEfectivo] = useState('');
  const [copied, setCopied] = useState(false);
  const [procesandoPagoMP, setProcesandoPagoMP] = useState(false);

  const [calculandoEnvio, setCalculandoEnvio] = useState(false);
  const [resultadoEnvio, setResultadoEnvio] = useState<ResultadoEnvio | null>(null);
  const [ubicacionSeleccionada, setUbicacionSeleccionada] = useState<{
    direccion: string;
    lat: number;
    lng: number;
  } | null>(null);

  const [customer, setCustomer] = useState({
    nombre: '',
    calleAltura: '',
    barrioLocalidad: '',
    telefono: '',
    metodoPago: 'Efectivo',
    tipoEntrega: 'Delivery',
    notes: '',
  });

  useEffect(() => {
    setMounted(true);
    const saved = localStorage.getItem('krusty-customer-v5');

    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setCustomer((prev) => ({
          ...prev,
          ...parsed,
          nombre: parsed.nombre || prev.nombre,
          telefono: parsed.telefono || prev.telefono,
        }));

        if (parsed.calleAltura) {
          setUbicacionSeleccionada({
            direccion: parsed.calleAltura,
            lat: 0,
            lng: 0,
          });
        }
      } catch (e) {
        console.error('Error al cargar datos guardados:', e);
      }
    }

    if (perfil) {
      setCustomer((prev) => ({
        ...prev,
        nombre: perfil.nombre_cliente || prev.nombre,
        telefono: perfil.telefono || prev.telefono,
      }));
    }
  }, [perfil]);

  useEffect(() => {
    document.body.style.overflow = isOpen ? 'hidden' : 'unset';
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [isOpen]);

  // Calcular envío solo cuando hay coordenadas reales del mapa (y no estamos en modo manual puro)
  useEffect(() => {
    const calcular = async () => {
      if (usarDireccionManual) {
        setResultadoEnvio(null);
        setCalculandoEnvio(false);
        return;
      }

      if (!ubicacionSeleccionada || customer.tipoEntrega !== 'Delivery') {
        setResultadoEnvio(null);
        return;
      }

      if (ubicacionSeleccionada.direccion.trim().length < 5) {
        setResultadoEnvio(null);
        return;
      }

      setCalculandoEnvio(true);

      try {
        const resultado = await calcularEnvio(ubicacionSeleccionada);
        setResultadoEnvio(resultado);
      } catch (error) {
        console.error('Error calculando envío:', error);
        setResultadoEnvio({
          disponible: false,
          precio: 0,
          distancia_km: 0,
          tiempo_minutos: 0,
          mensaje: 'Error al calcular la distancia del envío.',
        });
      } finally {
        setCalculandoEnvio(false);
      }
    };

    const timer = setTimeout(calcular, 600);
    return () => clearTimeout(timer);
  }, [ubicacionSeleccionada, customer.tipoEntrega, usarDireccionManual]);

  const getPrecioUnitarioAjustado = useCallback(
    (item: any): number => {
      const variante = resolverVariante(item, recargoSuper);
      const precioGuardado = Number(item.precioUnitarioTotal ?? item.precio ?? 0) || 0;
      if (variante.key !== 'super') return precioGuardado;

      const deltaAnterior =
        typeof item.variantDelta === 'number' && Number.isFinite(item.variantDelta)
          ? item.variantDelta
          : recargoSuper;
      const baseSinDelta = Math.max(0, precioGuardado - deltaAnterior);
      return baseSinDelta + recargoSuper;
    },
    [recargoSuper]
  );

  const subtotal = useMemo(
    () =>
      items.reduce(
        (acc: number, item: any) => acc + getPrecioUnitarioAjustado(item) * item.quantity,
        0
      ),
    [items, getPrecioUnitarioAjustado]
  );

  const descuentoNivelAplicado = useMemo(() => {
    if (items.length === 0) return 0;
    if (!beneficios || beneficios.descuento === 0) return 0;
    return subtotal * (beneficios.descuento / 100);
  }, [subtotal, beneficios, items.length]);

  const envioGratisAplicado = useMemo(() => subtotal >= MINIMO_ENVIO_GRATIS, [subtotal]);

  const faltaParaEnvioGratis = useMemo(() => {
    if (subtotal >= MINIMO_ENVIO_GRATIS) return 0;
    return MINIMO_ENVIO_GRATIS - subtotal;
  }, [subtotal]);

  const progresoEnvioGratis = useMemo(() => {
    if (subtotal >= MINIMO_ENVIO_GRATIS) return 100;
    return Math.min((subtotal / MINIMO_ENVIO_GRATIS) * 100, 99);
  }, [subtotal]);

  const costoEnvio = useMemo(() => {
    if (customer.tipoEntrega === 'Retiro') return 0;
    if (subtotal >= MINIMO_ENVIO_GRATIS) return 0;
    if (usarDireccionManual) return 0;
    if (resultadoEnvio?.disponible) return resultadoEnvio.precio;
    return null;
  }, [customer.tipoEntrega, resultadoEnvio, subtotal, usarDireccionManual]);

  const puedeUsarPuntos = useMemo(() => {
    return isAuthenticated && puntosDisponibles > 0 && subtotal >= MINIMO_PARA_PUNTOS;
  }, [isAuthenticated, puntosDisponibles, subtotal]);

  const faltaParaUsarPuntos = useMemo(() => {
    if (subtotal >= MINIMO_PARA_PUNTOS) return 0;
    return MINIMO_PARA_PUNTOS - subtotal;
  }, [subtotal]);

  const maxDescuentoTotalPermitido = useMemo(() => Math.floor(subtotal * MAX_DESCUENTO_TOTAL), [subtotal]);

  const maxDescuentoDisponibleParaPuntos = useMemo(
    () => Math.max(0, maxDescuentoTotalPermitido - descuentoNivelAplicado),
    [maxDescuentoTotalPermitido, descuentoNivelAplicado]
  );

  const maxPuntosPermitidos = useMemo(() => {
    if (!puedeUsarPuntos) return 0;
    return Math.min(puntosDisponibles, maxDescuentoDisponibleParaPuntos);
  }, [puedeUsarPuntos, puntosDisponibles, maxDescuentoDisponibleParaPuntos]);

  const calcularDescuentoPorPuntos = useCallback(
    (puntos: number) => Math.min(Math.max(0, Math.floor(puntos)), maxDescuentoDisponibleParaPuntos),
    [maxDescuentoDisponibleParaPuntos]
  );

  const handlePuntosChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const valor = e.target.value;
      if (valor === '') {
        setPuntosAUsar(0);
        setDescuentoPorPuntos(0);
        return;
      }
      let puntos = Number(valor);
      if (!Number.isFinite(puntos)) puntos = 0;
      puntos = Math.min(Math.max(0, Math.floor(puntos)), maxPuntosPermitidos);
      setPuntosAUsar(puntos);
      setDescuentoPorPuntos(calcularDescuentoPorPuntos(puntos));
    },
    [maxPuntosPermitidos, calcularDescuentoPorPuntos]
  );

  const usarTodosLosPuntos = useCallback(() => {
    const puntos = maxPuntosPermitidos;
    setPuntosAUsar(puntos);
    setDescuentoPorPuntos(calcularDescuentoPorPuntos(puntos));
  }, [maxPuntosPermitidos, calcularDescuentoPorPuntos]);

  const resetearPuntos = useCallback(() => {
    setPuntosAUsar(0);
    setDescuentoPorPuntos(0);
  }, []);

  useEffect(() => {
    if (puntosAUsar <= maxPuntosPermitidos) return;
    setPuntosAUsar(maxPuntosPermitidos);
    setDescuentoPorPuntos(calcularDescuentoPorPuntos(maxPuntosPermitidos));
  }, [puntosAUsar, maxPuntosPermitidos, calcularDescuentoPorPuntos]);

  const descuentoFinalAplicado = useMemo(
    () => Math.min(descuentoNivelAplicado + descuentoPorPuntos, maxDescuentoTotalPermitido),
    [descuentoNivelAplicado, descuentoPorPuntos, maxDescuentoTotalPermitido]
  );

  const montoTotalFinal = useMemo(() => {
    const envio = costoEnvio === null ? 0 : costoEnvio;
    return Math.max(0, subtotal + envio - descuentoFinalAplicado);
  }, [subtotal, costoEnvio, descuentoFinalAplicado]);

  const vuelto = useMemo(() => {
    const paga = parseFloat(montoEfectivo);
    return !isNaN(paga) && paga > montoTotalFinal ? paga - montoTotalFinal : 0;
  }, [montoEfectivo, montoTotalFinal]);

  const isFormValid = useMemo(() => {
    const hasName = customer.nombre.trim().length >= 2;
    const hasValidPhone = /^[0-9]{8,16}$/.test(customer.telefono.replace(/\s/g, ''));

    if (customer.tipoEntrega === 'Delivery') {
      const hasDireccion = customer.calleAltura.trim().length >= 5;
      if (!hasDireccion) return false;

      if (!usarDireccionManual) {
        const isDeliveryAvailable = resultadoEnvio?.disponible ?? false;
        if (!isDeliveryAvailable) return false;
      }
    }

    if (customer.metodoPago === 'Efectivo') {
      const pagaCon = parseFloat(montoEfectivo);
      const montoValido = !isNaN(pagaCon) && pagaCon >= montoTotalFinal;
      if (!montoValido) return false;
    }

    return hasName && hasValidPhone;
  }, [customer, montoEfectivo, montoTotalFinal, resultadoEnvio, usarDireccionManual]);

  const handleCopyAlias = () => {
    navigator.clipboard.writeText(ALIAS_TRANSFERENCIA);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleLocationSelect = useCallback((direccion: string, lat: number, lng: number) => {
    setUbicacionSeleccionada({ direccion, lat, lng });
    setCustomer((prev) => ({ ...prev, calleAltura: direccion }));
  }, []);

  const formatearDireccionDelivery = useCallback(() => {
    const base = customer.calleAltura.trim().toUpperCase();
    const barrio = customer.barrioLocalidad.trim().toUpperCase();
    if (usarDireccionManual && barrio) {
      return `${base} (${barrio})`;
    }
    return base;
  }, [customer.calleAltura, customer.barrioLocalidad, usarDireccionManual]);

  const handleClearCart = useCallback(() => {
    if (items.length === 0) return;
    if (window.confirm('🤡 ¿Estás seguro de vaciar todo el carrito?')) {
      clearCart();
      if (isAuthenticated && user?.id) guardarCarritoEnDB(user.id, []);
      setForceUpdate(prev => prev + 1);
    }
  }, [items.length, clearCart, isAuthenticated, user?.id, guardarCarritoEnDB]);

  const irAIniciarSesion = useCallback(() => {
    localStorage.setItem('krusty-carrito-abierto', 'true');
    onClose();
    setTimeout(() => router.push('/login'), 300);
  }, [onClose, router]);

  const obtenerUsuarioParaPedido = async (): Promise<string | null> => {
    try {
      const { data: { session }, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (!session?.user?.id) {
        irAIniciarSesion();
        return null;
      }
      return session.user.id;
    } catch (error) {
      console.error('❌ Error verificando sesión antes del pedido:', error);
      alert('No pudimos verificar tu sesión. Iniciá sesión y volvé a intentar.');
      return null;
    }
  };

  const textoEnvioResumen = useMemo(() => {
    if (customer.tipoEntrega === 'Retiro') return 'N/A';
    if (envioGratisAplicado) return 'GRATIS 🎁';
    if (usarDireccionManual) return 'A confirmar (dirección manual)';
    if (costoEnvio === null) return '📍 Seleccioná ubicación';
    if (costoEnvio === 0) return 'GRATIS';
    return `$${costoEnvio.toLocaleString('es-AR')}`;
  }, [customer.tipoEntrega, envioGratisAplicado, usarDireccionManual, costoEnvio]);

  const buildItemsPayload = useCallback(
    () =>
      items.map((item: any) => {
        const variante = resolverVariante(item, recargoSuper);
        const unitPriceAjustado = getPrecioUnitarioAjustado(item);
        const extras = (item.extrasElegidos || []).map((e: any) => ({
          id: e.id ?? null,
          nombre: e.nombre,
        }));
        return {
          id: item.cartId ?? item.id ?? null,
          productId: item.id ?? item.producto_id ?? null,
          title: item.nombre,
          nombre: item.nombre,
          variant: variante.key,
          variantLabel: variante.label,
          variantDelta: variante.delta,
          extras,
          quantity: item.quantity,
          unit_price: unitPriceAjustado,
          currency_id: 'ARS',
        };
      }),
    [items, recargoSuper, getPrecioUnitarioAjustado]
  );

  const handlePagarConMP = async () => {
    const userId = await obtenerUsuarioParaPedido();
    if (!userId) return;

    if (!isFormValid) {
      alert('🤡 ¡Completá tus datos y verificá la ubicación de entrega!');
      return;
    }

    setProcesandoPagoMP(true);

    try {
      const recargoFresco = await obtenerRecargoSuper({ force: true });
      setRecargoSuper(recargoFresco);

      localStorage.setItem('krusty-customer-v5', JSON.stringify(customer));
      localStorage.setItem('krusty_user_telefono', customer.telefono);

      const direccionCompleta =
        customer.tipoEntrega === 'Delivery'
          ? formatearDireccionDelivery()
          : `🏠 RETIRO POR LOCAL (${DIRECCION_LOCAL})`;

      const itemsPayload = buildItemsPayload();
      const itemsResumenDB = itemsPayload
        .map((i) => `${i.quantity}x ${i.title} [${i.variant === 'super' ? 'SÚPER' : 'REGULAR'}]`)
        .join(', ');

      const pedidoData = {
        cliente_nombre: customer.nombre,
        direccion: direccionCompleta,
        telefono: customer.telefono,
        metodo_pago: 'Mercado Pago (Pendiente)',
        tipo_entrega: customer.tipoEntrega,
        total: montoTotalFinal,
        total_parcial: subtotal,
        costo_envio: costoEnvio ?? 0,
        estado: 'pago_pendiente',
        resumenes_de_elementos: itemsResumenDB,
        items_json: itemsPayload,
        notas: customer.notes || null,
        id_de_usuario: userId,
        puntos_usados: puntosAUsar,
        lat_cliente: !usarDireccionManual ? ubicacionSeleccionada?.lat || null : null,
        lng_cliente: !usarDireccionManual ? ubicacionSeleccionada?.lng || null : null,
        distancia_km: !usarDireccionManual ? resultadoEnvio?.distancia_km || null : null,
        tiempo_estimado: !usarDireccionManual ? resultadoEnvio?.tiempo_minutos || null : null,
        descuento_puntos: descuentoPorPuntos,
      };

      const { data: pedidoGuardado, error } = await supabase
        .from('pedidos')
        .insert([pedidoData])
        .select()
        .maybeSingle();

      if (error || !pedidoGuardado) {
        console.error('❌ Error al guardar pedido:', error);
        throw new Error(`Error al guardar pedido: ${error?.message || 'sin respuesta'}`);
      }

      const infoPedido = { id: pedidoGuardado.id, fecha: new Date().getTime() };
      localStorage.setItem('ultimo_pedido_krusty', JSON.stringify(infoPedido));

      const numeroTelefono = '5491138305837';
      const baseUrl = typeof window !== 'undefined' ? window.location.origin : '';
      const linkSeguimiento = `${baseUrl}/pedido/${pedidoGuardado.id}`;

      const mensaje = encodeURIComponent(
        `🤡 *NUEVO PEDIDO - KRUSTY BURGER*\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `📍 *SEGUÍ TU PEDIDO AQUÍ:* \n${linkSeguimiento}\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `👤 *CLIENTE:* ${customer.nombre.toUpperCase()}\n` +
        `📞 *TEL:* ${customer.telefono}\n` +
        `🚀 *MODO:* ${customer.tipoEntrega.toUpperCase()}\n` +
        `📍 *DIR:* ${direccionCompleta}${usarDireccionManual && customer.tipoEntrega === 'Delivery' ? ' _(Manual)_' : ''}\n` +
        `💳 *PAGO:* Mercado Pago\n` +
        (customer.notes ? `📝 *NOTAS:* ${customer.notes}\n` : '') +
        (descuentoNivelAplicado > 0 ? `🎯 *DESCUENTO ${nivel?.nombre?.toUpperCase()}:* ${beneficios?.descuento}% (-$${descuentoNivelAplicado.toLocaleString('es-AR')}) (${nivel?.icono || '⭐'})\n` : '') +
        (envioGratisAplicado ? `🆓 *ENVÍO GRATIS* (${subtotal >= MINIMO_ENVIO_GRATIS ? 'por superar $19.000' : `Beneficio ${nivel?.nombre || ''}`})\n` : '') +
        (descuentoPorPuntos > 0 ? `⭐ *PUNTOS USADOS:* ${puntosAUsar} pts (-$${descuentoPorPuntos.toLocaleString('es-AR')})\n` : '') +
        (descuentoNivelAplicado > 0 && descuentoPorPuntos > 0 ? `ℹ️ *Descuento acumulado limitado al 25% del subtotal*\n` : '') +
        `━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        itemsPayload.map((item) => {
          const extrasMsj = item.extras.length
            ? item.extras.map((e: any) => `\n   └ + ${e.nombre}`).join('')
            : '';
          const tamLabel = item.variant === 'super' ? 'SÚPER' : 'REGULAR';
          return (
            `🍔 *${item.quantity}x* ${item.title.toUpperCase()} (${tamLabel})${extrasMsj}\n` +
            `💰 Subtotal: $${(item.unit_price * item.quantity).toLocaleString('es-AR')}`
          );
        }).join('\n\n') +
        `\n\n━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `💵 *SUBTOTAL:* $${subtotal.toLocaleString('es-AR')}\n` +
        (descuentoNivelAplicado > 0 ? `🎯 *DESCUENTO ${nivel?.nombre} (${beneficios?.descuento}%):* -$${descuentoNivelAplicado.toLocaleString('es-AR')}\n` : '') +
        (descuentoPorPuntos > 0 ? `⭐ *PUNTOS (${puntosAUsar.toLocaleString('es-AR')} pts):* -$${descuentoPorPuntos.toLocaleString('es-AR')}\n` : '') +
        `🛵 *ENVÍO:* ${textoEnvioResumen}\n` +
        `💰 *TOTAL: $${montoTotalFinal.toLocaleString('es-AR')}*\n\n` +
        `🟡 *ESTADO:* ⏳ Pago pendiente (Mercado Pago)\n` +
        `🔔 *El pedido se confirmará automáticamente al pagar*\n\n` +
        `🤡 _¡Gracias por elegir al payaso!_`
      );

      const response = await fetch('/api/mercadopago/create-preference', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: pedidoGuardado.id,
          items: itemsPayload,
          shippingCost: costoEnvio ?? 0,
          customer: {
            nombre: customer.nombre,
            telefono: customer.telefono,
            direccion: direccionCompleta,
          },
        }),
      });

      const data = await response.json();

      if (typeof window !== 'undefined' && data.init_point) {
        setMpUrl(data.init_point);
        setMensajeWhatsApp(mensaje);
        setNumeroTelefonoWhatsApp(numeroTelefono);
        setMostrarModalWhatsApp(true);
      } else {
        alert('❌ Error al generar el checkout de Mercado Pago.');
      }
    } catch (error) {
      console.error('Error con Mercado Pago:', error);
      alert('❌ Error al procesar el pago. Intentá de nuevo.');
    } finally {
      setProcesandoPagoMP(false);
    }
  };

  const handleCheckout = async () => {
    if (customer.metodoPago === 'Mercado Pago') {
      return handlePagarConMP();
    }

    const userId = await obtenerUsuarioParaPedido();
    if (!userId) return;

    if (!isFormValid) {
      alert('🤡 ¡Krusty dice que faltan datos o tu ubicación no tiene cobertura!');
      return;
    }

    setIsSending(true);

    try {
      await obtenerRecargoSuper({ force: true });

      localStorage.setItem('krusty-customer-v5', JSON.stringify(customer));
      localStorage.setItem('krusty_user_telefono', customer.telefono);

      const direccionCompleta =
        customer.tipoEntrega === 'Delivery'
          ? formatearDireccionDelivery()
          : `🏠 RETIRO POR LOCAL (${DIRECCION_LOCAL})`;

      let detallePago = customer.metodoPago;

      if (customer.metodoPago === 'Efectivo') {
        detallePago = `Efectivo (Paga con: $${montoEfectivo || montoTotalFinal}${vuelto > 0 ? ` | Vuelto: $${vuelto}` : ' - Justo'})`;
      } else if (customer.metodoPago === 'Transferencia') {
        detallePago = `Transferencia Manual (Alias: ${ALIAS_TRANSFERENCIA})`;
      }

      const itemsPayload = buildItemsPayload();
      const itemsResumenDB = itemsPayload
        .map((i) => {
          const extras = i.extras.length
            ? ` (+${i.extras.map((e: any) => e.nombre).join(', ')})`
            : '';
          const tam = i.variant === 'super' ? 'SÚPER' : 'REGULAR';
          return `${i.quantity}x ${i.title} [${tam}]${extras}`;
        })
        .join(', ');

      const pedidoData = {
        cliente_nombre: customer.nombre,
        direccion: direccionCompleta,
        telefono: customer.telefono,
        metodo_pago: detallePago,
        tipo_entrega: customer.tipoEntrega,
        total: montoTotalFinal,
        total_parcial: subtotal,
        costo_envio: costoEnvio ?? 0,
        estado: customer.metodoPago === 'Transferencia' ? 'pago_pendiente' : 'pendiente',
        resumenes_de_elementos: itemsResumenDB,
        items_json: itemsPayload,
        notas: customer.notes || null,
        id_de_usuario: userId,
        puntos_usados: puntosAUsar,
        lat_cliente: !usarDireccionManual ? ubicacionSeleccionada?.lat || null : null,
        lng_cliente: !usarDireccionManual ? ubicacionSeleccionada?.lng || null : null,
        distancia_km: !usarDireccionManual ? resultadoEnvio?.distancia_km || null : null,
        tiempo_estimado: !usarDireccionManual ? resultadoEnvio?.tiempo_minutos || null : null,
        monto_pago: customer.metodoPago === 'Efectivo' && montoEfectivo ? parseFloat(montoEfectivo) : null,
        vuelto: customer.metodoPago === 'Efectivo' && vuelto > 0 ? vuelto : null,
        descuento_puntos: descuentoPorPuntos,
      };

      const { data: pedidoGuardado, error } = await supabase
        .from('pedidos')
        .insert([pedidoData])
        .select()
        .maybeSingle();

      if (error || !pedidoGuardado) {
        console.error('❌ Error al guardar pedido:', error);
        throw new Error(`Error al guardar pedido: ${error?.message || 'sin respuesta'}`);
      }

      if (puntosAUsar > 0 && userId && customer.metodoPago === 'Efectivo') {
        const nuevosPuntos = Math.max(0, puntosDisponibles - puntosAUsar);
        const { error: errorPuntos } = await supabase
          .from('perfiles')
          .update({ puntos_disponibles: nuevosPuntos })
          .eq('id', userId);

        if (errorPuntos) {
          console.error('❌ Error descontando puntos:', errorPuntos);
        } else {
          setPuntosDisponibles(nuevosPuntos);
          if (actualizarPerfil) {
            await actualizarPerfil({ puntos_disponibles: nuevosPuntos });
          }
        }
      }

      const infoPedido = { id: pedidoGuardado.id, fecha: new Date().getTime() };
      localStorage.setItem('ultimo_pedido_krusty', JSON.stringify(infoPedido));

      const numeroTelefono = '5491138305837';
      const baseUrl = typeof window !== 'undefined' ? window.location.origin : '';
      const linkSeguimiento = `${baseUrl}/pedido/${pedidoGuardado.id}`;

      const mensaje = encodeURIComponent(
        `🤡 *NUEVO PEDIDO - KRUSTY BURGER*\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `📍 *SEGUÍ TU PEDIDO AQUÍ:* \n${linkSeguimiento}\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `👤 *CLIENTE:* ${customer.nombre.toUpperCase()}\n` +
        `📞 *TEL:* ${customer.telefono}\n` +
        `🚀 *MODO:* ${customer.tipoEntrega.toUpperCase()}\n` +
        `📍 *DIR:* ${direccionCompleta}${usarDireccionManual && customer.tipoEntrega === 'Delivery' ? ' _(Manual)_' : ''}\n` +
        `💳 *PAGO:* ${detallePago}\n` +
        (customer.notes ? `📝 *NOTAS:* ${customer.notes}\n` : '') +
        (descuentoNivelAplicado > 0 ? `🎯 *DESCUENTO ${nivel?.nombre?.toUpperCase()}:* ${beneficios?.descuento}% (-$${descuentoNivelAplicado.toLocaleString('es-AR')}) (${nivel?.icono || '⭐'})\n` : '') +
        (envioGratisAplicado ? `🆓 *ENVÍO GRATIS* (${subtotal >= MINIMO_ENVIO_GRATIS ? 'por superar $19.000' : `Beneficio ${nivel?.nombre || ''}`})\n` : '') +
        (descuentoPorPuntos > 0 ? `⭐ *PUNTOS USADOS:*  ${puntosAUsar} pts (-$${descuentoPorPuntos.toLocaleString('es-AR')})\n` : '') +
        (descuentoNivelAplicado > 0 && descuentoPorPuntos > 0 ? `ℹ️ *Descuento acumulado limitado al 25% del subtotal*\n` : '') +
        `━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        itemsPayload.map((item) => {
          const extrasMsj = item.extras.length
            ? item.extras.map((e: any) => `\n   └ + ${e.nombre}`).join('')
            : '';
          const tamLabel = item.variant === 'super' ? 'SÚPER' : 'REGULAR';
          return (
            `🍔 *${item.quantity}x* ${item.title.toUpperCase()} (${tamLabel})${extrasMsj}\n` +
            `💰 Subtotal: $${(item.unit_price * item.quantity).toLocaleString('es-AR')}`
          );
        }).join('\n\n') +
        `\n\n━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `💵 *SUBTOTAL:* $${subtotal.toLocaleString('es-AR')}\n` +
        (descuentoNivelAplicado > 0 ? `🎯 *DESCUENTO ${nivel?.nombre} (${beneficios?.descuento}%):* -$${descuentoNivelAplicado.toLocaleString('es-AR')}\n` : '') +
        (descuentoPorPuntos > 0 ? `⭐ *PUNTOS (${puntosAUsar.toLocaleString('es-AR')} pts):* -$${descuentoPorPuntos.toLocaleString('es-AR')}\n` : '') +
        `🛵 *ENVÍO:* ${textoEnvioResumen}\n` +
        `💰 *TOTAL: $${montoTotalFinal.toLocaleString('es-AR')}*\n\n` +
        (customer.metodoPago === 'Transferencia' ? `🏦 *ALIAS:* ${ALIAS_TRANSFERENCIA}\n` : '') +
        `🤡 _¡Gracias por elegir al payaso!_`
      );

      clearCart();
      onClose();

      if (typeof window !== 'undefined') {
        window.open(`https://wa.me/${numeroTelefono}?text=${mensaje}`, '_blank');
      }

      router.push('/gracias');
    } catch (e) {
      console.error('❌ Error en handleCheckout:', e);
      let errorMessage = '❌ Error procesando el pedido.';
      if (e instanceof Error) errorMessage += `\n\n${e.message}`;
      alert(errorMessage);
    } finally {
      setIsSending(false);
    }
  };

  if (!mounted) return null;

  const isAuthLoading = isLoading && !isAuthenticated;
  const checkoutDisabled =
    items.length === 0 ||
    isSending ||
    procesandoPagoMP ||
    isAuthLoading ||
    (isAuthenticated && !isFormValid);

  return (
    <>
      <div
        className={`fixed inset-0 bg-zinc-950/50 z-[120] backdrop-blur-sm transition-all duration-300 ${isOpen ? 'opacity-100 visible' : 'opacity-0 invisible'
          }`}
        onClick={onClose}
      />

      <div className="fixed inset-0 z-[130] overflow-hidden pointer-events-none">
        <div
          className={`absolute inset-y-0 right-0 flex flex-col h-dvh max-h-dvh overflow-hidden bg-white dark:bg-[#16161A] shadow-2xl transform transition-transform duration-300 ease-out pointer-events-auto ${isOpen ? 'translate-x-0' : 'translate-x-full'
            } w-full sm:max-w-md lg:max-w-lg border-l border-zinc-200 dark:border-zinc-800`}
        >
          {/* HEADER */}
          <div className="shrink-0 bg-white dark:bg-[#16161A] border-b border-zinc-200/80 dark:border-zinc-800 px-4 sm:px-6 pt-4 pb-3.5">
            <div className="flex justify-between items-start gap-2">
              <div className="flex-1 min-w-0">
                <h2 className="text-lg sm:text-xl font-black text-zinc-900 dark:text-white tracking-tight truncate">
                  🛒 Tu Carrito
                </h2>
                <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {isAuthLoading
                    ? 'Cargando...'
                    : `${items.length} ${items.length === 1 ? 'producto' : 'productos'}`}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      setTimeout(() => {
                        const menuSection = document.getElementById('menu-section');
                        if (menuSection) {
                          menuSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        } else {
                          router.push('/');
                          setTimeout(() => {
                            const menuSectionFallback = document.getElementById('menu-section');
                            if (menuSectionFallback) menuSectionFallback.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }, 300);
                        }
                      }, 300);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center gap-1 font-bold text-xs cursor-pointer hover:bg-emerald-500/20 transition-colors active:scale-95 min-h-9"
                  >
                    <span>🛍️</span>
                    <span className="hidden min-[370px]:inline">Seguir</span>
                  </button>
                )}

                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearCart}
                    className="px-2.5 py-1.5 rounded-xl bg-red-500/10 text-[#DA291C] dark:text-red-400 flex items-center justify-center gap-1 font-bold text-xs cursor-pointer hover:bg-red-500/20 transition-colors active:scale-95 min-h-9"
                  >
                    <span>🗑️</span>
                    <span className="hidden min-[370px]:inline">Vaciar</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  className="px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 flex items-center justify-center gap-1 font-bold text-xs cursor-pointer hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors active:scale-95 min-h-9"
                >
                  <span>✕</span>
                  <span className="hidden min-[370px]:inline">Cerrar</span>
                </button>
              </div>
            </div>
          </div>

          {/* CONTENIDO */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4 bg-[#F7F7F8] dark:bg-[#0F0F11] no-scrollbar">
            {isAuthLoading ? (
              <div className="flex items-center justify-center py-20">
                <div className="text-center">
                  <div className="w-8 h-8 border-2 border-[#FFBC0D] border-t-transparent rounded-full animate-spin mx-auto" />
                  <p className="mt-3 text-zinc-500 font-semibold text-xs">
                    Cargando tu información...
                  </p>
                </div>
              </div>
            ) : (
              <>
                {perfil && beneficios && nivel && (
                  <div className="bg-white dark:bg-[#1C1C21] border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-3.5 sm:p-4 shadow-sm">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-2xl bg-[#FFBC0D]/15 flex items-center justify-center text-xl shrink-0">
                        {nivel.icono || '⭐'}
                      </div>

                      <div className="flex-1 min-w-0 overflow-hidden">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-xs sm:text-sm font-extrabold uppercase text-zinc-900 dark:text-white truncate">
                            {nivel.nombre}
                          </p>
                          {beneficios.descuento > 0 && (
                            <span className="text-[10px] font-bold text-[#DA291C] bg-red-50 dark:bg-red-950/40 px-2 py-0.5 rounded-full whitespace-nowrap">
                              {beneficios.descuento}% OFF
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-tight truncate">
                          {descripcionBeneficios}
                        </p>
                      </div>

                      <div className="shrink-0 text-right min-w-[70px]">
                        <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                          Puntos
                        </p>
                        <p className="text-xl font-black text-[#FFBC0D] tabular-nums leading-none">
                          {cargandoPuntos ? '...' : puntosDisponibles.toLocaleString('es-AR')}
                        </p>
                      </div>
                    </div>

                    {(descuentoNivelAplicado > 0 || envioGratisAplicado || descuentoPorPuntos > 0) && (
                      <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-zinc-100 dark:border-zinc-800">
                        {descuentoNivelAplicado > 0 && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-zinc-50 dark:bg-zinc-800 rounded-full text-[10px] font-bold text-[#DA291C]">
                            🎯 -${descuentoNivelAplicado.toLocaleString('es-AR')} ({nivel?.nombre})
                          </span>
                        )}
                        {descuentoPorPuntos > 0 && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-zinc-50 dark:bg-zinc-800 rounded-full text-[10px] font-bold text-amber-600 dark:text-[#FFBC0D]">
                            ⭐ -${descuentoPorPuntos.toLocaleString('es-AR')} (puntos)
                          </span>
                        )}
                        {envioGratisAplicado && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-zinc-50 dark:bg-zinc-800 rounded-full text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                            🆓 Envío gratis
                          </span>
                        )}
                        {beneficios.prioridadEntrega > 1 && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-zinc-50 dark:bg-zinc-800 rounded-full text-[10px] font-bold text-blue-600 dark:text-blue-400">
                            ⚡ Prioridad {beneficios.prioridadEntrega}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* LISTA DE PRODUCTOS */}
                <div className="space-y-3">
                  {items.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        setTimeout(() => router.push('/'), 300);
                      }}
                      className="w-full text-center py-12 bg-white dark:bg-[#1C1C21] rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 hover:border-[#FFBC0D] transition-all cursor-pointer group"
                    >
                      <span className="text-5xl block mb-3 group-hover:scale-105 transition-transform">🍔</span>
                      <p className="font-bold text-zinc-700 dark:text-zinc-200 uppercase text-xs tracking-wider">
                        ¿Hambre? Agregá algo rico
                      </p>
                      <p className="text-[11px] font-medium text-zinc-400 mt-1">
                        Tocá para ver el menú
                      </p>
                    </button>
                  ) : (
                    items.map((item: any) => {
                      const variante = resolverVariante(item, recargoSuper);
                      const unitPriceAjustado = getPrecioUnitarioAjustado(item);
                      return (
                        <div
                          key={`cart-item-${item.cartId}`}
                          className="flex items-center gap-3 p-3 bg-white dark:bg-[#1C1C21] rounded-2xl border border-zinc-200/80 dark:border-zinc-800 shadow-sm"
                        >
                          <img
                            src={item.imagen}
                            className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl object-cover shrink-0 bg-zinc-100"
                            alt={item.nombre}
                            onError={(e) => {
                              (e.target as HTMLImageElement).src = '/images/placeholder-burger.jpg';
                            }}
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h4 className="font-extrabold text-xs sm:text-sm truncate text-zinc-900 dark:text-white">
                                {item.nombre}
                              </h4>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">
                                {variante.key === 'super'
                                  ? `Súper +$${recargoSuper.toLocaleString('es-AR')}`
                                  : 'Regular'}
                              </span>
                            </div>
                            {item.extrasElegidos?.length > 0 && (
                              <p className="text-[11px] text-zinc-500 truncate">
                                +{item.extrasElegidos.map((e: any) => e.nombre).join(', ')}
                              </p>
                            )}
                            <p className="font-black text-[#DA291C] dark:text-red-400 text-xs sm:text-sm mt-0.5 tabular-nums">
                              ${(unitPriceAjustado * item.quantity).toLocaleString('es-AR')}
                            </p>
                          </div>
                          <div className="flex items-center bg-zinc-100 dark:bg-zinc-800 rounded-xl p-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                decreaseQuantity(item.cartId);
                                setForceUpdate(prev => prev + 1);
                              }}
                              className="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center font-bold text-zinc-600 dark:text-zinc-300 hover:text-[#DA291C] transition-colors cursor-pointer"
                            >
                              –
                            </button>
                            <span className="px-2 font-black text-xs sm:text-sm text-zinc-900 dark:text-white min-w-6 text-center tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                addItem(item, item.extrasElegidos);
                                setForceUpdate(prev => prev + 1);
                              }}
                              className="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center font-bold text-zinc-600 dark:text-zinc-300 hover:text-emerald-600 transition-colors cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* PROGRESO ENVÍO GRATIS */}
                {items.length > 0 && customer.tipoEntrega === 'Delivery' && !envioGratisAplicado && (
                  <div className="bg-white dark:bg-[#1C1C21] border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-3.5 shadow-sm">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-base">🚚</span>
                        <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                          Agregá <strong className="text-zinc-900 dark:text-white">${faltaParaEnvioGratis.toLocaleString('es-AR')}</strong> más
                        </span>
                      </div>
                      <span className="text-xs font-black text-amber-600 dark:text-[#FFBC0D]">
                        {Math.round(progresoEnvioGratis)}%
                      </span>
                    </div>

                    <div className="w-full h-2 bg-zinc-100 dark:bg-zinc-800 rounded-full mt-2 overflow-hidden">
                      <div
                        className="h-full bg-[#FFBC0D] rounded-full transition-all duration-500"
                        style={{ width: `${Math.min(progresoEnvioGratis, 99)}%` }}
                      />
                    </div>

                    <p className="text-[11px] text-zinc-400 mt-1.5 text-center">
                      Llegando a ${MINIMO_ENVIO_GRATIS.toLocaleString('es-AR')} el envío es GRATIS
                    </p>
                  </div>
                )}

                {items.length > 0 && customer.tipoEntrega === 'Delivery' && envioGratisAplicado && (
                  <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-3 text-center">
                    <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                      🎉 ¡ENVÍO GRATIS! Superaste los ${MINIMO_ENVIO_GRATIS.toLocaleString('es-AR')}
                    </p>
                  </div>
                )}

                {/* FORMULARIO */}
                {items.length > 0 && (
                  <div className="space-y-4 bg-white dark:bg-[#1C1C21] border border-zinc-200/80 dark:border-zinc-800 rounded-2xl p-4 shadow-sm">
                    <div className="flex p-1 bg-zinc-100 dark:bg-zinc-800 rounded-xl">
                      {['Delivery', 'Retiro'].map((tipo) => (
                        <button
                          type="button"
                          key={tipo}
                          onClick={() => setCustomer({ ...customer, tipoEntrega: tipo as 'Delivery' | 'Retiro' })}
                          className={`flex-1 py-2 rounded-lg font-extrabold text-xs transition-all cursor-pointer ${customer.tipoEntrega === tipo
                            ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                            : 'text-zinc-500'
                            }`}
                        >
                          {tipo === 'Delivery' ? '🛵' : '🏠'}
                          <span className="ml-1.5">{tipo}</span>
                        </button>
                      ))}
                    </div>

                    <div className="space-y-2.5">
                      <input
                        type="text"
                        placeholder="NOMBRE"
                        className="w-full bg-zinc-100 dark:bg-zinc-800 border border-transparent focus:border-zinc-300 dark:focus:border-zinc-600 focus:bg-white dark:focus:bg-zinc-900 p-3 rounded-xl font-bold uppercase text-xs sm:text-sm outline-none dark:text-white"
                        value={customer.nombre}
                        onChange={(e) => setCustomer({ ...customer, nombre: e.target.value })}
                      />

                      <input
                        type="tel"
                        placeholder="TELÉFONO"
                        className="w-full bg-zinc-100 dark:bg-zinc-800 border border-transparent focus:border-zinc-300 dark:focus:border-zinc-600 focus:bg-white dark:focus:bg-zinc-900 p-3 rounded-xl font-bold text-xs sm:text-sm outline-none dark:text-white"
                        value={customer.telefono}
                        onChange={(e) => setCustomer({ ...customer, telefono: e.target.value.replace(/\D/g, '') })}
                      />

                      {customer.tipoEntrega === 'Delivery' && (
                        <div className="space-y-2 pt-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[11px] font-bold uppercase text-zinc-500 tracking-wider">
                              📍 Dirección de entrega
                            </p>

                            {!mapsAuthError && !loadError && (
                              <button
                                type="button"
                                onClick={() => setModoDireccionManual((prev) => !prev)}
                                className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                              >
                                {modoDireccionManual ? 'Usar mapa' : 'Escribir manual'}
                              </button>
                            )}
                          </div>

                          {usarDireccionManual ? (
                            <div className="space-y-2 bg-zinc-50 dark:bg-zinc-800/60 p-3 rounded-xl border border-zinc-200/80 dark:border-zinc-700">
                              <input
                                type="text"
                                placeholder="CALLE Y ALTURA (ej: Calle 853 N° 1149)"
                                className="w-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 focus:border-[#FFBC0D] p-3 rounded-xl font-bold uppercase text-xs sm:text-sm outline-none dark:text-white"
                                value={customer.calleAltura}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setCustomer((prev) => ({ ...prev, calleAltura: val }));
                                  setUbicacionSeleccionada(
                                    val.trim().length > 0 ? { direccion: val, lat: 0, lng: 0 } : null
                                  );
                                }}
                              />
                              <input
                                type="text"
                                placeholder="BARRIO / LOCALIDAD Y ENTRE CALLES (opcional)"
                                className="w-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 focus:border-[#FFBC0D] p-3 rounded-xl font-semibold text-xs outline-none dark:text-white"
                                value={customer.barrioLocalidad}
                                onChange={(e) =>
                                  setCustomer((prev) => ({ ...prev, barrioLocalidad: e.target.value }))
                                }
                              />
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                {envioGratisAplicado
                                  ? '🎁 Tu pedido tiene envío gratis.'
                                  : '🛵 El costo de envío se confirma por WhatsApp según tu zona.'}
                              </p>
                            </div>
                          ) : !isLoaded ? (
                            <div className="space-y-2">
                              <div className="p-3 bg-zinc-100 dark:bg-zinc-800 rounded-xl text-center text-xs font-semibold text-zinc-400 animate-pulse">
                                ⌛ Cargando mapa...
                              </div>
                              <button
                                type="button"
                                onClick={() => setModoDireccionManual(true)}
                                className="w-full py-2 text-xs font-bold text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 rounded-xl hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer"
                              >
                                ✍️ Ingresar dirección manualmente
                              </button>
                            </div>
                          ) : (
                            <>
                              <LocationPicker
                                onLocationSelect={handleLocationSelect}
                                initialDireccion={customer.calleAltura}
                              />

                              {ubicacionSeleccionada && (
                                <div className="bg-zinc-50 dark:bg-zinc-800/70 p-3 rounded-xl border border-zinc-200/70 dark:border-zinc-700">
                                  {calculandoEnvio ? (
                                    <div className="flex items-center gap-2">
                                      <div className="w-3.5 h-3.5 border-2 border-[#DA291C] border-t-transparent rounded-full animate-spin" />
                                      <span className="text-xs font-semibold text-zinc-500">Calculando...</span>
                                    </div>
                                  ) : resultadoEnvio?.disponible ? (
                                    <div className="space-y-1">
                                      <div className="flex justify-between text-xs font-semibold text-zinc-500">
                                        <span>{resultadoEnvio.distancia_km} km</span>
                                        <span>~{resultadoEnvio.tiempo_minutos} min</span>
                                      </div>
                                      <div className="flex justify-between text-xs font-extrabold text-emerald-600 dark:text-emerald-400 pt-1 border-t border-zinc-200 dark:border-zinc-700">
                                        <span>Envío:</span>
                                        <span>
                                          {envioGratisAplicado
                                            ? 'GRATIS 🎁'
                                            : resultadoEnvio.precio === 0
                                              ? 'GRATIS'
                                              : `$${resultadoEnvio.precio.toLocaleString('es-AR')}`}
                                        </span>
                                      </div>
                                    </div>
                                  ) : resultadoEnvio?.disponible === false ? (
                                    <p className="text-xs font-semibold text-[#DA291C]">{resultadoEnvio.mensaje}</p>
                                  ) : null}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      )}

                      {/* PUNTOS */}
                      {items.length > 0 && (
                        <>
                          {cargandoPuntos && (
                            <div className="bg-blue-50 dark:bg-blue-950/30 rounded-xl p-3 text-center">
                              <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                                ⏳ Cargando tus puntos...
                              </p>
                            </div>
                          )}

                          {!cargandoPuntos && errorPuntos && (
                            <div className="bg-red-50 dark:bg-red-950/30 rounded-xl p-3 text-center">
                              <p className="text-xs font-semibold text-red-600 dark:text-red-400">
                                ❌ {errorPuntos}
                              </p>
                            </div>
                          )}

                          {!cargandoPuntos && !errorPuntos && isAuthenticated && puntosDisponibles > 0 && puedeUsarPuntos && (
                            <div className="bg-[#FFBC0D]/10 border border-[#FFBC0D]/30 rounded-xl p-3">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-zinc-700 dark:text-zinc-200 truncate">
                                  ⭐ Puntos: <strong className="text-amber-600 dark:text-[#FFBC0D] tabular-nums">{puntosDisponibles.toLocaleString('es-AR')}</strong>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setMostrarSelectorPuntos(!mostrarSelectorPuntos)}
                                  className="text-xs font-bold text-[#DA291C] px-3 py-1 rounded-full bg-white dark:bg-zinc-900 shadow-sm cursor-pointer"
                                >
                                  {mostrarSelectorPuntos ? '✕ Ocultar' : '🎯 Usar puntos'}
                                </button>
                              </div>

                              {mostrarSelectorPuntos && (
                                <div className="mt-3 space-y-2 bg-white dark:bg-zinc-900 p-3 rounded-xl">
                                  <div className="flex items-center gap-2">
                                    <span>⭐</span>
                                    <input
                                      type="number"
                                      inputMode="numeric"
                                      min={0}
                                      max={maxPuntosPermitidos}
                                      step={1}
                                      value={puntosAUsar === 0 ? '' : puntosAUsar}
                                      onChange={handlePuntosChange}
                                      placeholder={`Máx: ${maxPuntosPermitidos.toLocaleString('es-AR')}`}
                                      disabled={!puedeUsarPuntos || maxPuntosPermitidos <= 0}
                                      className="flex-1 min-w-0 bg-zinc-100 dark:bg-zinc-800 px-3 py-2 rounded-xl font-bold text-xs sm:text-sm outline-none dark:text-white"
                                    />
                                    <span className="text-xs font-semibold text-zinc-400">pts</span>
                                  </div>
                                  <div className="text-right text-xs font-bold text-amber-600 dark:text-[#FFBC0D]">
                                    = -${descuentoPorPuntos.toLocaleString('es-AR')}
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      onClick={usarTodosLosPuntos}
                                      className="text-[11px] font-bold bg-[#FFBC0D]/20 px-3 py-1 rounded-full cursor-pointer"
                                    >
                                      ✅ Usar máximos posibles
                                    </button>
                                    {puntosAUsar > 0 && (
                                      <button
                                        type="button"
                                        onClick={resetearPuntos}
                                        className="text-[11px] font-bold text-[#DA291C] px-3 py-1 rounded-full cursor-pointer"
                                      >
                                        ❌ Quitar puntos
                                      </button>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-zinc-500">
                                    Podés usar hasta {maxPuntosPermitidos.toLocaleString('es-AR')} puntos (-${calcularDescuentoPorPuntos(maxPuntosPermitidos).toLocaleString('es-AR')}). Máximo 25% del subtotal.
                                  </p>
                                </div>
                              )}
                            </div>
                          )}

                          {!cargandoPuntos && !errorPuntos && isAuthenticated && puntosDisponibles > 0 && !puedeUsarPuntos && (
                            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3 text-center">
                              <p className="text-xs font-bold text-amber-700 dark:text-amber-400">
                                🛒 Agregá ${faltaParaUsarPuntos.toLocaleString('es-AR')} más para usar tus puntos
                              </p>
                              <p className="text-[11px] text-amber-600 dark:text-amber-500 mt-0.5">
                                Mínimo: ${MINIMO_PARA_PUNTOS.toLocaleString('es-AR')} · Tenés {puntosDisponibles.toLocaleString('es-AR')} pts
                              </p>
                            </div>
                          )}

                          {!cargandoPuntos && !errorPuntos && isAuthenticated && puntosDisponibles === 0 && (
                            <div className="bg-zinc-100 dark:bg-zinc-800 rounded-xl p-2.5 text-center">
                              <p className="text-xs font-semibold text-zinc-500">
                                No tenés puntos disponibles para canjear
                                {perfil?.puntos_acumulados && perfil.puntos_acumulados > 0 ? ` (acumulados: ${perfil.puntos_acumulados})` : ''}
                              </p>
                            </div>
                          )}

                          {!cargandoPuntos && !errorPuntos && !isAuthenticated && (
                            <button
                              type="button"
                              onClick={irAIniciarSesion}
                              className="w-full bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-xl p-2.5 text-center transition-colors cursor-pointer"
                            >
                              <p className="text-xs font-bold text-blue-700 dark:text-blue-400">
                                🔑 Iniciá sesión para confirmar el pedido y sumar puntos
                              </p>
                            </button>
                          )}
                        </>
                      )}

                      {/* MÉTODOS DE PAGO */}
                      <div className="space-y-2 pt-1">
                        <p className="text-[11px] font-bold uppercase text-zinc-500 tracking-wider">
                          Método de Pago
                        </p>

                        <div className="grid grid-cols-3 gap-1.5">
                          {['Efectivo', 'Transferencia', 'Mercado Pago'].map((pago) => (
                            <button
                              type="button"
                              key={pago}
                              onClick={() => setCustomer({ ...customer, metodoPago: pago })}
                              className={`py-2 rounded-xl font-bold text-[11px] transition-all cursor-pointer ${customer.metodoPago === pago
                                ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 shadow-sm'
                                : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                                }`}
                            >
                              {pago}
                            </button>
                          ))}
                        </div>

                        {customer.metodoPago === 'Efectivo' && (
                          <div className="pt-1">
                            <label className="text-xs font-bold text-zinc-500 block mb-1">
                              💵 ¿Con cuánto pagás?
                            </label>
                            <input
                              type="number"
                              placeholder={`Mínimo: $${montoTotalFinal.toLocaleString('es-AR')}`}
                              className={`w-full bg-zinc-100 dark:bg-zinc-800 border p-3 rounded-xl font-bold text-xs sm:text-sm outline-none dark:text-white ${montoEfectivo && parseFloat(montoEfectivo) < montoTotalFinal
                                ? 'border-red-500'
                                : 'border-transparent'
                                }`}
                              value={montoEfectivo}
                              onChange={(e) => setMontoEfectivo(e.target.value)}
                            />
                            {montoEfectivo && parseFloat(montoEfectivo) < montoTotalFinal && (
                              <p className="text-xs font-bold text-[#DA291C] mt-1">⚠️ Monto insuficiente</p>
                            )}
                            {vuelto > 0 && (
                              <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                                💵 Vuelto: ${vuelto.toLocaleString('es-AR')}
                              </p>
                            )}
                          </div>
                        )}

                        {customer.metodoPago === 'Transferencia' && (
                          <div className="bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 p-3 rounded-xl mt-1">
                            <p className="text-[10px] font-bold uppercase text-blue-600 dark:text-blue-400 mb-1">Alias</p>
                            <div
                              onClick={handleCopyAlias}
                              className="flex items-center justify-between bg-white dark:bg-zinc-900 p-2.5 rounded-lg cursor-pointer border border-blue-100 dark:border-blue-800"
                            >
                              <span className="font-black text-blue-900 dark:text-blue-300 text-xs">
                                {ALIAS_TRANSFERENCIA}
                              </span>
                              <span className="text-[10px] font-bold uppercase bg-blue-100 text-blue-700 px-2 py-0.5 rounded">
                                {copied ? '✓' : 'Copiar'}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>

                      <textarea
                        placeholder="Aclaraciones..."
                        className="w-full bg-zinc-100 dark:bg-zinc-800 border border-transparent focus:border-zinc-300 dark:focus:border-zinc-600 focus:bg-white dark:focus:bg-zinc-900 p-3 rounded-xl font-semibold text-xs h-16 resize-none outline-none dark:text-white"
                        value={customer.notes}
                        onChange={(e) => setCustomer({ ...customer, notes: e.target.value })}
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* FOOTER */}
          {!isAuthLoading && items.length > 0 && (
            <div className="shrink-0 bg-white dark:bg-[#16161A] border-t border-zinc-200/80 dark:border-zinc-800 px-4 sm:px-6 pt-3.5 pb-[max(env(safe-area-inset-bottom),12px)]">
              <div className="space-y-1.5 mb-3.5">
                <div className="flex justify-between items-center text-zinc-500 font-semibold text-xs">
                  <span>Subtotal</span>
                  <span className="tabular-nums">${subtotal.toLocaleString('es-AR')}</span>
                </div>

                {descuentoNivelAplicado > 0 && (
                  <div className="flex justify-between items-center text-emerald-600 dark:text-emerald-400 font-bold text-xs">
                    <span>🎯 Descuento {nivel?.nombre} ({beneficios?.descuento}%)</span>
                    <span className="tabular-nums">-${descuentoNivelAplicado.toLocaleString('es-AR')}</span>
                  </div>
                )}

                {descuentoPorPuntos > 0 && (
                  <div className="flex justify-between items-center text-amber-600 dark:text-[#FFBC0D] font-bold text-xs">
                    <span>⭐ Puntos ({puntosAUsar} pts)</span>
                    <span className="tabular-nums">-${descuentoPorPuntos.toLocaleString('es-AR')}</span>
                  </div>
                )}

                <div className="flex justify-between items-center text-zinc-500 font-semibold text-xs">
                  <span>Envío</span>
                  <span>{textoEnvioResumen}</span>
                </div>

                <div className="flex justify-between items-end pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <span className="font-extrabold text-zinc-900 dark:text-white text-sm">Total</span>
                  <span className="text-2xl sm:text-3xl font-black text-zinc-950 dark:text-[#FFBC0D] tabular-nums">
                    ${montoTotalFinal.toLocaleString('es-AR')}
                  </span>
                </div>

                {perfil && (
                  <div className="flex justify-end items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-zinc-400">⭐ Sumás con esta compra</span>
                    <span className="text-xs font-black text-emerald-600 dark:text-emerald-400">
                      +{Math.floor(montoTotalFinal / 100)} pts
                    </span>
                  </div>
                )}

                {puntosAUsar > 0 && perfil && (
                  <div className="flex justify-end items-center gap-1.5">
                    <span className="text-[10px] font-semibold text-zinc-400">Puntos restantes</span>
                    <span className="text-xs font-bold text-zinc-500">
                      {(puntosDisponibles - puntosAUsar).toLocaleString('es-AR')}
                    </span>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={checkoutDisabled}
                onClick={handleCheckout}
                className={`w-full py-3.5 sm:py-4 rounded-2xl font-black uppercase text-xs tracking-wider transition-all active:scale-[0.98] cursor-pointer shadow-sm ${checkoutDisabled
                  ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-400 cursor-not-allowed'
                  : !isAuthenticated
                    ? 'bg-[#DA291C] text-white hover:bg-[#b91c1c]'
                    : customer.metodoPago === 'Mercado Pago'
                      ? 'bg-[#009EE3] text-white hover:bg-[#0083c4]'
                      : customer.metodoPago === 'Transferencia'
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-[#FFBC0D] text-zinc-950 hover:bg-[#DA291C] hover:text-white'
                  }`}
              >
                {isSending || procesandoPagoMP
                  ? 'PROCESANDO...'
                  : !isAuthenticated
                    ? 'Iniciá sesión para confirmar ➔'
                    : !isFormValid
                      ? customer.metodoPago === 'Efectivo' && (!montoEfectivo || parseFloat(montoEfectivo) < montoTotalFinal)
                        ? '💰 Monto insuficiente'
                        : 'Completá tus datos'
                      : customer.metodoPago === 'Mercado Pago'
                        ? 'Pagar con MP ➔'
                        : 'Confirmar ➔'}
              </button>

              <button
                type="button"
                onClick={onClose}
                className="w-full mt-2 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 font-bold text-xs hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
              >
                ✕ Cerrar
              </button>
            </div>
          )}
        </div>
      </div>

      {/* MODAL WHATSAPP */}
      {mostrarModalWhatsApp && (
        <div className="fixed inset-0 bg-black/70 z-150 flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white dark:bg-[#16161A] rounded-2xl p-5 sm:p-6 max-w-md w-full shadow-2xl border border-[#25D366] max-h-[90vh] overflow-y-auto">
            <div className="text-center mb-4">
              <div className="text-4xl sm:text-5xl mb-3">📱</div>
              <h3 className="text-lg sm:text-xl font-black text-zinc-900 dark:text-white">
                ¡Pedido guardado!
              </h3>
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
                Tu pedido está pendiente de pago.
              </p>
            </div>

            <div className="bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-xl p-3.5 mb-4">
              <p className="text-xs sm:text-sm font-bold text-blue-800 dark:text-blue-300 mb-2">
                📋 Pasos para completar tu pedido:
              </p>
              <ol className="text-xs text-blue-700 dark:text-blue-400 space-y-2 list-decimal list-inside">
                <li><span className="font-bold">Paso 1:</span> Tocá <span className="font-bold text-[#25D366]">📲 WhatsApp</span> y enviá el mensaje</li>
                <li><span className="font-bold">Paso 2:</span> Volvé a esta pantalla y tocá <span className="font-bold text-[#009EE3]">💳 Mercado Pago</span></li>
                <li><span className="font-bold">Paso 3:</span> Realizá el pago en Mercado Pago</li>
              </ol>
            </div>

            <button
              type="button"
              onClick={() => {
                window.open(`https://wa.me/${numeroTelefonoWhatsApp}?text=${mensajeWhatsApp}`, '_blank');
              }}
              className="w-full bg-[#25D366] text-white py-3 rounded-xl font-extrabold text-xs sm:text-sm hover:bg-[#1da851] transition-colors mb-2 flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>📲</span>
              Abrir WhatsApp (enviar mensaje)
            </button>

            <button
              type="button"
              onClick={() => {
                setMostrarModalWhatsApp(false);
                clearCart();
                onClose();
                window.location.href = mpUrl;
              }}
              className="w-full bg-[#009EE3] text-white py-3 rounded-xl font-extrabold text-xs sm:text-sm hover:bg-[#0083c4] transition-colors mb-2 flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>💳</span>
              Ir a Mercado Pago (pagar)
            </button>

            <button
              type="button"
              onClick={() => setMostrarModalWhatsApp(false)}
              className="w-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 py-3 rounded-xl font-bold text-xs sm:text-sm hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
            >
              ✕ Cerrar
            </button>

            <p className="text-[11px] text-zinc-400 text-center mt-3">
              💡 Recordá enviar el mensaje por WhatsApp antes de pagar
            </p>
          </div>
        </div>
      )}

      <style
        dangerouslySetInnerHTML={{
          __html: `
            .no-scrollbar::-webkit-scrollbar { display: none; }
            .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
            html, body { overscroll-behavior: none; }
            @keyframes fadeIn {
              from { opacity: 0; transform: scale(0.96); }
              to { opacity: 1; transform: scale(1); }
            }
            .animate-fadeIn { animation: fadeIn 0.25s ease-out; }
          `,
        }}
      />
    </>
  );
}