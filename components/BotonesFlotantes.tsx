'use client';

import { createPortal } from 'react-dom';
import { useEffect, useState } from 'react';
import ThemeToggle from './ThemeToggle';
import BotonMusica from './BotonMusica';

interface BotonesFlotantesProps {
    ocultar?: boolean;
}

export default function BotonesFlotantes({ ocultar = false }: BotonesFlotantesProps) {
    const [montado, setMontado] = useState(false);

    useEffect(() => {
        setMontado(true);
    }, []);

    if (!montado) return null;

    return createPortal(
        <div
            className={`fixed bottom-24 right-4 md:bottom-8 md:right-6 z-30 flex flex-col gap-3 transition-all duration-200 ${ocultar ? 'opacity-0 pointer-events-none translate-y-2' : 'opacity-100 pointer-events-auto'
                }`}
        >
            <ThemeToggle />
            <BotonMusica />
        </div>,
        document.body
    );
}