# Third-party material in content/

| Item | Licence | Where | Notes |
| --- | --- | --- | --- |
| PBR textures (ambientCG, Poly Haven) | CC0 1.0 | `content/textures/*/` (not committed; `fetch_textures.mjs`) | Full list with authors and URLs: `content/textures/LICENSES.md` |
| PT Sans Bold font (ParaType) | SIL OFL 1.1 | `content/fonts/PT_Sans-Web-Bold.ttf`, licence `content/fonts/PT_Sans-OFL.txt` | Hanging department signs |
| PT Sans Regular font (ParaType) | SIL OFL 1.1 | `content/fonts/PT_Sans-Web-Regular.ttf`, licence `content/fonts/PT_Sans-OFL.txt` | Packaging small print, price cards |
| PT Sans Narrow Bold font (ParaType) | SIL OFL 1.1 | `content/fonts/PT_Sans-Narrow-Web-Bold.ttf`, licence `content/fonts/PT_Sans_Narrow-OFL.txt` | Packaging titles, price card numbers |
| PT Serif Bold font (ParaType) | SIL OFL 1.1 | `content/fonts/PT_Serif-Web-Bold.ttf`, licence `content/fonts/PT_Serif-OFL.txt` | Packaging brand marks |
| Web subsets of the four fonts above | SIL OFL 1.1 (modified version: subset to Latin/Cyrillic; Reserved Font Names removed, families renamed "Hv Sans", "Hv Sans Narrow", "Hv Serif" per OFL §3) | `apps/web/public/assets/fonts/*.woff` + OFL texts | Runtime label atlas (`apps/web/src/products/labels`) |

## Code
No third-party code is copied into this directory. The projects below were read for ideas only:
- techinz/blender-batch-lightmap-baker
- subgression/lightmap-bakery
- gillesboisson/blender-probes-export (MIT)
- The Lightmapper (GPL; ideas only, nothing taken)

Notes are in `content/RESEARCH.md`. The minimal ZIP reader in `textures/fetch_textures.mjs` is original code, written to the public PKWARE APPNOTE format.
Nothing from korzinka.visage.my is used anywhere.
