"use client";

import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

function traducirErrorAuth(mensajeOriginal: string): string {
    const msg = mensajeOriginal.toLowerCase();
    if (msg.includes('invalid login credentials')) return 'Email o contraseña incorrectos.';
    if (msg.includes('user already registered')) return 'Este email ya está registrado. Probá iniciando sesión.';
    if (msg.includes('password should be at least')) return 'La contraseña debe tener al menos 6 caracteres.';
    if (msg.includes('unable to validate email address')) return 'El formato del email no es válido.';
    if (msg.includes('email rate limit exceeded')) return 'Demasiados intentos. Esperá unos minutos e intentá de nuevo.';
    if (msg.includes('email not confirmed')) return 'Todavía no confirmaste tu email. Revisá tu casilla (o spam).';
    return mensajeOriginal || 'Ocurrió un error inesperado. Intentá nuevamente.';
}

function normalizarTelefono(valor: string): string {
    return valor.replace(/[^\d+]/g, '').trim();
}

function evaluarFortalezaClave(clave: string): { nivel: 0 | 1 | 2 | 3; etiqueta: string } {
    if (!clave) return { nivel: 0, etiqueta: '' };
    let puntos = 0;
    if (clave.length >= 6) puntos++;
    if (clave.length >= 10 || (/[A-Z]/.test(clave) && /[0-9]/.test(clave))) puntos++;
    if (/[^A-Za-z0-9]/.test(clave) && clave.length >= 8) puntos++;
    if (puntos <= 1) return { nivel: 1, etiqueta: 'Básica' };
    if (puntos === 2) return { nivel: 2, etiqueta: 'Buena' };
    return { nivel: 3, etiqueta: 'Fuerte' };
}

function IconoOjo({ abierto }: { abierto: boolean }) {
    if (abierto) {
        return (
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.77 21.77 0 0 1 5.06-5.94" />
                <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.85 21.85 0 0 1-2.16 3.19" />
                <line x1="1" y1="1" x2="23" y2="23" />
            </svg>
        );
    }
    return (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            <circle cx="12" cy="12" r="3" />
        </svg>
    );
}

