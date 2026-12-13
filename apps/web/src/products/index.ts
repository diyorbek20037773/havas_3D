/**
 * Light public API of the product layer (safe to import from the main bundle).
 * The heavy part (productWorld.ts: meshes, atlas, LOD) is code-split and registers itself here.
 *
 *   pickProduct(raycaster, maxDist = 2.5) -> productId | null   (player: setPickProduct)
 *   highlightProducts(ids)                                       (recipes/search: soft glow on the shelves)
 */
import type { Raycaster } from 'three/webgpu';

export { highlightProducts, highlightedIds } from '../state/ui';

export type PickFn = (raycaster: Raycaster, maxDist: number) => string | null;

let impl: PickFn | null = null;

/** Called by productWorld once products are on the shelves. */
export function setPickImpl(fn: PickFn | null): void {
  impl = fn;
}

/** Product under the ray within maxDist metres (shelf blocks, crates), or null. */
export function pickProduct(raycaster: Raycaster, maxDist = 2.5): string | null {
  return impl ? impl(raycaster, maxDist) : null;
}
