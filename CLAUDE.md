# CLAUDE.md — Havas 3D Do'kon (demo)

Bu fayl Claude Code uchun loyiha qo'llanmasi. Har sessiya boshida to'liq o'qilsin. Ish 20-bo'limdagi bosqichlar tartibida bajariladi; har bosqich o'z "Tekshiruv" shartidan o'tmaguncha keyingisiga o'tilmaydi.

## 1. Loyiha nima

Havas supermarketining brauzerda ishlaydigan **fotorealistik** 3D nusxasi. Xaridor havolani telefonda yoki kompyuterda ochadi, do'konni aylanadi, mahsulot oladi, retsept bo'yicha savat to'ldiradi va buyurtma beradi. Buyurtma Havas operatorining Telegram guruhiga real tushadi. Birinchi maqsad: Havas rahbariyati ishlatib ko'rib, loyihani tasdiqlashi.

**Bu loyiha XARIDORLAR uchun.** NeoVision (xodimlar va ma'muriyat uchun kamera/analitika tizimi) bilan umumiy kod, baza, domen yoki ma'lumot YO'Q. NeoVision'ni import qilma, unga havola qilma, unga API chaqirma.

**Ko'chirish taqiqlangan:** korzinka.visage.my kodi, modeli, shrifti yoki dizaynidan hech narsa olinmaydi. U faqat sifat mezoni.

## 2. QAT'IY TALAB: grafika Korzinka 3D'dan yaxshi, "multik" emas

Bu loyihaning eng muhim talabi. Funksiya ishlasa-yu, sahna o'yinchoq yoki multik kabi ko'rinsa, loyiha muvaffaqiyatsiz hisoblanadi.

Fotorealizmga erishish yo'li: **yorug'lik Blender Cycles'da oldindan hisoblanadi (bake)** va brauzerda tayyor lightmap sifatida ko'rsatiladi. Shu tufayli telefonda ham qimmat real vaqtli soya va global yoritishsiz kino sifatidagi yorug'lik olinadi. Real vaqtda faqat mahsulotlar, aks-sado (reflection) va post-effektlar hisoblanadi.

### "Multik" ko'rinishga qarshi qoidalar (har biri majburiy)

1. **Tekis rang taqiqlangan.** Har bir sirt PBR materialga ega: albedo + roughness + normal (+ kerak bo'lsa metalness, AO). Bir xil rangli katta sirt bo'lmasin; pol, devor, shift, javon metalida mayda notekislik va ishqalanish izlari (roughness variatsiyasi) bo'lsin.
2. **To'yingan "o'yinchoq" ranglar taqiqlangan.** Albedo qiymatlari real diapazonda: oq devor ~0.75–0.8 sRGB, qora ~0.04 dan past emas. Brend ranglari faqat yozuv, bannerlar va narx yorliqlarida.
3. **Real masshtab.** 1 birlik = 1 metr. Javon balandligi 1.8–2.0 m, qatorlar orasi 1.8–2.2 m, shift 3.5–4.5 m, mahsulot o'lchamlari real (1 l sut qutisi 7×7×19 sm).
4. **Yorug'lik fizik asoslangan.** Supermarket: shiftdagi uzun LED lampalar (5000–6500K), sovutgichlarning ichki yoritilishi, kirish eshigidan kunduzgi yorug'lik. Hammasi Cycles'da bake qilinadi; bounce yorug'lik va soyalar lightmap'da bo'ladi.
5. **Kontakt soyalar va AO.** Har bir mahsulot va javon tagida yumshoq kontakt soya bo'lsin. "Havoda suzayotgan" obyekt bo'lmasin.
6. **Pol aks-sadosi.** Yaltiroq plitka polda chiroqlar va javonlar xira aks etadi (medium/high darajada screen-space yoki planar reflection; low'da environment map).
7. **Mahsulot materiallari.** Karton matli, PET butilka shaffof + yaltiroq (transmission yoki arzon fresnel), metall banka anizotrop yaltiroq, plastik paketlar yarim yaltiroq. Hammasi bir xil plastik ko'rinmasin.
8. **Javonlar to'la va tartibsiz emas, lekin "kompyuter tekisligida" ham emas.** Har instansga ±1–3 mm siljish, ±1–2° burilish, ba'zi qatorlarda 1–2 ta mahsulot yetishmasligi. Mukammal bir xillik sun'iy ko'rinadi.
9. **Detal zichligi.** Narx yorliqlari (javon chetida), bo'lim osma yozuvlari, sovutgich eshiklari, savat va aravachalar, kassalar, plintuslar, ventilyatsiya panjaralari, o't o'chirgich, yerdagi xavfsizlik chiziqlari.
10. **Rang korreksiyasi.** AgX tonemapping (yoki ACES), to'g'ri sRGB chiqish, yengil vignette, yengil bloom faqat yorqin chiroqlarda. Ortiqcha bloom va kontrast taqiqlangan.
11. **Silliq chiziqlar.** Anti-aliasing majburiy (TAA yoki SMAA; low'da FXAA). Zinapoya qirralar ko'rinmasin.
12. **Kamera.** Ko'z balandligi 1.65 m, FOV 65–70, harakatda juda yengil tebranish (o'chirilishi mumkin), silliq tezlanish va to'xtash.

### Vizual qabul darvozasi (har vizual bosqich oxirida)

- `qa/reference/` papkasida Korzinka 3D'ning foydalanuvchi olgan skrinshotlari turadi (kirish, meva bo'limi, sut javoni, qator bo'ylab ko'rinish, kassa). Ularni foydalanuvchi qo'yadi; Claude Code ularni o'zi yuklab olmaydi.
- `npm run shots` Playwright orqali Havas sahnasidan xuddi shunday 5 ta burchakdan skrinshot oladi (`qa/shots/`) va `qa/compare.html` yasaydi: chapda Korzinka, o'ngda Havas.
- Claude Code skrinshotlarni o'zi ko'zdan kechiradi va har biri uchun yozma baho beradi: yorug'lik, materiallar, detal, realizm. Qaysi jihatda Havas past bo'lsa, tuzatadi va qayta suratga oladi.
- Yakuniy "Havas yaxshiroq" qarorini **foydalanuvchi** beradi. U tasdiqlamaguncha vizual ish tugagan hisoblanmaydi.

## 3. Unreal Engine ishlatilmaydi

UE5'da rasmiy brauzer eksporti yo'q. Rasmiy yo'l Pixel Streaming: har bir foydalanuvchi uchun serverda GPU ishlaydi va video oqim yuboriladi, bu qimmat va telefon internetida kechikadi. Uchinchi tomon WebGPU portlari yopiq va tijoriy. Shuning uchun Unreal ishlatilmaydi. Unreal sifatini beradigan narsa yorug'lik va materiallar; ular bu loyihada Blender Cycles bake + PBR orqali olinadi.

## 4. Texnologiyalar (o'zgartirmasdan oldin so'ra)

| Qatlam | Tanlov |
| --- | --- |
| Til | TypeScript (strict) |
| Build | Vite |
| 3D runtime | Three.js, `three/webgpu` importi (WebGPU, yo'q bo'lsa avtomatik WebGL2) |
| Shader / post | Three.js TSL node materiallar va post-processing |
| 3D kontent | Blender 4.x **headless** (`blender -b -P script.py`), Python `bpy` skriptlari |
| Yorug'lik | Cycles bake → lightmap (UV2), HDR (EXR) → KTX2/HDR siqilgan |
| Teksturalar | CC0 PBR kutubxonalar: Poly Haven, ambientCG. Litsenziyasi CC0 bo'lmagan tekstura taqiqlangan |
| Asset optimallashtirish | `@gltf-transform/cli` (meshopt, KTX2/UASTC, dedup, prune), `toktx` (KTX-Software) |
| UI | Preact + Preact Signals |
| Backend | Node.js 20+ + Fastify |
| Buyurtma | Telegram Bot API |
| Deploy | Docker Compose: Nginx + Node API, HTTPS (Let's Encrypt) |
| Test | Vitest, Playwright |

Three.js versiyasini aniq pin qil (^ yo'q). TSL, WebGPURenderer va post-processing API'si versiyalar orasida o'zgaradi: kod yozishdan oldin `node_modules/three` ichidagi manba va `examples/`ni o'qi, xotiradan taxmin qilma.

HTTPS majburiy (WebGPU, pointer lock, giroskop). Lokal telefon sinovi: `vite --host` + `@vitejs/plugin-basic-ssl`.

## 5. Papka tuzilmasi

```
havas-3d/
├── CLAUDE.md
├── content/                       # Blender pipeline (manba, git'da)
│   ├── blender/
│   │   ├── build_store.py         # do'kon geometriyasini noldan quradi
│   │   ├── materials.py           # PBR materiallarni yuklaydi va biriktiradi
│   │   ├── lighting.py            # lampalar, sovutgich chiroqlari, kunduz yorug'ligi
│   │   ├── bake_lightmaps.py      # UV2 unwrap + Cycles bake
│   │   └── export_gltf.py
│   ├── textures/                  # CC0 manba teksturalar (+ LICENSES.md)
│   └── layout/store_layout.json   # zal o'lchamlari, qatorlar, bo'limlar
├── apps/
│   ├── web/
│   │   ├── public/
│   │   │   ├── brand/             # havas-logo.svg (foydalanuvchi qo'yadi)
│   │   │   ├── assets/            # optimallashtirilgan .glb, .ktx2, lightmaps
│   │   │   ├── products/          # mahsulot old yuz fotolari (foydalanuvchi qo'yadi)
│   │   │   └── data/              # catalog, planogram, recipes, promos (.json)
│   │   └── src/
│   │       ├── config/brand.ts
│   │       ├── engine/            # renderer, quality tiers, post, loop
│   │       ├── world/             # store.glb yuklash, lightmap ulash, reflections
│   │       ├── products/          # qadoq arxetiplari, yorliq atlas, instancing
│   │       ├── player/            # boshqaruv, kolliziya, kamera
│   │       ├── nav/               # A* yo'l topish, yo'l chizig'i, mini-xarita
│   │       ├── ui/
│   │       ├── i18n/
│   │       └── api/
│   └── api/src/                   # server.ts, order.ts, catalog.ts
├── qa/
│   ├── reference/                 # Korzinka skrinshotlari (foydalanuvchi qo'yadi)
│   ├── shots/                     # avtomatik Havas skrinshotlari
│   └── cameras.json               # 5 ta solishtirish burchagi
├── deploy/                        # nginx.conf, docker-compose.yml
└── .env.example                   # TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
```

## 6. Brend

Barcha ranglar faqat `apps/web/src/config/brand.ts`dan. Ranglar va logo hali berilmagan: TAXMIN QILMA, internetdan olma. `TODO` qoldirib, neytral kulrang ishlat va foydalanuvchidan so'ra.

## 7. Do'kon: Blender pipeline

- `store_layout.json` zal o'lchami, kirish, qatorlar, bo'limlar, sovutgichlar va kassalarni tavsiflaydi. Real Havas filiali o'lchovlari kelganda faqat shu fayl o'zgaradi.
- Taxminiy boshlang'ich reja: 32 × 22 m zal, shift 4 m, 7 qator javon, devor bo'ylab ochiq va eshikli sovutgichlar, meva-sabzavot oroli, non bo'limi, 4 kassa, kirish tamburi.
- Bo'limlar: Meva-sabzavot, Non, Sut mahsulotlari, Go'sht va kolbasa, Bakaleya (guruch, yog', un, makaron), Ichimliklar, Shirinliklar, Choy-qahva, Maishiy kimyo.
- `build_store.py` hammasini skript bilan quradi (qo'lda modellashtirish yo'q), har obyektga real o'lcham va bevel beradi (o'tkir 90° qirra realizmni buzadi).
- `bake_lightmaps.py`: statik geometriya uchun UV2 (Smart UV / lightmap pack, margin bilan), Cycles bake (denoise yoqilgan), lightmap atlas(lar) EXR. Lightmap'da qora dog', chok yoki "leak" bo'lsa — margin/resolution oshirib qayta bake.
- Mahsulotlar lightmap'ga kirmaydi (ular dinamik); javon ichidagi yorug'lik bake'da bor, mahsulotlar uchun esa javon hajmlari bo'yicha **light probe**lar (irradiance) bake qilinadi yoki eksport qilinadi.
- Eksport: `store.glb` (geometriya + PBR) + lightmap'lar → gltf-transform bilan meshopt + KTX2.
- Blender o'rnatilmagan bo'lsa: foydalanuvchidan o'rnatishni so'ra (yo'lini `BLENDER_BIN` env orqali), o'zing yuklab o'rnatma.

## 8. Mahsulotlar

- `catalog.json`da ~150 ta mahsulot:
  ```json
  { "id": "milk-32-1l", "name": { "uz": "Sut 3,2% 1 l", "ru": "Молоко 3,2% 1 л" },
    "category": "dairy", "price": 14990, "unit": "dona",
    "pack": "brick", "size": [0.07, 0.19, 0.07], "material": "carton",
    "photo": "/products/milk-32-1l.jpg",
    "label": { "bg": "#f4f4f2", "fg": "#1a4fa0", "title": "SUT", "sub": "3,2%" },
    "demo": true }
  ```
- `"demo": true` — narx shartli; UI'da kichik "Demo narxlar" belgisi doim ko'rinsin.
- **Eng realistik yo'l — real foto.** `photo` bo'lsa, mahsulotning old yuz fotosi perspektiva bo'yicha to'g'rilanib (crop + resize) tekstura atlasiga tushadi. `scripts/prepare_photos.ts` (sharp) bu ishni qiladi. Fotolarni foydalanuvchi Havas do'konidan oladi.
- Foto yo'q bo'lsa: yorliq protsedural chiziladi, lekin "multik" emas: real tipografiya (kamida 2 shrift, OFL litsenziyali), mayda matn (tarkib, og'irlik, shtrix-kod), yengil gradient va qog'oz/plastik teksturasi. Real ishlab chiqaruvchi brendi va logosi ishlatilmaydi.
- Qadoq arxetiplari (kamida 18): brick, bottle_pet, bottle_glass, can, jar, box, bag_flour, bag_rice, pillow_chips, tub, egg_tray, loaf, round_bread (non), fruit, bunch, sachet, detergent, oil_bottle. Har biri bevelli, real o'lchamda, to'g'ri materialli.
- Har arxetip uchun bitta `InstancedMesh` (yoki `BatchedMesh`), yorliq atlasdagi UV offset instanced attribute orqali.
- Meva-sabzavotlar: bir nechta mesh varianti + rang/o'lcham tasodifiyligi, qutilarda uyum shaklida.
- `planogram.json`: `{ "productId", "shelf": "A3", "level": 2, "slot": 5, "facings": 4, "depth": 3 }`. Javonlar faqat shu fayldan to'ldiriladi.

## 9. Runtime grafika (engine/)

- Lightmap `MeshStandardMaterial.lightMap` (UV2/uv1 kanali, Three.js versiyasiga qarab tekshir) orqali ulanadi; `lightMapIntensity` kalibrlanadi.
- Environment: do'kon ichidan Blender'da render qilingan HDR cubemap (equirect) → PMREM. Generik HDRI emas, aynan shu do'kon.
- Post (TSL): TAA yoki SMAA, GTAO (high), SSR yoki planar reflection pol uchun (medium/high), yengil bloom, AgX, vignette.

### Sifat darajalari (avtomatik, ilk 2 soniyada fps o'lchab)

| Daraja | Pixel ratio | Pol aks-sadosi | Post | Mahsulot zichligi |
| --- | --- | --- | --- | --- |
| low | 1.0 | env map | FXAA | 70% |
| medium | min(dpr, 1.5) | SSR yoki planar (past rez.) | SMAA + bloom | 100% |
| high | min(dpr, 2) | SSR yoki planar | TAA + GTAO + bloom | 100% |

Low darajada ham lightmap, PBR va AgX saqlanadi: bu "multik"ka tushib qolmaslikning kafolati. Qisqartiriladigan narsalar faqat post-effektlar va zichlik.

## 10. O'yinchi va boshqaruv

- **Telefon:** chap pastda virtual joystick, qolgan ekranni sudrab qarash, mahsulotga tegish = kartochka. Giroskop sozlamalarda ixtiyoriy.
- **Kompyuter:** WASD/strelkalar, Shift, sichqoncha (pointer lock), E/klik olish, F qidiruv, M xarita, B savat, Esc.
- Kolliziya: `store_layout.json`dan 2D grid (0.25 m katak). Fizika kutubxonasi yo'q.
- Mahsulot tanlash: raycast ≤ 2.5 m; olinganda mahsulot qo'lga yaqinlashib aylanadi (inspect), real materiali yaqindan ko'rinadi.

## 11. Navigatsiya

Grid ustida A*, polda animatsiyali yo'l chizig'i, 2D mini-xarita (o'yinchi, yo'nalish, bo'limlar, belgilangan mahsulotlar), bo'limga tegish = tez ko'chish (fade).

## 12. Retseptlar va aksiyalar

- `recipes.json`: Osh, Sho'rva, Nonushta, Choy dasturxoni (kamida). Tanlanganda mahsulotlar javonda yumshoq kontur bilan yorishadi, mini-xaritada belgilanadi, "Hammasini savatga", porsiya +/−.
- `promos.json`: aksiya mahsulotlari, eski/yangi narx, muddat. Javonda accent rangli narx yorlig'i, kirishda 3D banner.

## 13. Buyurtma oqimi

`POST /api/order` → `{ items: [{productId, qty}], customer: {name, phone, address}, lang }` → `{ orderId: "HV-000123" }`.

- Narx va jami summani faqat server `catalog.json`dan hisoblaydi.
- Validatsiya: telefon `+998` formatida, qty 1–50, items 1–100, matn uzunligi cheklangan. Rate limit: IP bo'yicha minutiga 5.
- Telegram guruhga: buyurtma raqami, mijoz, mahsulotlar, jami, vaqt (Asia/Tashkent), "DEMO BUYURTMA" belgisi.
- Token va chat ID faqat `.env`da; kodga, logga, git'ga yozilmaydi.
- Telegram javob bermasa: tushunarli xato + "Qayta urinish", buyurtma serverda JSON lines faylga zaxira yoziladi.

## 14. Til

O'zbek (lotin) asosiy, rus ikkinchi; barcha matnlar `i18n/`dan. Narx: `14 990 so'm`.

## 15. Unumdorlik chegaralari

| Ko'rsatkich | Chegara |
| --- | --- |
| Birinchi JS (gzip) | ≤ 600 KB |
| Kirish ekrani | ≤ 1.5 s (4G) |
| Do'konga kirish mumkin | ≤ 6 s (4G); qolgan assetlar orqada yuklanadi |
| Jami assetlar (low) | ≤ 40 MB; (high) ≤ 80 MB |
| Draw calls | ≤ 200 |
| Uchburchaklar | ≤ 600k |
| FPS | o'rta Android ≥ 30 (low/medium), kompyuter ≥ 60 (high) |

Yuklash: avval past rezolyutsiyali lightmap va teksturalar, keyin o'yinchi turgan bo'lim atrofidagi yuqori sifatlilari (progressive). `?debug=1` — fps, draw calls, triangles, backend (WebGPU/WebGL2), sifat darajasi.

## 16. Buyruqlar

```bash
npm install
npm run content       # Blender pipeline: build → materials → lighting → bake → export → optimize
npm run dev           # web + api, https, --host
npm run shots         # qa/shots + qa/compare.html
npm run build
npm run test
npm run e2e
docker compose -f deploy/docker-compose.yml up -d --build
```

## 17. Ish qoidalari

- Har bosqich boshida qisqa reja, oxirida "Tekshiruv" natijasi va keyingi qadamni foydalanuvchiga yoz.
- Bitta commit = bitta mantiqiy o'zgarish.
- Har vizual o'zgarishdan keyin `npm run shots` va skrinshotlarni o'zing ko'zdan kechir.
- Yangi og'ir kutubxona qo'shishdan oldin foydalanuvchidan so'ra.
- Biznes qarorlari (narx, brend, matn) — `TODO(havas):` bilan belgila va ro'yxat qilib ber.
- Sir ma'lumot faylga yozilmaydi. Teksturalarning litsenziyasi `content/textures/LICENSES.md`da.

## 18. Foydalanuvchidan kerak bo'ladiganlar

- [ ] Havas brend ranglari (hex) va logo SVG
- [ ] `qa/reference/` uchun Korzinka 3D skrinshotlari (5 burchak)
- [ ] Mahsulot old yuz fotolari (bo'lsa)
- [ ] Telegram bot tokeni va guruh ID
- [ ] Server (VPS) va domen
- [ ] Blender 4.x o'rnatilgan va `BLENDER_BIN` yo'li

## 19. Bosqichlarning umumiy tartibi

Skelet → Blender do'kon → bake → runtime realizm → mahsulotlar → vizual darvoza → boshqaruv va UI → retsept/aksiya → buyurtma → telefon optimallashtirish → deploy → yakuniy darvoza.

## 20. Bosqichma-bosqich topshiriqlar

### 1-bosqich. Loyiha skeleti
1. Monorepo (`apps/web`, `apps/api`, `content`, `qa`, `deploy`), npm workspaces, TypeScript strict, ESLint, Prettier.
2. Vite + `three/webgpu` bilan bo'sh sahna, debug panel (`?debug=1`), backend nomini ko'rsatish.
3. HTTPS dev server, `--host`.
**Tekshiruv:** telefonda HTTPS orqali ochiladi; debug panelda Chrome'da `WebGPU`, WebGPU o'chirilgan brauzerda `WebGL2` ko'rinadi.

### 2-bosqich. Blender pipeline: geometriya va materiallar
1. `store_layout.json` (7-bo'limdagi boshlang'ich reja).
2. `build_store.py`: zal, pol, devorlar, shift paneli va lampalari, javonlar, sovutgichlar, meva oroli, kassalar, kirish, plintuslar, detallar (2-bo'lim, 9-qoida).
3. `materials.py`: CC0 PBR teksturalar (pol plitkasi, bo'yalgan devor, akustik shift, bo'yalgan metall, xrom, oyna, plastik), litsenziyalar `LICENSES.md`ga.
**Tekshiruv:** Blender'da Cycles bilan 5 ta `qa/cameras.json` burchagidan test render; renderlar fotoga o'xshaydi, tekis rangli sirt yo'q.

### 3-bosqich. Yorug'lik va bake
1. `lighting.py`: LED lampalar (5000–6500K), sovutgich ichki yorug'ligi, kirishdan kunduz yorug'ligi.
2. `bake_lightmaps.py`: UV2, Cycles bake + denoise, EXR atlaslar; mahsulot hajmlari uchun irradiance probe'lar; do'kon ichidan HDR cubemap.
3. `export_gltf.py` + gltf-transform optimallashtirish.
**Tekshiruv:** lightmap'da chok, qora dog' va yorug'lik oqishi yo'q; `store.glb` + lightmap'lar 15-bo'limdagi hajm chegarasida.

### 4-bosqich. Runtime realizm
1. `store.glb` yuklash, lightmap ulash, intensivlikni Blender renderiga moslab kalibrlash.
2. Do'kon cubemap'i → PMREM environment.
3. Post-processing: AgX, anti-aliasing, GTAO, pol aks-sadosi, yengil bloom, vignette.
4. Sifat darajalari va avtomatik tanlash.
**Tekshiruv:** brauzerdagi sahna Blender test renderiga vizual yaqin (5 burchak yonma-yon); low darajada ham "multik" ko'rinmaydi.

### 5-bosqich. Mahsulotlar
1. 18 ta qadoq arxetipi (real o'lcham, bevel, material).
2. Yorliq atlas generatori (foto bo'lsa foto, bo'lmasa realistik protsedural yorliq).
3. `catalog.json` (~150), `planogram.json`; instancing; tasodifiy siljish/burilish/bo'shliqlar (2-bo'lim, 8-qoida).
4. Meva-sabzavot uyumlari; probe'lar orqali mahsulot yoritilishi.
**Tekshiruv:** javon 1 m masofadan qaralganda mahsulotlar o'yinchoq emas, real qadoq kabi; draw calls va triangles chegarada.

### 6-bosqich. Vizual darvoza (Korzinka bilan solishtirish)
1. `npm run shots` → `qa/compare.html`.
2. Har burchak uchun yozma baho: yorug'lik, materiallar, detal, realizm, Korzinkadan qaysi jihatda yaxshi/yomon.
3. Past baholangan jihatlarni tuzatish va qayta suratga olish.
4. Foydalanuvchiga `compare.html`ni ko'rsatib, tasdiq so'rash.
**Tekshiruv:** foydalanuvchi "Havas yaxshiroq" deb tasdiqladi. Tasdiqsiz keyingi bosqichga o'tilmaydi.

### 7-bosqich. Boshqaruv, kolliziya, navigatsiya
1. Joystick + sudrab qarash (telefon), WASD + pointer lock (kompyuter), silliq harakat.
2. Grid kolliziya, A*, yo'l chizig'i, mini-xarita, bo'limga tez ko'chish.
3. Mahsulotni olish va yaqindan ko'rish (inspect).
**Tekshiruv:** Playwright mobil emulyatsiyada kirishdan kassagacha devor va javonlardan o'tmasdan yuriladi.

### 8-bosqich. UI, retsept, aksiya
1. Kirish ekrani (Havas logosi, til tanlash), mahsulot kartochkasi, savat, qidiruv (uz/ru, imlo xatolariga chidamli), "Demo narxlar" belgisi.
2. Retseptlar va aksiyalar (12-bo'lim).
**Tekshiruv:** "Osh" retseptidagi barcha mahsulotlar topilib savatga bir tegishda tushadi; aksiya yorliqlari javonda ko'rinadi.

### 9-bosqich. Buyurtma
1. Fastify API, validatsiya, rate limit, server tomonda narx hisobi.
2. Telegram yuborish, zaxira fayl, xato holatlari.
3. Klient: buyurtma formasi va tasdiq ekrani (buyurtma raqami).
**Tekshiruv:** test buyurtma Telegram guruhga 3 soniya ichida tushadi; noto'g'ri telefon raqami rad etiladi; klientda narx o'zgartirilsa ham server to'g'ri summani hisoblaydi.

### 10-bosqich. Telefon optimallashtirish
1. Progressive yuklash, tekstura rezolyutsiyasi bosqichlari, keraksiz draw call'larni birlashtirish.
2. 3 xil haqiqiy telefonda (arzon Android, o'rta Android, iPhone) fps va yuklanish vaqtini o'lchash; natijalarni `qa/perf.md`ga yozish.
**Tekshiruv:** 15-bo'limdagi barcha chegaralar bajarilgan; low darajada ham 2-bo'lim qoidalari saqlangan.

### 11-bosqich. Deploy
1. Docker Compose (Nginx statik + gzip/brotli + uzoq kesh sarlavhalari, Node API), HTTPS.
2. `.env` serverda, git'da emas.
**Tekshiruv:** domen orqali telefonda ochiladi, buyurtma ishlaydi, Lighthouse'da xavfsizlik ogohlantirishi yo'q.

### 12-bosqich. Yakuniy darvoza (rahbariyat ssenariysi)
Quyidagi ssenariy kompyuterda va telefonda uzilishsiz o'tadi:
1. Havola → Havas kirish ekrani → do'konga kirish.
2. Kirishdagi aksiya banneri, aksiyadagi mahsulot javonda.
3. "Retseptlar → Osh" → mahsulotlar yorishadi → "Hammasini savatga".
4. Qidiruv "sut" → yo'l chizig'i → mahsulotni olib yaqindan ko'rish.
5. Savat → ism, telefon, manzil → buyurtma → Telegram guruhda xabar.
6. Yangi `npm run shots` va foydalanuvchining yakuniy vizual tasdig'i.
