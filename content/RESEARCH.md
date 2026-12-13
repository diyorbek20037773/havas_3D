# Stage 2 research notes (lightmaps for three.js, texture set)

## three.js r187: how `lightMap` works (read from `node_modules/three`, not from memory)
- `WebGPURenderer` swaps `MeshStandardMaterial` for `MeshStandardNodeMaterial` (`renderers/webgpu/nodes/StandardNodeLibrary.js`), so plain materials from `GLTFLoader` work on both WebGPU and the WebGL2 fallback.
- Node path: `NodeMaterial.setupLightMap()` wraps `materialLightMap` in an `IrradianceNode`. `MaterialNode.LIGHT_MAP` = `lightMap.rgb * lightMapIntensity`. So **`lightMap` and `lightMapIntensity` are both honoured.**
- It is added to `irradiance`. Then `PhysicalLightingModel.indirectDiffuse` = `irradiance * BRDF_Lambert` (albedo/π) × (1 − specular energy). So with a Cycles *diffuse-light* bake (pass_filter DIRECT+INDIRECT, no COLOR), the matching intensity is `lightMapIntensity ≈ π`. Otherwise divide by π at bake time. We confirm it by comparing renders in stage 4.
- UV channel: `TextureNode` samples `uv(texture.channel)`, and `uv(1)` is the attribute `uv1`. `GLTFLoader` maps `TEXCOORD_1 → uv1`. **Set `lightMap.channel = 1`**, because the default is 0, which would reuse the tiling UV0. The WebGL program does the same (`lightMapUv = getChannel(lightMap.channel)`).
- `envMap` also feeds irradiance. Keep the store PMREM for specular, and keep `envMapIntensity` low on lightmapped meshes so diffuse light is not counted twice.

## Blender 4.2+ headless bake (plan for `bake_lightmaps.py`, stage 3)
Patterns come from public Blender→three.js lightmap tools: techinz/blender-batch-lightmap-baker, subgression/lightmap-bakery and gillesboisson/blender-probes-export (MIT; JSON probe manifest + packed EXR). The Lightmapper add-on was read for ideas only; it is GPL and no code was taken. No code was copied (see THIRD_PARTY.md).
1. For objects in `STATIC_*` collections, add a second UV layer `Lightmap` (index 1, so it exports as TEXCOORD_1). Make it active for editing but not for rendering. Then run `uv.smart_project(island_margin)` or `uv.lightmap_pack` and `uv.pack_islands(margin)` per atlas group. Use the `havas_lm_density` texel density (texels/m) to size the atlases.
2. Put an unconnected, *active* Image Texture node, pointing at the atlas, into every material. Then run `bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT','INDIRECT'}, margin=16, margin_type='EXTEND')` on GPU.
3. Cycles does **not** denoise bakes. Run OIDN afterwards through the compositor `Denoise` node, with albedo and normal bakes as guides. Write `OPEN_EXR` half float. Check for seams, dark spots and light leaks. If any appear, raise the margin or resolution and bake again.
4. glTF has no lightmap slot. Export the atlas name/offset per object in `extras` and attach `lightMap` at runtime.
5. Caveat: with caustics off, Cycles glass blocks shadow rays, so daylight through the glazing is lost. In stage 3, use a light-path "shadow ray → transparent" trick for baking only, or an area-light portal at the windows.

## Texture set (all CC0; see `textures/LICENSES.md`, fetched by `textures/fetch_textures.mjs`)
| Use | Source |
| --- | --- |
| Floor: 600 mm light-grey polished porcelain | ambientCG Terrazzo013, desaturated, random 90° per tile, recessed grout, 4.8 m wear roughness (SurfaceImperfections003) |
| Walls | ambientCG PaintedPlaster017 (albedo normalised to 0.77) |
| Ceiling: 600 grid acoustic tiles | ambientCG OfficeCeiling001 (0.79) |
| Paint, plastics | colour + Plastic006 roughness/normal + plaster mottling |
| Brushed steel | Metal009 |
| Chrome | Metal049A + Fingerprints009 smudges |
| Rubber | Rubber004 |
| Wood | Poly Haven white_oak_veneer |
| Exterior | Poly Haven concrete_pavement |
| Sign font | PT Sans Bold (OFL, Latin + Cyrillic) |

All maps are composed by `material_specs.py` into plain images wired straight to Principled, so the look survives glTF export.
