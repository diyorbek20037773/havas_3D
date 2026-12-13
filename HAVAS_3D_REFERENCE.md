# HAVAS 3D — Visual reference & implementation brief

Research date: 2026-12-13. Audience: Claude Code / 3D developer. Language of implementation brief: English for precise technical instructions; customer UI: Uzbek (default), Russian, English.

## 0. Mission and evidence rules
Build a customer-facing, browser-based virtual HAVAS discount grocery store, inspired by https://korzinka.visage.my/. This is a standalone B2C experience, NOT an employee dashboard, surveillance system or NeoVision integration. Aim for at least the competitor's usability and visual quality; parity is a target, not a verified result. Do not claim this is a scan of a real branch until actual capture data exists.

Evidence tags: **OBSERVED** = supported by linked public reference or its published visual description; **PROPOSED** = synthetic design choice, not a measured HAVAS standard; **UNKNOWN** = needs branch survey or approved brand assets. No exact floor plan, official color codes, current SKU inventory or camera footage was supplied. Do not invent them as facts.

## 1. Brand and business
HAVAS is an Uzbekistan neighborhood discount grocery chain focused on affordable everyday essentials, convenient local access, local and international brands and own-production goods. Official brand website: https://www.havasfood.uz/o-nas/ . Official holding profile: https://www.havasholding.uz/en/project/havas-food/ . Historical sources differ on founding year (2018 vs 7 March 2019); irrelevant to scene, do not display as definitive. Official pages mention 351 stores and about 1250 food product types, but these are page snapshots, not live counts. Weekly promotions are published at https://havasfood.uz/ .

## 2. Visual reference library — open these before modeling
These are external reference links, not locally downloaded image files. Network DNS prevented asset downloads. YouTube descriptions were retrieved, not video frames or transcripts. Use a browser or obtain permission to download assets, then inspect them locally. Do not assume Claude Code can see remote images merely because they are linked in Markdown.

