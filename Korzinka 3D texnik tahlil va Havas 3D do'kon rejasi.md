# Korzinka 3D texnik tahlil va Havas 3D do'kon rejasi

Dec 13, 2026 · @Coder

## Asosiy xulosa

Korzinka 3D Korzinkaning rasmiy loyihasi emas va oldingi research taxmin qilgan Three.js / PlayCanvas / Gaussian Splatting ham ishlatilmagan. Bu Ansor AI jamoasining o'zi noldan yozgan WebGPU engine'i, butun do'kon bitta 5,6 MB HTML faylda.

- **\[Certain\] Norasmiy demo.** Saytning sozlamalar oynasida "Korzinka do'konining norasmiy 3D nusxasi. Mahsulot va narxlar namoyish uchun" deb yozilgan. Mualliflar: Ansor AI (Abduhamid Mannonov, Abdulhay Abduhakimov, Raximjon Komiljonov).
- **\[Certain\] Backend yo'q.** Sahifa bitta so'rov bilan yuklanadi, keyin bironta API chaqiruvi yo'q. Savat brauzerning localStorage'ida saqlanadi, to'lov ham demo.
- **\[Certain\] Mahsulotlar skanerlanmagan.** \~150 ta mahsulot kod ichiga yozilgan, qadoqlari \~45 ta parametrik shakldan (karobka, paket, butilka, banka) yasalib, yorliqlari kod bilan chiziladi.
- **\[Likely\] Faqat WebGPU.** WebGL zaxira varianti topilmadi. iOS 26 dan eski iPhone'lar va ko'p arzon Android'larda ishlamasligi mumkin.

Havas uchun ma'nosi: grafikada Korzinka demosiga yetish qiyin emas, uni yengish esa **real katalog, real narx, real buyurtma va zaif telefonlarda ishlash** orqali bo'ladi. Demoda bularning hech biri yo'q. Gaussian Splatting'ni asosiy texnologiya qilib olmaslikni tavsiya qilaman: splat ichidagi mahsulotni qo'lga olib, savatga solib bo'lmaydi.

NeoVision bilan chegara aniq: bu loyiha xaridorlar uchun ochiq ilova, alohida repo, alohida deploy, kamera yoki xodim ma'lumotiga hech qanday ulanishsiz.

## Korzinka 3D: texnik dalillar

Quyidagilar 13-dekabr kuni saytni Chrome'da ochib, DevTools/JS orqali sahifa kodi, HTTP sarlavhalar va yuklangan resurslarni tekshirib topildi. Kod javascript-obfuscator bilan shifrlangan, shuning uchun ba'zi xulosalar kalit so'zlarga asoslangan va "Likely" deb belgilangan.

| Parametr | Topilma | Ishonch |
| --- | --- | --- |
| Hosting | Hostinger statik hosting (server: hcdn), HTTP/3, brotli siqish | Certain |
| Fayl tuzilmasi | Bitta index.html: 5,6 MB (tarmoqda 3,3 MB), ichida bitta inline `<script type="module">` | Certain |
| Qo'shimcha so'rovlar | 0 ta: JS, 3D model, shrift, rasm hammasi HTML ichida base64 | Certain |
| Backend / API | Yo'q. Savat localStorage `korzinka3d` kalitida | Certain |
| Dasturlash tili | JavaScript (ES module), obfuscator bilan shifrlangan. Manba TypeScript bo'lishi mumkin | JS: Certain, TS: Guessing |
| UI freymvork | React/Vue/Next yo'q. O'zining kichik `$('div', {...})` DOM yordamchisi | Certain |
| Grafik API | WebGPU: GPUDevice, device.lost, GPUOutOfMemoryError, WGSL shaderlar (@vertex, @fragment), compute pipeline | Certain |
| WebGL zaxira | Kodda topilmadi | Likely yo'q |
| 3D engine | O'zi yozgan. Matematik klasslar Three.js uslubida (isPerspectiveCamera, projectionMatrixInverse) | Likely |
| Shader tizimi | WGSL modullar, defines va bindinglarni yig'uvchi o'z kompozitori | Certain |
| Grafik effektlar | AgX tonemapping, TAA, bloom, soyalar, LOD, instancing, frustum culling | Likely |
| 3D modellar | Bitta 574 KB GLB, 3ds Max Biped skeleti ("Bip01"), ya'ni odam/qo'l modeli | Certain |
| Teksturalar | Web Worker ichida OffscreenCanvas bilan protsedural chiziladi | Certain |
| Mahsulotlar | \~150 SKU kodda; \~45 qadoq arxetipi; narx so'mda, o'lcham metrda | Certain |
| Tillar | O'zbek, rus, ingliz | Certain |
| Shriftlar | Rubik, Oswald, Playfair Display, Lobster, Caveat (SIL OFL) | Certain |
| Oxirgi yangilanish | 11-dekabr 2026 | Certain |
| Tezlik | Mening sinovimda (Windows, Chrome 159): 75 fps, 164 MB JS xotira | Certain, faqat shu qurilma uchun |

