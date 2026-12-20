// components/BotonMusica.tsx
'use client';

import { useLoader } from '@/app/providers/LoaderProvider';

export default function BotonMusica() {
    const { musicaIniciada, estaReproduciendo, alternarMusica } = useLoader();

    if (!musicaIniciada) return null;

    return (
        <button
            type="button"
            onClick={alternarMusica}
            aria-label={estaReproduciendo ? 'Pausar música' : 'Reanudar música'}
            className="w-12 h-12 md:w-14 md:h-14 rounded-full bg-black text-[#FFCA28] border-2 border-[#FFCA28] shadow-[4px_4px_0px_0px_rgba(255,202,40,0.4)] flex items-center justify-center text-xl md:text-2xl transition-transform active:scale-90 hover:scale-105"
        >
            {estaReproduciendo ? '⏸️' : '▶️'}
        </button>
    );
}