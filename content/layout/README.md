# store_layout.json — schema

The single source of truth for the store. When a real Havas branch is surveyed, change only this file; build, cameras, shelves and the plan all derive from it.

The full checks run in `node content/run.mjs validate`: schema plus semantic rules, then `content/blender/store_model.py --check`. `python content/blender/store_model.py --check --plan` writes `content/build/plan.png` and `content/build/shelves.json`.

**Axes:** metres, **Y up**, X across (left wall −X, right wall +X), Z depth (back wall −Z, entrance/front +Z). The floor is at Y=0 and the origin is the hall centre. These are the same axes as glTF/three.js. Blender sees `(x, −z, y)`. Plan points are `[x, z]`.

**Wall-local spans:** `span` is a world coordinate along the wall: X for the `front`/`back` walls, Z for the `left`/`right` walls.

| Key | Meaning |
| --- | --- |
| `schemaVersion` | `1` |
| `hall` | Interior `width` (X), `depth` (Z) and `height` (3.5–4.5). `wallThickness` (walls sit outside the interior). `floorTile`, `ceilingGrid`, `skirtingHeight`, `skirtingThickness` |
| `openings[]` | `{id, wall, span:[a,b], y:[bottom,top], kind: sliding_door \| window \| door_closed}` |
| `vestibule` | `rect {x:[..], z:[..]}`, `height`, `innerDoor {span, height}`, `floorMat {x, z}`, `securityGates [[x,z]...]` |
| `departments[]` | `{id, name:{uz, ru}}`. All 9 ids are required: produce, bread, dairy, meat, grocery, drinks, sweets, tea_coffee, household |
| `signs` | `size [w,h,t]`, `bottomY` (≥2.3 m, below the light lines), `items[] {department, pos:[x,z], yaw}`. Hanging, double-sided. Text is `name.uz` (upper case) plus `name.ru`, in brand colours |
| `gondolas.module` | `length` (bay), `depth` (double-sided footprint), `height` (1.8–2.0), `baseHeight`, `baseDepth`, `shelfDepth`, `levels` (including the base deck), `uprightSize` |
| `gondolas.endcap` | `depth`, `levels`, `height` |
| `gondolas.runs[]` | `{id, x, z:[z0,z1], faces:{west:{letter, department}, east:{...}}, endcaps:{front:id, back:id}}`. Aisles between runs must be 1.8–2.2 m |
| `wallUnits[]` | `{id, type: open_multideck \| door_cabinet \| bread_rack, wall, span, module, depth, height, levels, department, shelfPrefix}` |
| `produceIsland` | `tables[] {center, size:[x,z], facing}`, `tableHeight`, `crate [w,h,d]`, `tiers`, `tilt` (deg), `shelfPrefix`, `department` |
| `breadIsland` | `racks[] {center, length, yaw}`, `depth`, `height`, `levels`, `tilt`, `shelfPrefix`, `department` |
| `checkouts` | `counter {length, width, height}`, `z:[z0,z1]`, `lanes[] {id, x}`, `cashierSide` |
| `carts` | `size`, `corral {rect, rows, perRow, yaw}`, `loose[] {pos, yaw}` |
| `baskets` | `size`, `stacks[] {pos, count, yaw}`, `loose[]` |
| `ceiling.lightLines` | Suspended linear LED lines: `y` (diffuser height), `profile [w,h]`, `cct` (5000–6500 K), `lumensPerMetre` (stage 3 calibration), `lines[] {from:[x,z], to:[x,z]}` (axis-aligned) |
| `ceiling.diffusers` | Square supply-air diffusers: `size`, `positions [[x,z]...]` |
| `wallDetails` | `returnGrilles[] {wall, center, y, size}`, `fireExtinguishers[] {wall, center}` |
| `floorMarkings` | `items[] {kind: line \| hatched, from, to, width?}` |
| `spawn` | `{pos:[x,1.65,z], target}` |
| `cameras` | `eyeHeight` 1.65, `fov` 68 (vertical), `views[]` with exactly these ids, in order: entrance, produce, dairy, aisle, checkout, as `{id, label:{uz,ru}, pos, target}`. `node content/run.mjs cameras` writes `qa/cameras.json` |

## Shelf ids (planogram `shelf`)
One id per bay, module or door. The pattern is `^[A-Z]{1,2}\d{1,2}$`.

| Where | Id rule |
| --- | --- |
| Gondola faces | Run G1 west/east = `A`/`B`, G2 = `C`/`D`, … G7 = `M`/`N`. Bays are numbered 1.. from the **front (entrance) end**, e.g. `A1`…`A10` |
| Endcaps | `XF1..XF7` (front), `XB1..XB7` (back) |
| Wall units | `shelfPrefix` + module index, counted along the unit's local X: dairy `DY1..6`, meat doors `MT1..10`, drinks doors `DR1..16`, produce wall `PW1..3`, bread wall `BR1..6` |
| Produce tables | `PT1..4`. `level` = tier, `slot` = crate |
| Bread island | `BI1..4` (two faces per rack) |

`level` 1 is the lowest surface (the base deck). Each shelf in `shelves.json` has `origin` (front-bottom-centre), `normal` (facing the customer), `along`, `width`, `depth`, and `levels[] {level, y, clearance}`.
