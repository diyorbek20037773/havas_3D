/** Minimal typed view of store_layout.json (see content/layout/README.md). Y up, metres, [x, z]. */
export type Pt = [number, number];
export type LocalName = { uz: string; ru: string };

export interface StoreLayout {
  hall: { width: number; depth: number; height: number };
  vestibule: {
    rect: { x: [number, number]; z: [number, number] };
    innerDoor: { span: [number, number] };
    securityGates: Pt[];
  };
  departments: { id: string; name: LocalName }[];
  gondolas: {
    module: { depth: number };
    endcap: { depth: number };
    runs: {
      id: string;
      x: number;
      z: [number, number];
      faces: Record<'west' | 'east', { letter: string; department: string }>;
    }[];
  };
  wallUnits: {
    id: string;
    wall: 'front' | 'back' | 'left' | 'right';
    span: [number, number];
    depth: number;
    department: string;
  }[];
  produceIsland: {
    department: string;
    tables: { center: Pt; size: Pt }[];
  };
  breadIsland: {
    department: string;
    racks: { center: Pt; length: number; yaw: number }[];
    depth: number;
  };
  checkouts: {
    counter: { length: number; width: number };
    z: [number, number];
    lanes: { id: string; x: number }[];
  };
  carts: {
    size: [number, number, number];
    corral: { rect: { x: [number, number]; z: [number, number] } };
    loose: { pos: Pt; yaw: number }[];
  };
  baskets: {
    size: [number, number, number];
    stacks: { pos: Pt; count: number; yaw: number }[];
    loose: { pos: Pt; yaw: number }[];
  };
  spawn: { pos: [number, number, number]; target: [number, number, number] };
  /** Floor promo stacks on EUR pallets (1.2 x 0.8 m). */
  pallets?: { id: string; pos: Pt; yaw?: number }[];
  /** Free-standing promo bins (size = [w, d, h]). */
  promoBins?: { id: string; pos: Pt; yaw?: number; size?: [number, number, number] }[];
}
