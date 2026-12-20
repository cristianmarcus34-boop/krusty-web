// app/page.tsx
// deno-lint-ignore-file no-sloppy-imports
'use client';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import BurgerCard from '../components/BurgerCard';
import { Burger } from '../types/index';
import { supabase } from '../lib/supabase';
import Link from 'next/link';
import { useAspectRatio } from './hooks/useAspectRatio';

const normalizarCategoria = (cat: string | null | undefined): string => {
  const c = (cat || '').toLowerCase().trim();
  if (['burgers', 'burger', 'hamburguesas', 'hamburguesa'].includes(c)) return 'burgers';
  if (['bebidas', 'bebida', 'drinks'].includes(c)) return 'bebidas';
  if (['postres', 'postre', 'desserts', 'helados'].includes(c)) return 'postres';
  if (['acompañamientos', 'acompanamientos', 'extras', 'sides', 'papas'].includes(c)) return 'acompañamientos';
  return c;
};

const CATEGORIAS_CONFIG = [
  { id: 'burgers', label: 'Burgers', icon: '🍔' },
  { id: 'bebidas', label: 'Bebidas', icon: '🥤' },
  { id: 'acompañamientos', label: 'Acompañamientos', icon: '🍟' },
  { id: 'postres', label: 'Postres', icon: '🍦' },
];

