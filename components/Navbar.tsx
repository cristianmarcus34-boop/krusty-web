"use client";

import { useState, useEffect } from 'react';
import { useCartStore } from '@/store/cartStore';
import { useAuthStore } from '@/store/authStore';
import CartDrawer from './CartDrawer';
import Link from 'next/link';
import Image from 'next/image';

let krustyLaughAudio: HTMLAudioElement | null = null;

function playKrustyLaugh() {
  if (typeof window === 'undefined') return;
  if (!krustyLaughAudio) {
    krustyLaughAudio = new Audio('/sounds/risa-krusty.mp3');
    krustyLaughAudio.volume = 0.4;
    krustyLaughAudio.preload = 'auto';
  }
  krustyLaughAudio.currentTime = 0;
  krustyLaughAudio.play().catch(() => { });
}

export default function Navbar() {
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);

  const { isAuthenticated, cerrarSesion } = useAuthStore();

  const items = useCartStore((state) => state.items);
  const totalItems = items.reduce((acc, item) => acc + item.quantity, 0);

  useEffect(() => {
    const carritoEstabaAbierto = localStorage.getItem('krusty-carrito-abierto') === 'true';

    if (carritoEstabaAbierto && isAuthenticated) {
      localStorage.removeItem('krusty-carrito-abierto');
      setIsCartOpen(true);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    const handleHashOpenCart = () => {
      if (window.location.hash === '#carrito') {
        setIsCartOpen(true);
      }
    };

    handleHashOpenCart();
    window.addEventListener('hashchange', handleHashOpenCart);

    let lastScrolled = false;
    const handleScroll = () => {
      const next = window.scrollY > 10;
      if (next !== lastScrolled) {
        lastScrolled = next;
        setIsScrolled(next);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('hashchange', handleHashOpenCart);
    };
  }, []);

  const handleLogout = async () => {
    await cerrarSesion();
    window.location.href = '/';
  };

  const handleCloseCart = () => {
    setIsCartOpen(false);
  };

  const isNavbarActive = isScrolled;

  return (
    <>
      <div
        className={`fixed top-0 left-0 right-0 z-[100] flex flex-col transition-all duration-300 transform ${isCartOpen ? '-translate-y-full opacity-0 pointer-events-none' : 'translate-y-0 opacity-100'
          }`}
      >
        {/* Franja superior limpia */}
        <div
          className={`bg-[#FFBC0D] text-zinc-950 text-[10px] md:text-xs font-bold text-center tracking-wide transition-all duration-300 overflow-hidden ${isScrolled ? 'h-0 opacity-0 py-0' : 'h-auto opacity-100 py-1'
            }`}
        >
          🍟 Todas nuestras hamburguesas incluyen papas fritas
        </div>

        {/* Navbar minimalista tipo cadena */}
        <nav
          className={`transition-all duration-300 px-4 md:px-8 ${isNavbarActive
              ? 'h-12 bg-white/95 dark:bg-[#16161A]/95 backdrop-blur-md border-b border-zinc-200/80 dark:border-zinc-800 shadow-sm'
              : 'h-16 bg-white/90 dark:bg-[#16161A]/90 backdrop-blur-md border-b border-zinc-200/60 dark:border-zinc-800/80'
            }`}
        >
          <div className="max-w-7xl mx-auto h-full flex items-center justify-between">
            {/* LOGO */}
            <div className="flex items-center">
              <Link
                href="/"
                onClick={playKrustyLaugh}
                aria-label="Ir al inicio"
                className={`relative transition-all duration-300 hover:scale-105 active:scale-95 ${isNavbarActive ? 'w-7 h-7 opacity-100' : 'w-9 h-9 opacity-100'
                  }`}
              >
                <Image
                  src="/images/Krustyburgerheader.webp"
                  alt="Krusty Logo"
                  width={36}
                  height={36}
                  className="w-full h-full object-cover rounded-full ring-1 ring-zinc-200 dark:ring-zinc-700"
                  priority
                />
              </Link>
            </div>

            {/* TÍTULO CENTRAL */}
            <div className="absolute left-1/2 -translate-x-1/2 flex items-center">
              <Link href="/" className="text-sm sm:text-base md:text-lg font-black tracking-tight whitespace-nowrap">
                <span className="text-[#DA291C]">KRUSTY</span>
                <span className="text-zinc-900 dark:text-white"> BURGER</span>
              </Link>
            </div>

            {/* ACCIONES */}
            <div className="flex items-center gap-1.5 md:gap-2.5">
              <Link
                href={isAuthenticated ? '/perfil' : '/login'}
                className="flex items-center gap-1.5 h-8 md:h-9 px-2.5 md:px-3.5 rounded-xl font-bold text-xs bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 transition-colors active:scale-95"
              >
                <span className="text-sm">{isAuthenticated ? '👤' : '🔑'}</span>
                <span className="hidden md:inline">
                  {isAuthenticated ? 'Perfil' : 'Ingresar'}
                </span>
              </Link>

              {isAuthenticated && (
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Cerrar sesión"
                  className="flex items-center gap-1.5 h-8 md:h-9 px-2.5 md:px-3 rounded-xl font-bold text-xs bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-red-50 hover:text-[#DA291C] dark:hover:bg-red-950/40 transition-colors active:scale-95 cursor-pointer"
                >
                  <span className="text-sm">🚪</span>
                  <span className="hidden md:inline">Salir</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setIsCartOpen(true)}
                aria-label={`Abrir carrito${totalItems > 0 ? `, ${totalItems} items` : ''}`}
                className="relative flex items-center gap-1.5 h-8 md:h-9 px-3 md:px-4 rounded-xl font-extrabold text-xs bg-[#FFBC0D] text-zinc-950 hover:bg-[#e5a800] shadow-sm transition-all active:scale-95 cursor-pointer"
              >
                <span className="text-sm">🛒</span>
                <span className="hidden md:inline">
                  {totalItems > 0 ? `${totalItems}` : 'Carrito'}
                </span>

                {totalItems > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 flex items-center justify-center text-[10px] font-black rounded-full bg-[#DA291C] text-white shadow-sm">
                    {totalItems}
                  </span>
                )}
              </button>
            </div>
          </div>
        </nav>
      </div>

      {/* Espaciador sincronizado */}
      <div className={`transition-all duration-300 ${isNavbarActive ? 'h-12' : 'h-[88px] md:h-[92px]'} w-full`} />

      <CartDrawer isOpen={isCartOpen} onClose={handleCloseCart} />
    </>
  );
}