// store/cartStore.ts
"use client";

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { Burger } from '@/types';

export type BurgerVariant = 'regular' | 'super';

export const VARIANT_PRICES: Record<BurgerVariant, number> = {
  regular: 0,
  super: 2000,
};

export const VARIANT_LABELS: Record<BurgerVariant, string> = {
  regular: 'Regular (85g · Pan sésamo)',
  super: 'Súper (125g · Pan Fargo)',
};

export interface Adicional {
  id: string | number;
  nombre: string;
  precio: number;
}

export interface CartItem extends Burger {
  quantity: number;
  extrasElegidos: Adicional[];
  variant: BurgerVariant;
  variantLabel: string;
  variantDelta: number;
  precioUnitarioTotal: number;
  cartId: string;
}

function resolverVarianteEntrada(
  burger: Burger & { variant?: string; variante?: string; variantDelta?: number },
  variantArg?: BurgerVariant
): BurgerVariant {
  const raw = String(variantArg ?? burger.variant ?? burger.variante ?? 'regular').toLowerCase();
  return raw === 'super' || raw === 'súper' ? 'super' : 'regular';
}

interface CartState {
  items: CartItem[];
  addItem: (burger: Burger & { variant?: string; variante?: string; variantDelta?: number }, extras?: Adicional[], variant?: BurgerVariant) => void;
  decreaseQuantity: (cartId: string) => void;
  removeItem: (cartId: string) => void;
  clearCart: () => void;
  total: () => number;
  setItems: (items: CartItem[]) => void;
  mergeItems: (items: CartItem[]) => void;
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],

      setItems: (items: CartItem[]) => set({ items }),

      mergeItems: (newItems: CartItem[]) => {
        const currentItems = get().items;
        const mergedItems = [...currentItems];

        newItems.forEach((newItem) => {
          const variante = resolverVarianteEntrada(newItem);
          const normalizado: CartItem = {
            ...newItem,
            variant: variante,
            variantLabel: newItem.variantLabel || VARIANT_LABELS[variante],
            variantDelta: typeof newItem.variantDelta === 'number' ? newItem.variantDelta : VARIANT_PRICES[variante],
          };

          const existingIndex = mergedItems.findIndex(
            (item) => item.cartId === normalizado.cartId
          );
          if (existingIndex >= 0) {
            mergedItems[existingIndex] = {
              ...mergedItems[existingIndex],
              quantity: mergedItems[existingIndex].quantity + normalizado.quantity,
            };
          } else {
            mergedItems.push(normalizado);
          }
        });

        set({ items: mergedItems });
      },

      addItem: (burger, extras = [], variant) => set((state) => {
        // Bloquear productos sin stock (defensa en profundidad)
        if (burger.disponible === false) {
          console.warn('Producto sin stock, no se agrega:', burger.nombre);
          return state;
        }

        const resolvedVariant = resolverVarianteEntrada(burger, variant);
        const variantDelta =
          typeof burger.variantDelta === 'number' && !variant
            ? burger.variantDelta
            : VARIANT_PRICES[resolvedVariant];
        const variantLabel = VARIANT_LABELS[resolvedVariant];

        const precioExtras = extras.reduce((acc, curr) => acc + Number(curr.precio || 0), 0);
        const precioBase = Number(burger.precio || 0);
        const precioUnitarioTotal = precioBase + variantDelta + precioExtras;

        const extrasKey = extras.length > 0
          ? extras.map(e => e.id).sort().join('-')
          : 'base';

        const cartId = `${burger.id}-${resolvedVariant}-${extrasKey}`;

        const existing = state.items.find(i => i.cartId === cartId);

        if (existing) {
          const updatedItems = state.items.map(i =>
            i.cartId === cartId
              ? { ...i, quantity: i.quantity + 1 }
              : i
          );
          return { items: updatedItems };
        }

        const newItem: CartItem = {
          ...burger,
          cartId,
          quantity: 1,
          extrasElegidos: extras,
          variant: resolvedVariant,
          variantLabel,
          variantDelta,
          precioUnitarioTotal,
        };

        return { items: [...state.items, newItem] };
      }),

      decreaseQuantity: (cartId) => set((state) => {
        const item = state.items.find(i => i.cartId === cartId);
        if (item && item.quantity > 1) {
          const updatedItems = state.items.map(i =>
            i.cartId === cartId ? { ...i, quantity: i.quantity - 1 } : i
          );
          return { items: updatedItems };
        }
        return { items: state.items.filter(i => i.cartId !== cartId) };
      }),

      removeItem: (cartId) => set((state) => ({
        items: state.items.filter(i => i.cartId !== cartId)
      })),

      clearCart: () => set({ items: [] }),

      total: () => {
        const currentItems = get().items;
        return currentItems.reduce((acc, item) =>
          acc + (Number(item.precioUnitarioTotal || 0) * item.quantity), 0
        );
      },
    }),
    {
      name: 'krusty-cart-storage-v5',
      storage: createJSONStorage(() => localStorage),
      skipHydration: false,
      onRehydrateStorage: () => (state) => {
        if (!state?.items?.length) return;
        state.items = state.items.map((item) => {
          const resolvedVariant = resolverVarianteEntrada(item);
          return {
            ...item,
            variant: resolvedVariant,
            variantLabel: item.variantLabel || VARIANT_LABELS[resolvedVariant],
            variantDelta:
              typeof item.variantDelta === 'number'
                ? item.variantDelta
                : VARIANT_PRICES[resolvedVariant],
          };
        });
      },
    }
  )
);