Mahsulot qanday ta'riflanganiga misol (kod ichidan, soddalashtirilgan): `kategoriya, id, nomi [uz, ru, en], narx 44990, qadoq 'hinged', o'lcham [0.2, 0.085, 0.13], yorliq chizish funksiyasi`. Ya'ni har bir mahsulot rasm emas, kichik retsept: shakl + o'lcham + yorliqni chizadigan kod.

## Korzinka 3D funksiyalari, kuchli va zaif tomonlari

Korzinka 3D o'yin uslubidagi first-person do'kon: kuchi grafika va interaktivlikda, zaifligi biznesga ulanmaganida.

**Funksiyalar \[Certain\]:** WASD bilan yurish, Shift tezroq, sichqoncha bilan qarash (pointer lock); E yoki chap tugma bilan olish, R qaytarish; T aravacha olish; tarozi va kassa; savat (B); mahsulot qidirish (F); mini-xarita (M) va mahsulotgacha yo'l ko'rsatish; tovush, do'kon musiqasi, sezgirlik, kamera tebranishi, sifat (past/o'rta/yuqori) sozlamalari; 3 til; Yangi yil bezaklari; telefon giroskopi (DeviceOrientation) qo'llab-quvvatlanadi \[Likely\].

| Kuchli tomoni | Zaif tomoni |
| --- | --- |
| Bitta so'rovda yuklanadi, CDN keshlashi oson | Narx va assortiment kodda: o'zgartirish uchun butun saytni qayta build qilish kerak |
| Yorug'lik va materiallar sifatli (AgX, TAA) | Real qadoqlar emas, umumiy shakllar; brendni tanib bo'lmaydi |
| Tarozi, aravacha, kassa kabi o'yin mexanikasi qiziqarli | Haqiqiy buyurtma, to'lov, yetkazib berish yo'q |
| Qidiruv + yo'l ko'rsatish foydali | Faqat WebGPU: eski telefonlar ochmaydi \[Likely\] |
| 3 til, sozlamalar to'liq | Boshqaruv klaviaturaga qaratilgan; telefonda qulayligi sinalmagan |
| Kichik jamoa tez yaratgan | Obfuscatsiya va bitta fayl: kontent menejer o'zi yangilay olmaydi |

Mening telefonda sinovim yo'q: mobil tezlik va touch boshqaruvi ochiq savol bo'lib qoladi.

## Rivojlangan davlatlardagi analoglar

Xorijda omon qolgan loyihalarning umumiy jihati bitta: 3D do'kon real buyurtmaga olib borgan. Faqat "wow" effekt uchun qurilgan metaverse do'konlar asosan yopildi.

| Loyiha | Davlat, yil | G'oya | Natija va saboq |
| --- | --- | --- | --- |
| [Tesco Homeplus Subway Virtual Store](https://chainstoreage.com/store-spaces/tesco-scores-big-virtual-grocery-stores-subway-stations-south-korea) | Janubiy Koreya, 2011 | Metro devorlarida javon rasmlari, har mahsulotda QR kod, skanerlab onlayn savatga solish | 10 000+ yangi mijoz, onlayn savdo 130% o'sgani xabar qilingan. Saboq: virtual do'kon buyurtmaga eng qisqa yo'l bo'lishi kerak |
| [Walmart Land va Universe of Play](https://www.modernretail.co/technology/major-retail-players-are-walking-back-their-metaverse-strategies/) | AQSh, 2022 (Roblox) | O'yin olamida brend maydoni, virtual buyumlar | Universe of Play taxminan 6 oyda yopilgan. Saboq: o'yin platformasidagi marketing savdoga aylanmadi |
| [Walmart Realm](https://sloanreview.mit.edu/article/immersive-commerce-early-lessons-from-walmart) | AQSh, 2024 (Emperia) | 3 ta tematik virtual vitrina, \~100 mahsulot, real xarid | Walmart buyurtmasidagi YouGov hisobotiga ko'ra, hali Walmart'dan xarid qilmaganlar tashrifdan keyin 2,85 barobar ko'proq xarid qilishga moyil bo'lgan. Saboq: do'konni aynan nusxalash shart emas |
| [Carrefour, The Sandbox](https://esmmagazine.com/technology/walmart-joins-the-metaverse-with-launch-on-roblox-208430) | Fransiya, 2022 | Metaverseda virtual yer, ishga yollash tadbiri | Savdo emas, HR/marketing |
| [Benefit "Benemart" (Obsess)](https://www.retaildive.com/news/benefits-cosmetics-virtual-holiday-store/732112) | AQSh/Yevropa, 2024 | Supermarket uslubidagi 3D brend do'koni | Obsess Shopify ilovasi oyiga $3 000 turadi. Konversiya o'sishi haqidagi raqamlar vendorning o'z da'vosi |
| [WUR virtual supermarket](https://www.wur.nl/en/research/products-services/virtual-reality-supermarket) | Niderlandiya | Real javonlarning 360° suratlaridan VR supermarket | Xaridor xulq-atvorini o'rganish uchun tadqiqot vositasi |
| [Shopiverse](https://kelaenderkoe.pages.dev/Using-https-devpost.com/software/shopiverse) | 2026, hackathon | Gaussian Splatting bilan skanerlangan do'kon + 3D analitika | Fotorealistik, lekin prototip darajasida |

**Takrorlanadigan g'oyalar:** QR/katalogdan to'g'ridan-to'g'ri savatga; tematik mavsumiy zonalar; mahsulotgacha yo'l ko'rsatish; 3D ichida promo va chegirma bannerlari; tez qayta ishlatiladigan 3D mahsulot kontenti.

Saboqlar xulosasi: \[Likely\] Havas uchun qiymat 3D'ning o'zida emas, "telefondan do'konni ko'rib, tanish javondan mahsulotni olib, buyurtma berish" oqimida. Bu oqimni oddiy 2D ilova tezroq bajarsa, 3D faqat marketing vositasi bo'lib qoladi.

## 3D texnologiyalar solishtirmasi

Havas uchun eng mos variant: **Three.js (WebGPURenderer, WebGL2 avtomatik zaxirasi bilan) + Blender'da bake qilingan do'kon + glTF mahsulotlar**. Korzinka kabi o'z engine'ingizni yozish 2-3 oylik qo'shimcha ish va zaxira grafikani ham o'zingiz yozishingizga to'g'ri keladi.

| Texnologiya | Bundle / yuklash | Telefon | Mahsulot bilan interaktivlik | Havas uchun |
| --- | --- | --- | --- | --- |
| Three.js (+ React Three Fiber) | Kichik, modulli | WebGPU + WebGL2 zaxira \[Likely\] | To'liq | **Tanlov.** Eng katta ekotizim, mutaxassis topish oson |
| Babylon.js | O'rtacha | WebGPU + WebGL2 | To'liq, tayyor inspector va fizika | Kuchli muqobil, ayniqsa splat kerak bo'lsa |
| PlayCanvas | Kichik runtime, onlayn editor | Yaxshi | To'liq | Yaxshi, lekin editor SaaS'ga bog'lanib qolasiz |
| O'z WebGPU engine'ingiz (Korzinka yo'li) | Eng kichik | Faqat WebGPU, zaxira o'zingiz yozasiz | To'liq | Tavsiya qilmayman: vaqt mahsulotga emas, engine'ga ketadi |
| Unity WebGL | 20-50 MB+ \[Likely\] | Zaif telefonlarda og'ir | To'liq | Yo'q: yuklash uzoq, SEO va UI noqulay |
| Unreal Pixel Streaming | Kichik, lekin video oqim | Internetga bog'liq | To'liq | Yo'q: har foydalanuvchiga server GPU kerak, qimmat |
| Gaussian Splatting (Spark, SuperSplat) | 20-200 MB sahna \[Guessing\] | O'rtacha | Mahsulotni olib bo'lmaydi | Faqat kirish/fon zonasi yoki marketing videosi uchun |
| 360° panorama (Marzipano, krpano) | Kichik | A'lo | Faqat nuqtalar orqali | Tez MVP, lekin Korzinkadan past ko'rinadi |
| Matterport | Obuna | Yaxshi | Cheklangan | Yo'q: o'z mahsulotingiz bo'lmaydi |

WebGPU 2025-yil oxiridan Chrome, Edge, Firefox va Safari'da rasman qo'llab-quvvatlanadi; Safari'da bu iOS 26 dan boshlanadi ([web.dev](https://web.dev/blog/webgpu-supported-major-browsers)). Shuning uchun O'zbekistondagi eski iPhone va arzon Android'lar uchun WebGL2 zaxira majburiy \[Likely\].

## Havas uchun stack va arxitektura

Asosiy qaror: do'kon "qobig'i" statik va og'ir (bir marta yuklanib keshlanadi), mahsulot va narxlar esa yengil va dinamik (API'dan keladi). Korzinka demosi bularni bitta faylga qo'shib yuborgan, shuning uchun narxni o'zgartirish uchun qayta deploy kerak.

| Qatlam | Texnologiya | Nega |
| --- | --- | --- |
| Til | TypeScript | Katta 3D kodda xatolarni erta ushlaydi |
| Build | Vite | Tez, code-splitting, PWA plagin |
| 3D render | Three.js WebGPURenderer (WebGL2 zaxira) | Barcha telefonlarda ishlaydi |
| UI qatlami | React (yoki Preact) + Zustand | Savat, qidiruv, mahsulot kartasi 3D'dan alohida |
| Do'kon modeli | Blender: devor, pol, javon; yorug'lik Cycles'da **bake** qilinadi (lightmap) | Telefonda real vaqtli soyasiz ham Korzinka darajasidagi ko'rinish \[Likely\] |
| Asset formati | glTF/GLB + Meshopt geometriya + KTX2 teksturalar | 3-5 barobar kichik fayllar, GPU'da siqilgan holda \[Likely\] |
| Mahsulotlar | Parametrik qadoq arxetiplari (Korzinka g'oyasi) + **real old yuz fotosi** tekstura atlasida; InstancedMesh | Brendni tanib bo'ladi, minglab mahsulot bitta draw call guruhida |
| Planogramma | `planogram.json`: SKU → javon, qator, pozitsiya | Mahsulot joyini kodsiz o'zgartirish |
| Yurish | Navmesh + tap-to-walk, telefonda joystick, kompyuterda WASD | Har ikki qurilmada qulay |
| Backend | Node.js (Fastify) yoki Python FastAPI; PostgreSQL; Redis kesh | Havas katalog/ERP bilan sinxron |
| Katalog manbasi | Havas'ning mavjud ERP/1C yoki sayt API | Narx va qoldiq real vaqtda |
| Buyurtma | Havas'ning mavjud onlayn buyurtma tizimi yoki Click/Payme | Korzinka demosida yo'q asosiy ustunlik |
| CDN | Cloudflare yoki BunnyCDN | Assetlar O'zbekistonga yaqin nuqtadan |
| Xaridor analitikasi | PostHog yoki o'z event API'ngiz: ko'rilgan mahsulot, savatga qo'shish | Faqat xaridor ilovasi uchun, NeoVision'dan alohida |

**Yuklash strategiyasi:** 1) yengil kirish ekrani va past sifatli "proxy" do'kon (2-3 MB); 2) foydalanuvchi turgan zona bo'yicha bo'limlar (sut, non, ichimlik) alohida yuklanadi; 3) mahsulot teksturalari ko'rinish masofasiga qarab. Maqsad: 4G'da 5 soniyadan kam ichida yurishni boshlash \[Guessing, sinov bilan aniqlanadi\].

**NeoVision bilan munosabat:** umumiy kod yo'q, umumiy baza yo'q, umumiy domen yo'q. Kelajakda faqat do'kon geometriyasi (Blender fayli) qayta ishlatilishi mumkin; bu ham alohida qaror.

## Korzinkadan ustun bo'lish uchun funksiyalar

Korzinka darajasiga teng bo'lish uchun 5 ta funksiya kerak, uni yengish uchun yana 6 ta.

| Funksiya | Korzinka 3D | Havas maqsadi |
| --- | --- | --- |
| Erkin yurish, olish, savat | Bor | Bor (asos) |
| Qidiruv + mahsulotgacha yo'l | Bor | Bor, ovozli qidiruv bilan (uz/ru) |
| Mini-xarita | Bor | Bor, bo'limga bir tegishda "teleport" |
| 3 til | Bor | Bor |
| Sifat sozlamalari | Bor | Avtomatik: qurilma kuchiga qarab o'zi tanlaydi |
| Real narx va qoldiq | Yo'q, kodda | API'dan, "tugagan" belgisi bilan |
| Real buyurtma va yetkazish | Yo'q, demo kassa | Havas buyurtma tizimiga savatni uzatish |
| Real qadoq rasmi | Yo'q, umumiy shakllar | Old yuz fotosi bilan, brend tanilsin |
| Eski telefonlar | WebGPU talab qilinadi \[Likely\] | WebGL2 zaxira, past rejimda 2D "javon ro'yxati" |
| Aksiyalar | Statik bezak | Admin paneldan haftalik aksiya bannerlari va narx yorliqlari |
| Retsept savati | Yo'q | "Osh uchun hammasi" tugmasi: kerakli mahsulotlar javonda yorishadi va bir tegishda savatga |
| Do'konni tanlash | Bitta | Har filial uchun planogramma (bir xil qobiq, boshqa JSON) |
| Ulashish | Yo'q | Mahsulot yoki savatga havola (deep link) Telegram'da ulashish |

Eng katta ta'sir beradigan uchtasi \[Likely\]: real buyurtma, retsept savati, eski telefonlarda ishlash. Grafikani Korzinkadan ham chiroyliroq qilish ikkinchi darajali.

## Roadmap

Bitta dasturchi + yarim stavka 3D dizayner bilan bitta filialning ishlaydigan versiyasi \[Guessing\] taxminan 10-12 hafta oladi. Oldingi researchdagi "MVP 1-2 hafta" bahosiga qo'shilmayman: faqat do'kon modelini bake qilish va 150+ mahsulot fotosini tayyorlashning o'zi shuncha vaqt oladi.

1. **1-2-hafta: texnik spike.** Three.js WebGPU/WebGL2 sahna, navmesh yurish, 1 ta javon, 20 mahsulot. Sinov: 3 ta arzon Android va 1 ta eski iPhone'da fps o'lchash.
2. **2-5-hafta: do'kon modeli.** Filial o'lchovlari (lazer metr), Blender'da qobiq, lightmap bake, glTF + KTX2 eksport.
3. **3-6-hafta: mahsulot konveyeri.** Qadoq arxetiplari, fotolardan tekstura atlasi yasaydigan skript, planogram.json formati.
4. **5-8-hafta: UI va oqim.** Savat, qidiruv, yo'l ko'rsatish, mini-xarita, 3 til, retsept savati.
5. **6-9-hafta: backend.** Katalog API, Havas tizimi bilan narx/qoldiq sinxroni, aksiyalar uchun kichik admin panel.
6. **9-10-hafta: buyurtma.** Savatni Havas buyurtma tizimiga yoki Click/Payme'ga uzatish.
7. **10-12-hafta: optimallashtirish va sinov.** Zonalar bo'yicha yuklash, avtomatik sifat, 20-30 real xaridor bilan foydalanish sinovi, CDN va deploy.

Birinchi qaror nuqtasi 2-hafta oxirida: agar arzon Android'da 30 fps'dan past bo'lsa, grafik darajasi pasaytiriladi, texnologiya emas.

## Xavflar va ochiq savollar

Eng katta xavf texnik emas: Havas'da onlayn buyurtma va katalog API bo'lmasa, loyiha Korzinka demosi kabi chiroyli o'yinchoq bo'lib qoladi.

- [ ] Havas'da onlayn buyurtma tizimi yoki API bormi? Yo'q bo'lsa, birinchi bosqichda savatni Telegram bot orqali buyurtmaga aylantirish mumkinmi?
- [ ] Mahsulot fotolari va narxlar qayerdan olinadi (ERP, 1C, Excel)? Qancha tez-tez yangilanadi?
- [ ] Havas brend materiallari va filial ichida o'lchov olishga rasmiy ruxsat bormi?
- [ ] Ishlab chiqaruvchilarning qadoq rasmlaridan foydalanish huquqi: Havas yetkazib beruvchilar bilan kelishganmi?
- [ ] Maqsadli qurilmalar: Havas xaridorlarining qanchasi arzon Android'da? (Havas ilovasi analitikasidan olish mumkin)
- [ ] Jamoa: 3D modelchi kim bo'ladi? Blender bake ko'nikmasi bu loyihaning eng tor joyi.
- [ ] Korzinka 3D'ning telefondagi ishlashini o'z qurilmangizda tekshiring: men faqat kompyuterda sinadim.

**Huquqiy eslatma:** Korzinka kodi obfuscatsiya qilingan va mualliflarniki; undan kod ko'chirmang. Yuqoridagi tahlil faqat arxitektura g'oyalari uchun.

### Manbalar

- [korzinka.visage.my](https://korzinka.visage.my/): Chrome DevTools orqali 13-dekabr 2026 tekshirildi
- [WebGPU is now supported in major browsers (web.dev)](https://web.dev/blog/webgpu-supported-major-browsers)
- [Tesco Homeplus virtual stores (Chain Store Age)](https://chainstoreage.com/store-spaces/tesco-scores-big-virtual-grocery-stores-subway-stations-south-korea)
- [Immersive Commerce: Early Lessons From Walmart (MIT Sloan)](https://sloanreview.mit.edu/article/immersive-commerce-early-lessons-from-walmart)
- [Retailers walking back metaverse strategies (Modern Retail)](https://www.modernretail.co/technology/major-retail-players-are-walking-back-their-metaverse-strategies/)
- [Benefit Benemart virtual store (Retail Dive)](https://www.retaildive.com/news/benefits-cosmetics-virtual-holiday-store/732112)
- [Obsess Shopify app](https://apps.shopify.com/obsessvr-experience)
- [WUR virtual reality supermarket](https://www.wur.nl/en/research/products-services/virtual-reality-supermarket)
- [3D Gaussian Splatting guide 2026 (Utsubo)](https://www.utsubo.com/blog/gaussian-splatting-guide)
