'use client';

import { motion } from 'framer-motion';
import { useTheme } from '@/app/context/ThemeContext';

export default function ThemeToggle() {
    const { theme, toggleTheme } = useTheme();

    return (
        <motion.button
            type="button"
            onClick={toggleTheme}
            whileHover={{ scale: 1.08, rotate: 8 }}
            whileTap={{ scale: 0.92 }}
            className={`p-3 md:p-3.5 rounded-full border-2 transition-all text-lg md:text-xl shadow-[4px_4px_0px_0px_rgba(0,0,0,0.3)] hover:shadow-none hover:translate-x-0.5 hover:translate-y-0.5 ${theme === 'light'
                    ? 'bg-black text-white border-black'
                    : 'bg-white text-black border-white'
                }`}
            aria-label={theme === 'light' ? 'Activar modo oscuro' : 'Activar modo claro'}
        >
            {theme === 'light' ? '🌙' : '☀️'}
        </motion.button>
    );
}