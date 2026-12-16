# Telefonda unumdorlik sinovi (CLAUDE.md 20-bo'lim, 10-bosqich)

Maqsad: 3 xil haqiqiy telefonda (arzon Android, o'rta Android, iPhone) fps va yuklanish vaqtini o'lchash.
Chegaralar (15-bo'lim): o'rta Android >= 30 fps (low/medium), do'konga kirish <= 6 s (4G), jami assetlar (low) <= 40 MB.

## Natijalar jadvali

| Qurilma | Brauzer | Backend | Daraja (tier) | FPS (qatorlar orasida) | Tayyor bo'lish (s) | Izoh |
| --- | --- | --- | --- | --- | --- | --- |
| Kompyuter (Playwright, **emulyatsiya**: headless Chrome, dasturiy GPU) | Chrome 160 headless | WebGPU | medium (auto 14/72 fps) | 17 | 8.7 | **Emulyatsiya, haqiqiy telefon emas.** Dasturiy renderlash, `?debug=1`, 6 s kirishdan keyin, localhost. Draw calls 124, uchburchaklar 557 559 |
| Kompyuter (Playwright, **emulyatsiya**: `?forceWebGL=1`) | Chrome 160 headless | WebGL2 | low (auto 1/1 fps) | 14 | 51.1 | **Emulyatsiya.** Dasturiy WebGL2, shuning uchun sekin. Draw calls 103, uchburchaklar 557 538 |
| Arzon Android: _model_ | | | | | | |
| O'rta Android: _model_ | | | | | | |
| iPhone: _model_ | | | | | | |

"Tayyor bo'lish" = havola ochilgandan `html[data-store-ready]` o'rnatilguncha (kirish ekranidagi yuklash chizig'i 100% bo'lguncha).

## Telefonda qanday sinash kerak

1. Kompyuterda loyiha papkasida ishga tushiring: `npm run dev`. U veb (5173) va API (3000) ni ishga tushiradi.
2. Kompyuter va telefon **bir xil Wi-Fi** tarmog'ida bo'lsin.
3. Kompyuterning lokal IP manzilini toping: Windows'da `ipconfig` (IPv4 Address, masalan `192.168.1.25`).
4. Windows xavfsizlik devori so'rasa, Node.js uchun xususiy tarmoqda ruxsat bering (5173-port).
5. Telefon brauzerida oching: `https://<KOMPYUTER-IP>:5173/?debug=1` (masalan `https://192.168.1.25:5173/?debug=1`).
6. Brauzer "ulanish xavfsiz emas" desa: self-signed sertifikat. Chrome'da "Qo'shimcha" -> "Davom etish"; Safari'da "Batafsil" -> "Veb-saytga o'tish". Bu faqat lokal sinov uchun.
7. Yuklanish vaqtini o'lchang: havola ochilgan paytdan kirish tugmasi paydo bo'lguncha sekundomer bilan (yoki 4G'da sinash uchun Wi-Fi'ni o'chirib, mobil internetdagi domen orqali).
8. "Do'konga kirish"ni bosing. Chap yuqoridagi debug panelda o'qing: `FPS`, `Backend` (WebGPU yoki WebGL2), `Sifat` (low / medium / high; avtomatik tanlanadi), `Draw calls`, `Uchburchaklar`.
9. Qator oralab 30 soniya yuring (joystick bilan) va FPS qiymatini yozing: eng kichik va odatiy qiymat. Pastroq daraja tanlansa ham, jadvalga o'sha darajani yozing.
10. Natijalarni yuqoridagi jadvalga kiriting: qurilma modeli, brauzer va versiya, backend, daraja, fps, tayyor bo'lish vaqti. Izohga: qotishlar, qora dog'lar, qizib ketish, xotira xatolari.
11. Har qurilmada kamida 2 marta takrorlang (birinchi yuklash va keshdan keyingi).

Eslatma: iPhone'da WebGPU versiyaga bog'liq; `Backend: WebGL2` chiqsa bu normal (avtomatik zaxira).
