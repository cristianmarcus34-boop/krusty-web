"use client";
import { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { esEstadoFinalizado, normalizarEstadoPedido } from '@/lib/estadoPedido';

export default function StatusBar() {
  const [pedido, setPedido] = useState<any>(null);
  const [visible, setVisible] = useState(false);
  const channelRef = useRef<any>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ultimoEstadoRef = useRef<string | null>(null);

  useEffect(() => {
    audioRef.current = new Audio('/sounds/correcaminos-bip.mp3');
    audioRef.current.volume = 0.5;

    const checkPedido = async () => {
      const id = localStorage.getItem('pedido_id');
      if (!id) {
        if (visible) setVisible(false);
        return;
      }

      const { data, error } = await supabase
        .from('pedidos')
        .select('id, estado')
        .eq('id', id)
        .maybeSingle();

      if (error) {
        console.error("❌ Error StatusBar:", error.message);
        return;
      }

      if (data && !esEstadoFinalizado(data.estado)) {
        const pedidoNormalizado = { ...data, estado: normalizarEstadoPedido(data.estado) };
        if (ultimoEstadoRef.current && pedidoNormalizado.estado !== ultimoEstadoRef.current) {
          playStatusSound();
        }

        setPedido(pedidoNormalizado);
        setVisible(true);
        ultimoEstadoRef.current = pedidoNormalizado.estado;
      } else {
        setVisible(false);
        setPedido(null);
        if (!data || esEstadoFinalizado(data.estado)) {
          localStorage.removeItem('pedido_id');
        }
      }
    };

    const playStatusSound = () => {
      if (audioRef.current) {
        audioRef.current.currentTime = 0;
        audioRef.current.play().catch((e) => console.log("Audio bloqueado por el navegador hasta interacción:", e));
      }
    };

    checkPedido();
    const interval = setInterval(checkPedido, 5000);

    const currentId = localStorage.getItem('pedido_id');
    if (currentId) {
      channelRef.current = supabase
        .channel(`status-bar-${currentId}`)
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'pedidos', filter: `id=eq.${currentId}` },
          (payload) => {
            const nuevoEstado = normalizarEstadoPedido(payload.new.estado);

            if (nuevoEstado !== ultimoEstadoRef.current) {
              playStatusSound();
            }

            if (esEstadoFinalizado(nuevoEstado)) {
              setVisible(false);
              setPedido(null);
              localStorage.removeItem('pedido_id');
            } else {
              setPedido({ ...payload.new, estado: nuevoEstado });
              setVisible(true);
              ultimoEstadoRef.current = nuevoEstado;
            }
          }
        )
        .subscribe();
    }

    return () => {
      clearInterval(interval);
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
      }
    };
  }, []);

  if (!pedido || !visible) return null;

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[90] w-[92%] max-w-md">
      <Link href={`/pedido/${pedido.id}`}>
        <div className="bg-zinc-950/95 backdrop-blur-md border border-[#FFBC0D]/60 px-4 py-3 rounded-2xl shadow-[0_12px_30px_rgba(0,0,0,0.3)] flex items-center justify-between group active:scale-[0.98] transition-all duration-200">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`text-2xl shrink-0 ${pedido.estado === 'en_camino' ? 'animate-bounce' : 'animate-pulse'}`}>
              {pedido.estado === 'pendiente' && '📩'}
              {pedido.estado === 'pago_pendiente' && '💳'}
              {pedido.estado === 'confirmado' && '✅'}
              {pedido.estado === 'preparando' && '👨‍🍳'}
              {pedido.estado === 'listo' && '🍔'}
              {pedido.estado === 'en_camino' && '🛵'}
            </div>

            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase text-[#FFBC0D] tracking-wider leading-none mb-1">
                Tu pedido está
              </p>
              <p className="text-white font-extrabold text-sm tracking-tight truncate">
                {pedido.estado === 'pendiente' && 'Recibido'}
                {pedido.estado === 'pago_pendiente' && 'Pago pendiente'}
                {pedido.estado === 'confirmado' && 'Confirmado'}
                {pedido.estado === 'preparando' && 'En la parrilla'}
                {pedido.estado === 'listo' && 'Listo para salir'}
                {pedido.estado === 'en_camino' && '¡Yendo a tu casa!'}
              </p>
            </div>
          </div>

          <div className="bg-[#FFBC0D] text-zinc-950 px-3.5 py-1.5 rounded-xl font-extrabold text-xs group-hover:bg-white transition-colors shrink-0">
            Ver →
          </div>
        </div>
      </Link>
    </div>
  );
}