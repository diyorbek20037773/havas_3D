import { beforeEach, describe, expect, it } from 'vitest';
import { addMany, addToCart, cart, clampQty, clearCart, removeFromCart, setQty } from './cart';

describe('cart', () => {
  beforeEach(() => clearCart());
  it('clamps quantity to 1..50', () => {
    expect(clampQty(0)).toBe(1);
    expect(clampQty(99)).toBe(50);
    expect(clampQty(NaN)).toBe(1);
  });
  it('adds, merges, sets and removes', () => {
    addToCart('a');
    addToCart('a', 2);
    expect(cart.value).toEqual({ a: 3 });
    setQty('a', 7);
    addMany([
      { productId: 'a', qty: 50 },
      { productId: 'b', qty: 2 },
    ]);
    expect(cart.value).toEqual({ a: 50, b: 2 });
    removeFromCart('a');
    expect(cart.value).toEqual({ b: 2 });
  });
});