export default function Home() {
  const screen = useAspectRatio();
  const [items, setItems] = useState<Burger[]>([]);
  const [categoriaActiva, setCategoriaActiva] = useState('todos');
  const [loading, setLoading] = useState(true);
  const [errorCarga, setErrorCarga] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);

  const referenciaEfectoDuff = useRef<HTMLAudioElement>(null);
  const seccionRefs = useRef<Record<string, HTMLElement | null>>({});
  const bloqueoScrollAutoRef = useRef(false);
  const timeoutScrollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const categoriasFiltro = useMemo(
    () => [{ id: 'todos', label: 'Todo', icon: '🍽️' }, ...CATEGORIAS_CONFIG],
    []
  );

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    "name": "Krusty Burger Oficial | Quilmes",
    "image": "https://krustyburger.com.ar/images/Krustyburgerheader.webp",
    "description": "Las mejores hamburguesas de Villa La Florida. ¡Si no se atraganta, no es una Krusty!",
    "servesCuisine": "Hamburguesas, Americana",
    "address": {
      "@type": "PostalAddress",
      "addressLocality": "Villa La Florida, Quilmes",
      "addressRegion": "Buenos Aires",
      "addressCountry": "AR"
    },
    "url": "https://krustyburger.com.ar",
    "telephone": "+5491138305837",
    "priceRange": "$$",
    "openingHoursSpecification": [
      {
        "@type": "OpeningHoursSpecification",
        "dayOfWeek": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
        "opens": "19:00",
        "closes": "23:59"
      }
    ]
  };

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setErrorCarga(false);

      const { data, error } = await supabase
        .from('productos')
        .select(`
          *,
          producto_adicionales(
            adicionales(
              id,
              nombre,
              precio,
              descripcion
            )
          )
        `)
        .order('nombre', { ascending: true });

      if (error) {
        console.error('Error fetching productos:', error);
        setErrorCarga(true);
        return;
      }

      if (data) {
        const processedData = data.map((item: any) => {
          const adicionales = item.producto_adicionales
            ?.map((pa: any) => pa.adicionales)
            .filter((add: any) => add !== null) || [];

          return {
            ...item,
            producto_adicionales: item.producto_adicionales || [],
            adicionales: adicionales,
            imagen: item.imagen || '/images/placeholder-krusty.webp',
            categoria: normalizarCategoria(item.categoria)
          };
        }).sort((a: any, b: any) => {
          if (a.disponible === b.disponible) return 0;
          return a.disponible ? -1 : 1;
        });

        setItems(processedData as Burger[]);
      }
    } catch (error) {
      console.error('Error cargando el menú:', error);
      setErrorCarga(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const checkAdminSession = useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session) setIsAdmin(true);
    } catch (error) {
      console.error('Error checking admin session:', error);
    }
  }, []);

  const gruposCategorias = useMemo(() => {
    const mapa = new Map<string, Burger[]>();

    for (const item of items) {
      const catId = normalizarCategoria(item.categoria) || 'general';
      const listaActual = mapa.get(catId) || [];
      listaActual.push(item);
      mapa.set(catId, listaActual);
    }

    const ordenadas = CATEGORIAS_CONFIG.map((cfg) => ({
      id: cfg.id,
      label: cfg.label,
      icon: cfg.icon,
      productos: mapa.get(cfg.id) || [],
    })).filter((grupo) => grupo.productos.length > 0);

    const idsConocidos = new Set(CATEGORIAS_CONFIG.map((c) => c.id));
    for (const [catId, productos] of mapa.entries()) {
      if (!idsConocidos.has(catId) && productos.length > 0) {
        ordenadas.push({
          id: catId,
          label: catId.charAt(0).toUpperCase() + catId.slice(1),
          icon: '🍔',
          productos,
        });
      }
    }

    return ordenadas;
  }, [items]);

  useEffect(() => {
    fetchData();
    checkAdminSession();
  }, [fetchData, checkAdminSession]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId: number | null = null;

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        const nextScrolled = window.scrollY > 60;
        setIsScrolled((prev) => (prev === nextScrolled ? prev : nextScrolled));
        rafId = null;
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (timeoutScrollRef.current) clearTimeout(timeoutScrollRef.current);
    };
  }, []);

  useEffect(() => {
    if (loading || gruposCategorias.length === 0 || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const visibles = new Set<string>();

    const observer = new IntersectionObserver(
      (entries) => {
        if (bloqueoScrollAutoRef.current) return;

        for (const entry of entries) {
          const catId = (entry.target as HTMLElement).dataset.categoriaId;
          if (!catId) continue;

          if (entry.isIntersecting) {
            visibles.add(catId);
          } else {
            visibles.delete(catId);
          }
        }

        if (window.scrollY < 180) {
          setCategoriaActiva((prev) => (prev === 'todos' ? prev : 'todos'));
          return;
        }

        for (const grupo of gruposCategorias) {
          if (visibles.has(grupo.id)) {
            setCategoriaActiva((prev) => (prev === grupo.id ? prev : grupo.id));
            break;
          }
        }
      },
      {
        rootMargin: '-120px 0px -55% 0px',
        threshold: 0.05,
      }
    );

    for (const grupo of gruposCategorias) {
      const el = seccionRefs.current[grupo.id];
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, [loading, gruposCategorias]);

  const handleIrAppFooter = () => {
    const playStoreCard = document.getElementById('footer-play-store');
    if (playStoreCard) {
      playStoreCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const manejarSeleccionCategoria = (id: string) => {
    if (id === 'bebidas' && categoriaActiva !== 'bebidas') {
      const audio = referenciaEfectoDuff.current;
      if (audio) {
        audio.currentTime = 0;
        audio.play().catch((error) => {
          console.warn('No se pudo reproducir hombre-duff:', error);
        });
      }
    }

    setCategoriaActiva(id);
    bloqueoScrollAutoRef.current = true;

    if (timeoutScrollRef.current) {
      clearTimeout(timeoutScrollRef.current);
    }

    timeoutScrollRef.current = setTimeout(() => {
      bloqueoScrollAutoRef.current = false;
    }, 650);

    if (id === 'todos') {
      const menuSection = document.getElementById('menu-section');
      if (menuSection) {
        const y = menuSection.getBoundingClientRect().top + window.scrollY - 120;
        window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
      }
      return;
    }

    const targetEl = seccionRefs.current[id];
    if (targetEl) {
      const y = targetEl.getBoundingClientRect().top + window.scrollY - 125;
      window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    }
  };

  const setSeccionRef = useCallback((id: string) => (el: HTMLElement | null) => {
    seccionRefs.current[id] = el;
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F7F8] dark:bg-[#0F0F11] flex items-center justify-center">
        <div className="w-11 h-11 border-4 border-[#DA291C] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (errorCarga) {
    return (
      <main className="min-h-screen bg-[#F7F7F8] dark:bg-[#0F0F11] flex flex-col items-center justify-center px-6 text-center">
        <span className="text-6xl mb-4" aria-hidden="true">🍔</span>
        <h1 className="text-2xl font-black text-zinc-900 dark:text-white mb-2">No pudimos cargar el menú</h1>
        <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400 mb-6">
          Revisá tu conexión e intentá nuevamente.
        </p>
        <button
          type="button"
          onClick={fetchData}
          className="bg-[#FFBC0D] text-zinc-950 px-6 py-3 rounded-xl font-extrabold text-sm shadow-sm hover:bg-[#e5a800] active:scale-95 cursor-pointer"
        >
          Reintentar
        </button>
      </main>
    );
  }

  let globalIndex = 0;

  return (
    <main className="min-h-screen pb-28 bg-[#F7F7F8] dark:bg-[#0F0F11] selection:bg-[#FFBC0D]/30 text-zinc-900 dark:text-zinc-100">

      <audio ref={referenciaEfectoDuff} src="/audio/hombre-duff.mp3" preload="auto" />

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {isAdmin && (
        <Link href="/admin" className="fixed bottom-28 left-4 z-[110] active:scale-95 transition-transform">
          <div className="bg-zinc-900 text-[#FFBC0D] px-3.5 py-2.5 rounded-2xl shadow-lg border border-zinc-700 flex items-center gap-2 text-xs font-extrabold">
            <span>⚙️</span>
            <span>Admin</span>
          </div>
        </Link>
      )}

      {/* HERO MODERNO Y COMPACTO */}
      <header className="relative bg-white dark:bg-[#16161A] border-b border-zinc-200/70 dark:border-zinc-800/80 w-full">
        <div className={`w-full px-4 sm:px-6 lg:px-8 py-7 sm:py-11 mx-auto flex flex-col md:flex-row items-center justify-between gap-6 md:gap-10 ${screen.isSquare ? 'max-w-full' : 'max-w-7xl'}`}>
          <div className="flex-1 text-center md:text-left space-y-3">
            <div className="inline-flex items-center gap-2 bg-[#DA291C]/10 text-[#DA291C] dark:text-red-400 text-xs font-bold px-3 py-1 rounded-full">
              <span className="w-2 h-2 rounded-full bg-[#DA291C] animate-pulse" />
              <span>Villa La Florida, Quilmes</span>
            </div>

            <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight text-zinc-900 dark:text-white leading-[1.05]">
              El sabor que te <span className="text-[#DA291C]">hace reír</span>
            </h1>

            <p className="text-sm sm:text-base font-medium text-zinc-500 dark:text-zinc-400 max-w-xl mx-auto md:mx-0">
              Ingredientes de primera calidad, recién hechos en Quilmes. Sumá puntos y pedí en segundos.
            </p>

            <div className="pt-1 flex flex-wrap items-center justify-center md:justify-start gap-3">
              <button
                type="button"
                onClick={() => manejarSeleccionCategoria('burgers')}
                className="bg-[#FFBC0D] hover:bg-[#e5a800] text-zinc-950 font-extrabold text-sm px-6 py-3 rounded-xl shadow-sm active:scale-95 cursor-pointer"
              >
                Pedir ahora
              </button>

              <button
                type="button"
                onClick={handleIrAppFooter}
                aria-label="Ir a la descarga de la app en Google Play"
                className="inline-flex items-center gap-2 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs sm:text-sm font-bold px-4 py-3 rounded-xl active:scale-95 cursor-pointer"
              >
                <span>📱</span>
                <span>App en Google Play</span>
                <span>↓</span>
              </button>
            </div>
          </div>

          <div className="shrink-0 relative">
            <div className={`relative ${screen.isSquare ? 'w-44 h-44 md:w-52 md:h-52' : 'w-36 h-36 sm:w-48 sm:h-48'} rounded-full bg-gradient-to-tr from-[#FFBC0D]/25 via-red-500/10 to-transparent p-2.5 shadow-[0_14px_35px_rgba(0,0,0,0.1)] animate-float`}>
              <svg viewBox="0 0 100 100" className="relative w-full h-full">
                <defs>
                  <clipPath id="heroLogoClip">
                    <circle cx="50" cy="50" r="50" />
                  </clipPath>
                </defs>
                <image
                  href="/images/Krustyburgerheader.webp"
                  x="0"
                  y="0"
                  width="100"
                  height="100"
                  clipPath="url(#heroLogoClip)"
                  preserveAspectRatio="xMidYMid slice"
                />
              </svg>
            </div>
          </div>
        </div>
      </header>

      {/* BLOQUE DE MARCA LIMPIO */}
      <section className="relative bg-white/70 dark:bg-[#16161A]/70 border-b border-zinc-200/60 dark:border-zinc-800/70 py-8 md:py-10 px-4 sm:px-6">
        <div className="max-w-3xl mx-auto flex flex-col items-center text-center">
          <span className="inline-flex items-center gap-2 bg-zinc-900 dark:bg-zinc-800 text-[#FFBC0D] text-[11px] font-bold px-3.5 py-1 rounded-full tracking-wide mb-3">
            <span className="w-1.5 h-1.5 bg-[#FFBC0D] rounded-full animate-pulse" />
            LA FÁBRICA DE LA RISA
          </span>

          <h2 className="text-2xl sm:text-4xl font-black text-zinc-900 dark:text-white tracking-tight mb-2">
            Hechas con <span className="text-[#DA291C]">amor</span> y <span className="text-[#FFBC0D]">explosivos</span>
          </h2>

          <p className="text-zinc-600 dark:text-zinc-400 text-sm md:text-base font-medium leading-relaxed max-w-lg">
            Carne 100% premium, queso fundido y el toque secreto del payaso.
            <span className="block mt-1 text-[#DA291C] font-semibold">
              ¡Si no te atraganta, no es una Krusty!
            </span>
          </p>

          <div className="bg-[#FFBC0D]/10 dark:bg-[#FFBC0D]/5 px-5 py-4 rounded-2xl border border-[#FFBC0D]/30 mt-4 max-w-lg w-full">
            <p className="text-[#DA291C] dark:text-red-400 text-[11px] font-extrabold uppercase tracking-wider mb-1">
              Ingrediente secreto
            </p>
            <h3 className="text-zinc-900 dark:text-white text-lg font-extrabold">
              ¿El secreto? <span className="text-[#DA291C]">¡Risa!</span>
            </h3>
            <p className="text-zinc-600 dark:text-zinc-400 text-xs sm:text-sm mt-1">
              Y un toque de <span className="text-[#DA291C] font-semibold">explosivos</span> que hacen cada bocado una fiesta.{' '}
              <span className="text-xs opacity-70">(Casi siempre seguros.)</span>
            </p>
          </div>
        </div>
      </section>

      {/* NAVEGACIÓN STICKY DE CATEGORÍAS */}
      <nav
        aria-label="Categorías del menú"
        className={`sticky top-12 md:top-12 z-40 bg-white/95 dark:bg-[#16161A]/95 backdrop-blur-md border-b border-zinc-200/80 dark:border-zinc-800 ${isScrolled ? 'shadow-sm' : ''
          }`}
      >
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-nowrap lg:flex-wrap gap-2 px-3 sm:px-6 py-2.5 overflow-x-auto lg:overflow-visible no-scrollbar justify-start lg:justify-center">
            {categoriasFiltro.map((cat) => (
              <button
                type="button"
                key={cat.id}
                onClick={() => manejarSeleccionCategoria(cat.id)}
                className={`shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-full font-bold text-xs whitespace-nowrap cursor-pointer ${categoriaActiva === cat.id
                    ? 'bg-[#FFBC0D] text-zinc-950 shadow-sm'
                    : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-700'
                  }`}
              >
                <span className="text-sm">{cat.icon}</span>
                {cat.label}
              </button>
            ))}
          </div>
        </div>
      </nav>

      {/* MENÚ */}
      <section
        id="menu-section"
        className={`${screen.isSquare ? 'w-full max-w-full' : 'max-w-7xl'} mx-auto px-3 sm:px-6 lg:px-8 mt-8 sm:mt-12`}
      >
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <h2 className="text-2xl sm:text-4xl font-black text-zinc-900 dark:text-white tracking-tight">
              <span className="text-[#DA291C]">El</span> Menú
            </h2>
            <div className="hidden sm:block w-12 h-1 rounded-full bg-[#FFBC0D]" />
          </div>
          <span className="text-xs font-bold text-zinc-600 dark:text-zinc-300 bg-white dark:bg-[#1C1C21] px-3 py-1 rounded-full border border-zinc-200 dark:border-zinc-800">
            {items.length} opciones
          </span>
        </div>

        {gruposCategorias.length > 0 ? (
          <div className="space-y-10 sm:space-y-12">
            {gruposCategorias.map((grupo) => (
              <div
                key={grupo.id}
                id={`categoria-${grupo.id}`}
                data-categoria-id={grupo.id}
                ref={setSeccionRef(grupo.id)}
                className="scroll-mt-32"
              >
                <div className="flex items-center justify-between gap-2 pb-2.5 mb-4 border-b border-zinc-200 dark:border-zinc-800">
                  <div className="flex items-center gap-2">
                    <span className="text-xl sm:text-2xl" aria-hidden="true">{grupo.icon}</span>
                    <h3 className="text-lg sm:text-2xl font-extrabold text-zinc-900 dark:text-white tracking-tight">
                      {grupo.label}
                    </h3>
                  </div>
                  <span className="text-xs font-bold text-zinc-700 dark:text-zinc-200 bg-[#FFBC0D]/20 px-2.5 py-0.5 rounded-full">
                    {grupo.productos.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-5 lg:gap-6">
                  {grupo.productos.map((item) => {
                    const isFirst = globalIndex === 0;
                    globalIndex += 1;
                    return (
                      <div key={item.id} className="w-full min-w-0">
                        <BurgerCard
                          burger={item}
                          isFirst={isFirst}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-16 text-center bg-white dark:bg-[#1C1C21] rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-sm">
            <span className="text-6xl block mb-3">🤡</span>
            <p className="text-xl sm:text-2xl font-black text-zinc-900 dark:text-white px-4">
              ¡Ay caramba! No hay nada disponible.
            </p>
          </div>
        )}
      </section>
    </main>
  );
}