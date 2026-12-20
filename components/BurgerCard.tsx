"use client";

import { useCartStore } from '@/store/cartStore';
import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';

interface Adicional {
  id: string;
  nombre: string;
  precio: number;
}

export default function BurgerCard({
  burger,
  isFirst = false
}: {
  burger: any;
  isFirst?: boolean;
}) {
  const addItem = useCartStore((state) => state.addItem);
  const [isAdding, setIsAdding] = useState(false);
  const [imageError, setImageError] = useState(false);

  const cashAudioRef = useRef<HTMLAudioElement | null>(null);

  const disponible = burger?.disponible !== false;

  const getImageUrl = () => {
    if (imageError || !burger?.imagen) {
      return '/images/placeholder-krusty.webp';
    }
    if (burger.imagen.includes('supabase.co')) {
      return burger.imagen.split('?')[0];
    }
    if (burger.imagen.startsWith('file://')) {
      return '/images/placeholder-krusty.webp';
    }
    return burger.imagen;
  };

  const imageUrl = getImageUrl();

  const adicionales: Adicional[] = burger.producto_adicionales?.map((rel: any) => ({
    id: rel.adicionales?.id,
    nombre: rel.adicionales?.nombre,
    precio: rel.adicionales?.precio
  })).filter((a: any) => a.id) || [];

  useEffect(() => {
    const audio = new Audio('/sounds/cash-register.mp3');
    audio.volume = 0.3;
    audio.preload = 'auto';
    cashAudioRef.current = audio;

    return () => {
      if (cashAudioRef.current) {
        cashAudioRef.current.pause();
        cashAudioRef.current = null;
      }
    };
  }, []);

  const handleAdd = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!disponible) return;

    if (cashAudioRef.current) {
      cashAudioRef.current.currentTime = 0;
      cashAudioRef.current.play().catch(() => { });
    }

    setIsAdding(true);
    addItem(burger);

    setTimeout(() => setIsAdding(false), 800);
  };

  const precioFormateado = (Number(burger?.precio) || 0).toLocaleString('es-AR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });

  const precioSinImpuestos = burger?.precio_sin_impuestos
    ? Number(burger.precio_sin_impuestos)
    : Math.round((Number(burger?.precio) || 0) / 1.21);

  const precioSinImpuestosFormateado = precioSinImpuestos.toLocaleString('es-AR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });

  return (
    <Link
      href={disponible ? `/producto/${burger.id}` : '#'}
      onClick={(e) => {
        if (!disponible) e.preventDefault();
      }}
      aria-disabled={!disponible}
      className={`group relative flex flex-row sm:flex-col h-full w-full bg-white dark:bg-[#1C1C21] rounded-2xl overflow-hidden transition-all duration-200 border border-zinc-200/80 dark:border-zinc-800 shadow-[0_4px_20px_rgba(0,0,0,0.04)] dark:shadow-none ${disponible
          ? 'hover:-translate-y-0.5 hover:shadow-[0_12px_28px_rgba(0,0,0,0.08)] hover:border-zinc-300 dark:hover:border-zinc-700 cursor-pointer'
          : 'opacity-60 grayscale cursor-not-allowed'
        }`}
    >
      {/* Categoría (sm+) */}
      <div className="hidden sm:block absolute top-3 left-3 z-20 max-w-[60%]">
        <span className="inline-block bg-white/95 dark:bg-zinc-900/95 backdrop-blur-sm text-zinc-900 dark:text-zinc-100 text-[10px] font-bold uppercase px-3 py-1 rounded-full shadow-sm tracking-wide truncate">
          {burger?.categoria || 'General'}
        </span>
      </div>

      {/* Botón Agregar o Sin stock (sm+) */}
      {!disponible ? (
        <div className="hidden sm:block absolute top-3 right-3 z-20">
          <span className="inline-block bg-[#DA291C] text-white text-[10px] font-bold uppercase px-3 py-1 rounded-full shadow-sm">
            Sin stock
          </span>
        </div>
      ) : (
        <button
          type="button"
          onClick={handleAdd}
          disabled={isAdding}
          className={`hidden sm:flex absolute top-3 right-3 z-20 w-10 h-10 rounded-full items-center justify-center font-black text-base transition-all duration-200 shadow-md ${isAdding
              ? 'bg-emerald-500 text-white scale-95'
              : 'bg-[#FFBC0D] text-zinc-950 hover:bg-[#DA291C] hover:text-white hover:scale-105'
            }`}
          title="Agregar al carrito"
        >
          {isAdding ? '✓' : '+'}
        </button>
      )}

      {/* Imagen */}
      <div className="relative w-28 h-28 shrink-0 sm:w-full sm:h-auto sm:aspect-3/2 bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
        <Image
          src={imageUrl}
          alt={burger?.nombre || 'Producto Krusty'}
          fill
          sizes="(max-width: 640px) 120px, (max-width: 1024px) 50vw, 33vw"
          className={`object-cover transition-all duration-300 will-change-transform ${isAdding ? 'scale-110 blur-sm' : disponible ? 'group-hover:scale-105' : ''
            }`}
          priority={isFirst}
          loading={isFirst ? 'eager' : 'lazy'}
          onError={() => setImageError(true)}
        />

        {!disponible && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/50">
            <span className="bg-[#DA291C] text-white text-[10px] font-bold uppercase px-3 py-1 rounded-full">
              Sin stock
            </span>
          </div>
        )}

        {disponible && (
          <div
            className={`absolute inset-0 z-10 flex items-center justify-center bg-[#FFBC0D]/90 transition-all duration-300 pointer-events-none ${isAdding ? 'opacity-100' : 'opacity-0'
              }`}
          >
            <div className="flex flex-col items-center">
              <span className="font-krusty text-xl sm:text-3xl text-zinc-950">¡D&apos;OH!</span>
              <span className="text-[10px] sm:text-xs font-extrabold text-zinc-900">Agregado</span>
            </div>
          </div>
        )}

        {disponible && (
          <div className="hidden md:flex absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity items-end justify-end p-3 pointer-events-none">
            <span className="bg-white/95 text-zinc-900 font-bold text-[11px] px-3 py-1.5 rounded-full shadow-sm">
              Ver detalle
            </span>
          </div>
        )}
      </div>

      {/* Contenido */}
      <div className="p-3 sm:p-4 flex flex-col justify-between grow min-w-0 bg-white dark:bg-[#1C1C21] text-left sm:text-center items-start sm:items-center">
        <div className="w-full min-w-0">
          <div className="flex items-start justify-between gap-2 sm:block mb-1.5">
            <h3 className="font-extrabold text-[15px] sm:text-[17px] leading-snug text-zinc-900 dark:text-white line-clamp-1 sm:line-clamp-2 sm:min-h-10 flex items-center justify-start sm:justify-center transition-colors group-hover:text-[#DA291C]">
              {burger?.nombre || 'Sin Nombre'}
            </h3>

            <div className="sm:hidden shrink-0">
              {!disponible ? (
                <span className="inline-block bg-[#DA291C] text-white text-[9px] font-bold uppercase px-2 py-0.5 rounded-full">
                  Sin stock
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleAdd}
                  disabled={isAdding}
                  aria-label={`Agregar ${burger?.nombre || 'producto'} al carrito`}
                  className={`w-7 h-7 rounded-full flex items-center justify-center font-black text-sm shadow-sm active:scale-95 ${isAdding
                      ? 'bg-emerald-500 text-white'
                      : 'bg-[#FFBC0D] text-zinc-950 hover:bg-[#DA291C] hover:text-white'
                    }`}
                >
                  {isAdding ? '✓' : '+'}
                </button>
              )}
            </div>
          </div>

          <div className="mb-1.5 flex items-baseline gap-2 sm:block">
            <span className="text-base sm:text-lg font-black text-[#DA291C] dark:text-red-400 tabular-nums">
              ${precioFormateado}
            </span>
            <span className="text-[11px] text-zinc-400 font-medium sm:block">
              ${precioSinImpuestosFormateado} sin imp.
            </span>
          </div>

          <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2 sm:mb-2 min-h-8">
            {burger?.descripcion || 'Una delicia de Springfield directamente a tu mesa.'}
          </p>
        </div>

        {disponible && adicionales.length > 0 && (
          <div className="w-full mt-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
            <p className="hidden sm:block text-[9px] font-bold uppercase text-zinc-400 mb-1.5 tracking-wider">
              Extras
            </p>
            <div className="flex flex-wrap justify-start sm:justify-center gap-1">
              {adicionales.slice(0, 2).map((extra) => (
                <span
                  key={extra.id}
                  className="text-[10px] font-semibold bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 rounded-full text-zinc-600 dark:text-zinc-300 max-w-28 truncate"
                  title={extra.nombre}
                >
                  +{extra.nombre}
                </span>
              ))}
              {adicionales.length > 2 && (
                <span className="text-[10px] font-bold text-zinc-400 self-center">
                  +{adicionales.length - 2}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </Link>
  );
}