export default function AuthPage() {
    const router = useRouter();
    const [modo, setModo] = useState<'login' | 'registro' | 'recuperar'>('login');
    const [nombre, setNombre] = useState('');
    const [telefono, setTelefono] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmarPassword, setConfirmarPassword] = useState('');
    const [verPassword, setVerPassword] = useState(false);
    const [verConfirmar, setVerConfirmar] = useState(false);
    const [loading, setLoading] = useState(false);
    const [vieneDelCarrito, setVieneDelCarrito] = useState(false);
    const [mensaje, setMensaje] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const carritoPendiente = localStorage.getItem('krusty-carrito-abierto') === 'true';
            if (carritoPendiente) {
                setVieneDelCarrito(true);
                setModo('registro');
            }
        }
    }, []);

    const fortaleza = useMemo(() => evaluarFortalezaClave(password), [password]);
    const clavesCoinciden = confirmarPassword.length === 0 ? null : password === confirmarPassword;

    const cambiarModo = (nuevoModo: 'login' | 'registro' | 'recuperar') => {
        setModo(nuevoModo);
        setMensaje(null);
        setVerPassword(false);
        setVerConfirmar(false);
        if (nuevoModo !== 'registro') {
            setConfirmarPassword('');
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setMensaje(null);

        const emailLimpio = email.trim().toLowerCase();
        const nombreLimpio = nombre.trim();
        const telefonoLimpio = normalizarTelefono(telefono);

        if (modo === 'registro') {
            if (nombreLimpio.length < 2) {
                setMensaje({ tipo: 'error', texto: 'Ingresá tu nombre y apellido.' });
                return;
            }
            if (telefonoLimpio.length < 6) {
                setMensaje({ tipo: 'error', texto: 'Ingresá un teléfono o WhatsApp válido.' });
                return;
            }
            if (password.length < 6) {
                setMensaje({ tipo: 'error', texto: 'La contraseña debe tener al menos 6 caracteres.' });
                return;
            }
            if (password !== confirmarPassword) {
                setMensaje({ tipo: 'error', texto: 'Las contraseñas no coinciden.' });
                return;
            }
        }

        setLoading(true);
        try {
            if (modo === 'login') {
                const { error } = await supabase.auth.signInWithPassword({
                    email: emailLimpio,
                    password,
                });
                if (error) throw error;
                router.push('/');
                router.refresh();
                return;
            }

            if (modo === 'registro') {
                const { data, error } = await supabase.auth.signUp({
                    email: emailLimpio,
                    password,
                    options: {
                        data: {
                            full_name: nombreLimpio,
                            nombre_cliente: nombreLimpio,
                            telefono: telefonoLimpio,
                        },
                    },
                });
                if (error) throw error;

                if (data.session && data.user) {
                    await supabase
                        .from('perfiles')
                        .update({
                            email: emailLimpio,
                            nombre_cliente: nombreLimpio,
                            telefono: telefonoLimpio,
                            ultimo_acceso: new Date().toISOString(),
                        })
                        .eq('id', data.user.id);

                    try {
                        const prev = JSON.parse(localStorage.getItem('krusty-customer-v5') || '{}');
                        localStorage.setItem(
                            'krusty-customer-v5',
                            JSON.stringify({ ...prev, name: nombreLimpio, phone: telefonoLimpio })
                        );
                    } catch {
                        // Ignorar errores de almacenamiento local
                    }

                    router.push('/');
                    router.refresh();
                    return;
                }

                setMensaje({
                    tipo: 'exito',
                    texto: 'Cuenta creada. Revisá tu correo (y spam) para confirmar el acceso; tus datos y bonus ya quedaron preparados.',
                });
                return;
            }

            const { error } = await supabase.auth.resetPasswordForEmail(emailLimpio, {
                redirectTo: `${window.location.origin}/login/reset-password`,
            });
            if (error) throw error;
            setMensaje({
                tipo: 'exito',
                texto: 'Te enviamos un enlace para restablecer tu contraseña.',
            });
        } catch (err: unknown) {
            const texto = err instanceof Error ? err.message : '';
            setMensaje({ tipo: 'error', texto: traducirErrorAuth(texto) });
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex flex-col items-center justify-center bg-[#FFCA28] dark:bg-[#121216] p-4 py-16 relative overflow-hidden transition-colors">
            <div
                className="absolute inset-0 opacity-10 dark:opacity-5 pointer-events-none"
                style={{
                    backgroundImage: 'radial-gradient(currentColor 2px, transparent 2px)',
                    backgroundSize: '28px 28px',
                }}
            />

            <Link href="/" className="absolute top-5 left-5 z-10">
                <button
                    type="button"
                    className="flex items-center gap-2 bg-white dark:bg-[#1C1C21] text-black dark:text-white border-[3px] border-black dark:border-zinc-700 px-4 py-2 rounded-xl font-black text-xs uppercase shadow-[4px_4px_0px_0px_black] hover:bg-black hover:text-white dark:hover:bg-[#FFBC0D] dark:hover:text-black transition-all cursor-pointer"
                >
                    ← Volver al Menú
                </button>
            </Link>

            <div className="bg-white dark:bg-[#1C1C21] border-[5px] border-black dark:border-zinc-700 p-6 sm:p-8 rounded-[2.5rem] shadow-[12px_12px_0px_0px_black] max-w-md w-full relative z-10 transition-colors">
                {vieneDelCarrito && (
                    <div className="mb-5 bg-[#FFBC0D]/25 dark:bg-[#FFBC0D]/15 border-2 border-black dark:border-[#FFBC0D]/50 rounded-2xl p-3">
                        <p className="text-[11px] font-extrabold text-zinc-900 dark:text-zinc-100 leading-tight">
                            Tenés un pedido listo en el carrito. Ingresá o creá tu cuenta para continuar.
                        </p>
                    </div>
                )}

                <div className="w-16 h-16 bg-[#D32F2F] border-4 border-black rounded-full mx-auto mb-4 flex items-center justify-center shadow-[4px_4px_0px_0px_black]">
                    <span className="text-white text-3xl font-black italic">K</span>
                </div>

                {modo !== 'recuperar' && (
                    <div className="grid grid-cols-2 gap-2 p-1.5 bg-zinc-100 dark:bg-zinc-900 border-[3px] border-black dark:border-zinc-700 rounded-2xl mb-6">
                        <button
                            type="button"
                            onClick={() => cambiarModo('login')}
                            className={`py-2.5 rounded-xl font-black text-xs uppercase tracking-wider transition-all cursor-pointer ${modo === 'login'
                                    ? 'bg-[#FFBC0D] text-black border-2 border-black shadow-[2px_2px_0px_0px_black]'
                                    : 'text-zinc-500 dark:text-zinc-400 hover:text-black dark:hover:text-white'
                                }`}
                        >
                            Ingresar
                        </button>
                        <button
                            type="button"
                            onClick={() => cambiarModo('registro')}
                            className={`py-2.5 rounded-xl font-black text-xs uppercase tracking-wider transition-all cursor-pointer ${modo === 'registro'
                                    ? 'bg-[#FFBC0D] text-black border-2 border-black shadow-[2px_2px_0px_0px_black]'
                                    : 'text-zinc-500 dark:text-zinc-400 hover:text-black dark:hover:text-white'
                                }`}
                        >
                            Crear Cuenta
                        </button>
                    </div>
                )}

                <div className="text-center mb-6">
                    <h1 className="text-2xl sm:text-3xl font-black text-[#D32F2F] italic uppercase tracking-tight">
                        {modo === 'login' && 'Iniciar Sesión'}
                        {modo === 'registro' && 'Crear Cuenta'}
                        {modo === 'recuperar' && 'Recuperar Clave'}
                    </h1>
                    <p className="text-zinc-600 dark:text-zinc-400 font-bold text-xs mt-1">
                        {modo === 'login' && 'Accedé a tus pedidos y puntos acumulados'}
                        {modo === 'registro' && 'Sumá 500 puntos de bienvenida y pedí más rápido'}
                        {modo === 'recuperar' && 'Te enviamos un enlace a tu correo'}
                    </p>
                </div>

                {mensaje && (
                    <div
                        className={`p-3.5 rounded-2xl font-bold text-xs mb-5 border-[3px] ${mensaje.tipo === 'exito'
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-600 text-emerald-800 dark:text-emerald-300'
                                : 'bg-red-50 dark:bg-red-950/50 border-red-600 text-red-700 dark:text-red-300'
                            }`}
                    >
                        {mensaje.texto}
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                    {modo === 'registro' && (
                        <>
                            <div>
                                <label className="block text-[11px] font-black uppercase mb-1 ml-1 text-zinc-800 dark:text-zinc-200">
                                    Nombre y Apellido
                                </label>
                                <input
                                    type="text"
                                    required
                                    autoComplete="name"
                                    value={nombre}
                                    onChange={(e) => setNombre(e.target.value)}
                                    placeholder="Ej: Homero Simpson"
                                    className="w-full bg-white dark:bg-zinc-900 text-black dark:text-white border-[3px] border-black dark:border-zinc-700 p-3.5 rounded-2xl font-bold text-sm focus:outline-none focus:border-[#D32F2F] dark:focus:border-[#FFBC0D]"
                                />
                            </div>

                            <div>
                                <label className="block text-[11px] font-black uppercase mb-1 ml-1 text-zinc-800 dark:text-zinc-200">
                                    Teléfono / WhatsApp
                                </label>
                                <input
                                    type="tel"
                                    required
                                    autoComplete="tel"
                                    value={telefono}
                                    onChange={(e) => setTelefono(e.target.value)}
                                    placeholder="Ej: 11 2345 6789"
                                    className="w-full bg-white dark:bg-zinc-900 text-black dark:text-white border-[3px] border-black dark:border-zinc-700 p-3.5 rounded-2xl font-bold text-sm focus:outline-none focus:border-[#D32F2F] dark:focus:border-[#FFBC0D]"
                                />
                            </div>
                        </>
                    )}

                    <div>
                        <label className="block text-[11px] font-black uppercase mb-1 ml-1 text-zinc-800 dark:text-zinc-200">
                            Correo Electrónico
                        </label>
                        <input
                            type="email"
                            required
                            autoComplete="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="homero@gmail.com"
                            className="w-full bg-white dark:bg-zinc-900 text-black dark:text-white border-[3px] border-black dark:border-zinc-700 p-3.5 rounded-2xl font-bold text-sm focus:outline-none focus:border-[#D32F2F] dark:focus:border-[#FFBC0D]"
                        />
                    </div>

                    {modo !== 'recuperar' && (
                        <div>
                            <div className="flex justify-between items-center mb-1 px-1">
                                <label className="block text-[11px] font-black uppercase text-zinc-800 dark:text-zinc-200">
                                    Contraseña
                                </label>
                                {modo === 'login' && (
                                    <button
                                        type="button"
                                        onClick={() => cambiarModo('recuperar')}
                                        className="text-[11px] font-black text-[#D32F2F] hover:underline cursor-pointer"
                                    >
                                        ¿Olvidaste tu clave?
                                    </button>
                                )}
                            </div>
                            <div className="relative">
                                <input
                                    type={verPassword ? 'text' : 'password'}
                                    required
                                    minLength={6}
                                    autoComplete={modo === 'login' ? 'current-password' : 'new-password'}
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder={modo === 'registro' ? 'Mínimo 6 caracteres' : '••••••••'}
                                    className="w-full bg-white dark:bg-zinc-900 text-black dark:text-white border-[3px] border-black dark:border-zinc-700 p-3.5 pr-12 rounded-2xl font-bold text-sm focus:outline-none focus:border-[#D32F2F] dark:focus:border-[#FFBC0D]"
                                />
                                <button
                                    type="button"
                                    onClick={() => setVerPassword((v) => !v)}
                                    aria-label={verPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-black dark:hover:text-white cursor-pointer"
                                >
                                    <IconoOjo abierto={verPassword} />
                                </button>
                            </div>

                            {modo === 'registro' && password.length > 0 && (
                                <div className="mt-2 px-1">
                                    <div className="grid grid-cols-3 gap-1.5 h-1.5">
                                        {[1, 2, 3].map((tramo) => (
                                            <div
                                                key={tramo}
                                                className={`rounded-full transition-colors ${fortaleza.nivel >= tramo
                                                        ? fortaleza.nivel === 1
                                                            ? 'bg-amber-500'
                                                            : fortaleza.nivel === 2
                                                                ? 'bg-sky-500'
                                                                : 'bg-emerald-500'
                                                        : 'bg-zinc-200 dark:bg-zinc-800'
                                                    }`}
                                            />
                                        ))}
                                    </div>
                                    <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400 mt-1">
                                        Seguridad: {fortaleza.etiqueta}
                                    </p>
                                </div>
                            )}
                        </div>
                    )}

                    {modo === 'registro' && (
                        <div>
                            <label className="block text-[11px] font-black uppercase mb-1 ml-1 text-zinc-800 dark:text-zinc-200">
                                Confirmar Contraseña
                            </label>
                            <div className="relative">
                                <input
                                    type={verConfirmar ? 'text' : 'password'}
                                    required
                                    minLength={6}
                                    autoComplete="new-password"
                                    value={confirmarPassword}
                                    onChange={(e) => setConfirmarPassword(e.target.value)}
                                    placeholder="Repetí tu contraseña"
                                    className={`w-full bg-white dark:bg-zinc-900 text-black dark:text-white border-[3px] p-3.5 pr-12 rounded-2xl font-bold text-sm focus:outline-none ${clavesCoinciden === false
                                            ? 'border-red-600'
                                            : clavesCoinciden === true
                                                ? 'border-emerald-600'
                                                : 'border-black dark:border-zinc-700 focus:border-[#D32F2F] dark:focus:border-[#FFBC0D]'
                                        }`}
                                />
                                <button
                                    type="button"
                                    onClick={() => setVerConfirmar((v) => !v)}
                                    aria-label={verConfirmar ? 'Ocultar confirmación' : 'Mostrar confirmación'}
                                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-black dark:hover:text-white cursor-pointer"
                                >
                                    <IconoOjo abierto={verConfirmar} />
                                </button>
                            </div>
                            {clavesCoinciden === false && (
                                <p className="text-[11px] font-bold text-red-600 mt-1 ml-1">
                                    Las contraseñas no coinciden.
                                </p>
                            )}
                        </div>
                    )}

                    <button
                        type="submit"
                        disabled={loading}
                        className={`w-full mt-6 text-white font-black py-4 rounded-2xl border-[3px] border-black shadow-[5px_5px_0px_0px_black] transition-all uppercase italic tracking-tight text-lg cursor-pointer ${loading
                                ? 'bg-zinc-400 cursor-not-allowed shadow-none translate-y-1'
                                : 'bg-[#D32F2F] hover:bg-black active:shadow-none active:translate-x-1 active:translate-y-1'
                            }`}
                    >
                        {loading
                            ? 'Procesando...'
                            : modo === 'login'
                                ? 'Ingresar'
                                : modo === 'registro'
                                    ? 'Crear Cuenta'
                                    : 'Enviar Enlace'}
                    </button>
                </form>

                {modo === 'recuperar' && (
                    <div className="text-center pt-4 mt-5 border-t-2 border-zinc-200 dark:border-zinc-800">
                        <button
                            type="button"
                            onClick={() => cambiarModo('login')}
                            className="text-xs font-black text-[#D32F2F] hover:underline uppercase cursor-pointer"
                        >
                            ← Volver a Iniciar Sesión
                        </button>
                    </div>
                )}

                <p className="text-center mt-6 text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                    Krusty Burger · Todos los derechos reservados © 2026
                </p>
            </div>
        </div>
    );
}