| ID | Reference | What to inspect |
|---|---|---|
| R01 | [Official HAVAS about / photo gallery](https://www.havasfood.uz/o-nas/) | Brand, actual store photos |
| R02 | [HAVAS brand award submission, page 2](https://marketing.uz/brend-goda-2021/uz/uploads/works/pdf/ca73c77961544789561bbab4d604d217.pdf#page=2) | Logo and architectural facade rendering |
| R03 | [Brand submission, page 4](https://marketing.uz/brend-goda-2021/uz/uploads/works/pdf/ca73c77961544789561bbab4d604d217.pdf#page=4) | Logo lockup, uniforms, shelving |
| R04 | [Brand submission, page 6](https://marketing.uz/brend-goda-2021/uz/uploads/works/pdf/ca73c77961544789561bbab4d604d217.pdf#page=6) | Extensive real-store photo collage: facade, aisles, produce, chillers |
| R05 | [Retail conference HAVAS presentation, page 2](https://crystals.ru/upload/docs/retailconf2024/Havas_uz_2024.pdf#page=2) | Store opening facade, signage |
| R06 | [Official holding article, 2026](https://havasholding.uz/en/article/how-havas-discount-stores-changed-the-retail-market-in-uzbekistan/) | Brand context and photos |
| R07 | [Official Telegram photo report](https://t.me/s/havasuz?after=628) | Actual branch opening photos |
| R08 | [Yangihayot branch photo gallery](https://yandex.uz/maps/org/112037313589/gallery/) | Branch-specific exterior references |
| R09 | [Uchtepa branch panorama](https://yandex.com/maps/org/havas/240223902698/panorama/) | Street context; not a verified interior tour |
| R10 | [M2AD HAVAS / Adler Group concept](https://m2ad.uz/projects/havas) | 900 m² design concept, explicitly UNBUILT; do not treat as typical real store |
| R11 | [Official weekly offers](https://havasfood.uz/) | Product categories and promotion graphic references; prices change |
| R12 | [YouTube: Prices at Havas in Tashkent, store review](https://www.youtube.com/watch?v=QuuhYpRjV8Q) | Published 2026-08-21; description says walkthrough of departments, groceries and prices. Frames not inspected. |
| R13 | [YouTube search: HAVAS do'kon ochilishi](https://www.youtube.com/results?search_query=HAVAS+do%27kon+ochilishi) | Discover more opening videos; search link, not reviewed evidence |
| R14 | [YouTube search: Хавас Ташкент обзор магазина](https://www.youtube.com/results?search_query=Хавас+Ташкент+обзор+магазина) | Discover walkthroughs; search link, not reviewed evidence |

### Video review protocol
For R12 and additional authorized footage, extract representative frames at entrance, each aisle, shelf close-up, produce, refrigeration, checkout, ceiling and exit. Record actual timestamp, branch identity if known, visible materials, signs, estimated dimensions and confidence. Do not fabricate timestamps. Blur faces and avoid personal data. Example for a legally obtained local video: `ffmpeg -i walkthrough.mp4 -vf fps=1/5 references/frames/frame_%05d.jpg`. Use frames as reference, not as textures without permission.

## 3. Brand identity and facade
**OBSERVED (R02–R05):** green and yellow brand identity; large yellow H on green field, white uppercase HAVAS wordmark below, yellow border in historical lockup. Yellow facade fascia with green accents, green-framed glazing, glass entrance, branded signs. Some examples have Uzbek and Russian affordability slogans: “Bizda arzonroq” / “У нас дешевле”. Opening decorations include flags and balloons; omit from everyday scene unless requested.

**PROPOSED palette (not official sampled colors):**

| Role | Hex |
|---|---|
| Brand green | #16823B |
| Deep green | #10652E |
| Brand yellow | #FFD229 |
| White | #FFFFFF |
| Shelf metal | #D5D8D6 |
| Floor neutral | #BFC1BB |
| Text | #202820 |

Use actual approved logo SVG/PNG when provided. Do not redraw the H as a different brand or stretch it. Placeholder text HAVAS is acceptable during development, explicitly mark it provisional. Keep yellow/green signage accents rather than painting every interior surface green. Use clean white/neutral customer UI.

## 4. Interior visual language
**OBSERVED (R04):** bright retail interiors, white ceilings, grocery shelving, packaged goods, fruit/vegetable displays, chilled food displays, green staff clothing. Photos show varied branches; they do not establish a single universal layout.

**PROPOSED:** compact practical discount store, not luxury mall or warehouse club. Neutral tiled floor, white walls/ceiling, simple metal gondolas, realistic price rails, densely stocked shelves, practical rectangular LED lighting, modest signs. Use product color diversity, subtle material wear and irregular stock facings without clutter. No neon sci-fi, cartoon style, floating products or exaggerated reflections. Do not model people in initial scene.

## 5. Synthetic pilot floor plan (meters; NOT measured)
Coordinate convention: Y up, X across, Z depth; floor Y=0. Interior X=-9..9, Z=-12..12 (18 x 24 m = 432 m²), ceiling Y=3.5. Front is positive Z. Camera starts (0,1.65,10.5), looking toward -Z. Entrance centered at Z=12, width 2.4. All positions below are provisional and must be replaced after actual survey.

| Zone | X range | Z range | Notes |
|---|---|---|---|
| Entrance | -2..2 | 9..12 | Clear path, welcome sign |
| Produce | -8..-4 | 6..10 | Low crates, fruits and vegetables |
| Checkout | 4..8 | 6..10 | Two compact counters, queue space |
| Gondola A | -6..-4.8 | -6..4 | Dry groceries |
| Gondola B | -2.8..-1.6 | -6..4 | Snacks / tea |
| Gondola C | 1.6..2.8 | -6..4 | Household / staples |
| Gondola D | 4.8..6 | -6..4 | Drinks / packaged foods |
| Refrigeration | -8.7..-7.5 | -9..3 | Chilled food, dairy |
| Rear wall | -7..7 | -11.5..-10.3 | Freezers / refrigerated displays |
| Right wall | 7.5..8.7 | -9..3 | Drinks / packaged goods |

Keep central cross-aisles and perimeter paths connected. Main aisles target >=1.5 m clear, no collision boxes in paths. Validate with navmesh, not just visual appearance. Do not include non-public stockroom interiors.

```text
BACK / -Z
+-----------------------------------+
|       CHILLERS / FREEZERS          |
|                                   |
| C   A     B       C     D      W  |
| C   A     B       C     D      W  |
| C   A     B       C     D      W  |
|                                   |
| PRODUCE                 CHECKOUT  |
|           ENTRY / EXIT            |
+-----------------------------------+
FRONT / +Z
```

## 6. Asset inventory and dimensions (proposed)
| Asset | Dimensions / modeling instructions |
|---|---|
| Gondola module | 1.0m long x 1.2m double-sided depth x 1.8m tall; 4–5 shelf levels, metal uprights, base plinth, price rails |
| Wall shelf | 1.0 x 0.45 x 2.0m; back panel and 5 shelves |
| Produce display | 1.2 x 0.8 x 0.9m; angled trays, crates, varied produce |
| Upright chiller | 1.25 x 0.8 x 2.1m; glass doors, frames, interior lighting, products |
| Chest freezer | 1.5 x 0.8 x 0.9m; glass top, restrained reflections |
| Checkout | 2.2 x 0.9 x 0.9m; belt, scanner, terminal, bagging surface |
| Basket | 0.45 x 0.3 x 0.25m; perforated plastic, handle |
| Cart | 0.9 x 0.55 x 1.0m; metal frame, wheels |
| Floor tile | 0.6 x 0.6m repeatable PBR material, subtle grout |
| LED fixture | 1.2 x 0.12m; neutral white 4000–5000K target |
| Price label | Small white rectangular card with dark text; use demo labels, no live price claims |
| Department sign | Uzbek text, green/yellow accents; readable from aisle |
| Entrance | Glass door panels, green frames, approved HAVAS sign |

Product families: milk cartons, yogurt cups, water bottles, juice cartons, oil bottles, flour/rice/sugar bags, pasta boxes, canned foods, biscuits, tea, bread, apples, bananas, potatoes, onions, detergent and hygiene goods. Generic packaging initially; actual licensed brand textures only with approval. Model 20–40 reusable base meshes with atlas variations, believable scale and orientation. Place products on shelf surfaces, not intersecting or floating. Use seeded random variation and instancing. Do not invent actual HAVAS private labels or prices.

## 7. Rendering and implementation
Phase A: build a synthetic navigable store using PlayCanvas + TypeScript + Vite. Use Blender for GLB assets, or generate geometry with code for initial prototype. Use PBR materials, baked ambient occlusion where possible, texture atlases, instanced products, shadow budget and mobile quality levels. This is genuine mesh-based 3D, not Gaussian Splatting. A real Gaussian scene cannot be fabricated from a textual brief.

Phase B: capture an authorized real branch with overlapping photos/video, process with Postshot or Nerfstudio/COLMAP, export Gaussian PLY, clean and compress in SuperSplat, load SOG or supported streamed format in PlayCanvas. Calibrate orientation and scale against measured distances. Build separate collision/navmesh aligned to the scan. Keep public UI and navigation independent of rendering backend. Verify exact API and versions against official docs before coding: https://developer.playcanvas.com/ ; https://github.com/playcanvas/supersplat-viewer ; https://superspl.at/editor .

Suggested repo:
```text
havas-3d/
  public/assets/{brand,models,textures,scans}/
  references/{photos,frames,manifest.json}/
  src/{main.ts,scene/,navigation/,ui/,data/,i18n/}
  tests/
  README.md
```
Scene config should contain store bounds, spawn pose, zone destinations, obstacles, asset paths and source/provenance. Use asset paths relative to deployment base. If scan missing, explicitly display synthetic demo; do not silently claim real capture.

## 8. Customer UX (required)
- Full-screen eye-level store, clear entrance and recognizable departments. No login or installation for browsing.
- Tap/click floor to walk along a valid path; drag to look; optional WASD desktop. Mobile touch controls and obvious reset/home. Avoid pointer lock as mandatory interaction.
- Smooth camera easing, no head bob by default, reduced-motion option, no camera clipping or movement through shelves. Reject invalid destinations; route around obstacles with A* / navmesh.
- Mini-map with current position and department shortcuts. Search by category or demo product; navigate to a reachable viewing point, not inside shelf.
- Uzbek default, Russian and English switch. Labels: Do‘kon, Bo‘limlar, Xarita, Qidirish, Aksiyalar, Kirish, Chiqish, Meva va sabzavotlar, Sut mahsulotlari, Non mahsulotlari, Ichimliklar, Oziq-ovqat, Maishiy mahsulotlar.
- Optional product information panel, weekly offer links and auto tour. No checkout/payment unless a real commerce API is approved. Demo prices must be explicitly labeled.
- Responsive accessible controls (44px touch target), keyboard navigation, readable contrast, loading progress, retry, quality toggle, fallback static map or panorama when WebGL unavailable. No employee tools or surveillance.

## 9. Quality gates and benchmarking
Compare with https://korzinka.visage.my/ on same mobile and desktop devices, same network, cold/warm cache. Record time to interactive, transfer bytes, FPS, input latency, crashes, ease of finding a department and completion time. Target >=30 FPS on representative midrange phone, >=60 desktop where possible; first interactive view 3–5s on defined test network, not guaranteed. Use progressive loading and adaptive pixel ratio. Test iOS Safari and Android Chrome, desktop Chrome/Edge, portrait/landscape. Verify collision, all zone routes, language switching, search, reset, missing assets and low bandwidth. Obtain feedback from ordinary shoppers unfamiliar with games. Do not assert superiority until measured.

## 10. Reference asset acquisition checklist
- Approved current logo vector and brand guidelines (exact colors/fonts).
- Front facade, entrance, all four interior walls, ceiling, floor, checkout, each aisle from both ends, produce/chiller/freezer closeups, shelf labels and representative packaging.
- Branch floor plan or laser measurements; aisle widths, shelf heights, ceiling height, entrance location.
- Authorized overlapping capture for real scan, without identifiable shoppers.
- Save files under references/ with manifest: source URL, branch, capture date, rights, observed features, confidence. Do not redistribute third-party images or use them commercially without permission.

## 11. Claude Code execution prompt
Read this entire document first. Build a polished runnable HAVAS customer virtual store, not a dashboard. Start by inspecting the repository and available assets; preserve existing useful code. Use the synthetic pilot plan only if no measured branch plan is available. Build actual interactive 3D geometry, not a static screenshot or a 2D mockup. Prioritize realistic proportions, fully stocked shelves, neutral retail materials, accurate green/yellow brand accents, smooth click-to-walk, mobile navigation, department shortcuts and clear loading. Use approved logo if available; otherwise provisional wordmark. Keep assets modular and make it possible to replace mesh rendering with a real Gaussian scan later. Run dependency install, typecheck, build, tests and browser smoke tests if environment allows. Report failures honestly. Include README with setup commands, controls, asset replacement and known limitations. Do not fabricate downloaded photos, video analysis, real scan, official dimensions, actual prices or benchmark results. Do not integrate NeoVision.
