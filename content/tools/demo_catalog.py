"""Generates the DEMO catalog (apps/web/public/data/catalog.json): ~150 generic products.

    python content/tools/demo_catalog.py

TODO(havas): demo assortment, prices and fictional brand marks. Replace with the real Havas catalog
(same shape) when it arrives; nothing in the 3D code depends on these particular items.
No real manufacturer names or logos are used: brand marks below are invented placeholders.

Row: id, name uz, name ru, category, price (so'm), unit, pack archetype, size [w, h, d] metres
(w = width facing the customer, h = height, d = depth), material, label title, label sub,
label bg, label fg, extra (label/brand/style overrides, produce shape).
"""
from __future__ import annotations

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, "apps", "web", "public", "data", "catalog.json")

# Fictional brand marks per department (invented, not real companies). TODO(havas)
BRANDS = {
    "dairy": ["Oq Tong", "Sutli Vodiy", "Yaylov"],
    "meat": ["Qassob Usta", "Dasturxon"],
    "grocery": ["Dala Ne'mati", "Oltin Boshoq", "Ziravor Uyi"],
    "drinks": ["Kumush Buloq", "Bog' Sharbati", "Salqin"],
    "sweets": ["Shirin Lahza", "Qandolat Uyi"],
    "tea-coffee": ["Choyxona", "Qahva Vaqti"],
    "household": ["Toza Uy", "Yorqin"],
    "bakery": ["Tandir"],
    "produce": [""],
}

P = []


def add(pid, uz, ru, cat, price, unit, pack, size, mat, title, sub, bg, fg, **extra):
    P.append((pid, uz, ru, cat, price, unit, pack, size, mat, title, sub, bg, fg, extra))


# --- produce (fruit/bunch: size = one piece; shape drives the 3D mesh) -------------------------------
add("veg-tomato-1kg", "Pomidor 1 kg", "Помидоры 1 кг", "produce", 18990, "kg", "fruit", [0.07, 0.06, 0.07], "organic", "POMIDOR", "1 kg", "#d8d8d2", "#4a5a3a", shape="tomato")
add("veg-potato-1kg", "Kartoshka 1 kg", "Картофель 1 кг", "produce", 6990, "kg", "fruit", [0.08, 0.055, 0.06], "organic", "KARTOSHKA", "1 kg", "#d8d8d2", "#6b5a3a", shape="potato")
add("fruit-apple-1kg", "Olma 1 kg", "Яблоки 1 кг", "produce", 16990, "kg", "fruit", [0.078, 0.07, 0.078], "organic", "OLMA", "1 kg", "#d8d8d2", "#7a4a3a", shape="apple")
add("veg-carrot-1kg", "Sabzi (sariq) 1 kg", "Морковь жёлтая 1 кг", "produce", 5990, "kg", "fruit", [0.035, 0.18, 0.035], "organic", "SABZI", "1 kg", "#d8d8d2", "#8a5a1a", shape="carrot")
add("veg-onion-1kg", "Piyoz 1 kg", "Лук репчатый 1 кг", "produce", 4990, "kg", "fruit", [0.075, 0.07, 0.075], "organic", "PIYOZ", "1 kg", "#d8d8d2", "#7a5a2a", shape="onion")
add("veg-garlic-1kg", "Sarimsoq 1 kg", "Чеснок 1 кг", "produce", 29990, "kg", "fruit", [0.05, 0.045, 0.05], "organic", "SARIMSOQ", "1 kg", "#d8d8d2", "#6a6a5a", shape="garlic")
add("veg-cucumber-1kg", "Bodring 1 kg", "Огурцы 1 кг", "produce", 14990, "kg", "fruit", [0.04, 0.16, 0.04], "organic", "BODRING", "1 kg", "#d8d8d2", "#3a5a2a", shape="cucumber")
add("veg-pepper-1kg", "Bolgar qalampiri 1 kg", "Перец болгарский 1 кг", "produce", 21990, "kg", "fruit", [0.075, 0.09, 0.075], "organic", "QALAMPIR", "1 kg", "#d8d8d2", "#8a3a2a", shape="pepper")
add("veg-cabbage-1kg", "Karam 1 kg", "Капуста 1 кг", "produce", 3990, "kg", "fruit", [0.18, 0.16, 0.18], "organic", "KARAM", "1 kg", "#d8d8d2", "#4a6a3a", shape="cabbage")
add("veg-beet-1kg", "Lavlagi 1 kg", "Свёкла 1 кг", "produce", 4990, "kg", "fruit", [0.075, 0.075, 0.075], "organic", "LAVLAGI", "1 kg", "#d8d8d2", "#6a2a3a", shape="beet")
add("veg-eggplant-1kg", "Baqlajon 1 kg", "Баклажаны 1 кг", "produce", 12990, "kg", "fruit", [0.07, 0.2, 0.07], "organic", "BAQLAJON", "1 kg", "#d8d8d2", "#3a2a4a", shape="eggplant")
add("veg-radish-1kg", "Turp 1 kg", "Редька 1 кг", "produce", 5990, "kg", "fruit", [0.07, 0.09, 0.07], "organic", "TURP", "1 kg", "#d8d8d2", "#4a5a4a", shape="radish")
add("fruit-banana-1kg", "Banan 1 kg", "Бананы 1 кг", "produce", 24990, "kg", "bunch", [0.2, 0.08, 0.14], "organic", "BANAN", "1 kg", "#d8d8d2", "#8a7a1a", shape="banana")
add("fruit-orange-1kg", "Apelsin 1 kg", "Апельсины 1 кг", "produce", 22990, "kg", "fruit", [0.08, 0.078, 0.08], "organic", "APELSIN", "1 kg", "#d8d8d2", "#9a5a1a", shape="orange")
add("fruit-lemon-1kg", "Limon 1 kg", "Лимоны 1 кг", "produce", 27990, "kg", "fruit", [0.06, 0.08, 0.06], "organic", "LIMON", "1 kg", "#d8d8d2", "#8a7a1a", shape="lemon")
add("fruit-mandarin-1kg", "Mandarin 1 kg", "Мандарины 1 кг", "produce", 25990, "kg", "fruit", [0.062, 0.05, 0.062], "organic", "MANDARIN", "1 kg", "#d8d8d2", "#9a5a1a", shape="mandarin")
add("fruit-pear-1kg", "Nok 1 kg", "Груши 1 кг", "produce", 19990, "kg", "fruit", [0.07, 0.1, 0.07], "organic", "NOK", "1 kg", "#d8d8d2", "#6a7a2a", shape="pear")
add("fruit-pomegranate-1kg", "Anor 1 kg", "Гранат 1 кг", "produce", 26990, "kg", "fruit", [0.09, 0.085, 0.09], "organic", "ANOR", "1 kg", "#d8d8d2", "#7a2a2a", shape="pomegranate")
add("fruit-grape-1kg", "Uzum 1 kg", "Виноград 1 кг", "produce", 29990, "kg", "bunch", [0.13, 0.18, 0.1], "organic", "UZUM", "1 kg", "#d8d8d2", "#4a3a4a", shape="grape")
add("greens-dill-bunch", "Shivit (bog')", "Укроп (пучок)", "produce", 2990, "dona", "bunch", [0.06, 0.26, 0.05], "organic", "SHIVIT", "1 bog'", "#d8d8d2", "#3a5a2a", shape="greens")
add("greens-coriander-bunch", "Kashnich (bog')", "Кинза (пучок)", "produce", 2990, "dona", "bunch", [0.07, 0.24, 0.06], "organic", "KASHNICH", "1 bog'", "#d8d8d2", "#3a5a2a", shape="greens")

# --- bakery -------------------------------------------------------------------------------------------
add("bread-loaf", "Non (bo'lka)", "Хлеб (батон)", "bakery", 5000, "dona", "loaf", [0.12, 0.08, 0.3], "bread", "NON", "bo'lka", "#e3dccd", "#6b4a2a")
add("bread-round", "Patir non", "Лепёшка патир", "bakery", 4000, "dona", "round_bread", [0.2, 0.045, 0.2], "bread", "PATIR", "non", "#e3dccd", "#6b4a2a")
add("bread-obi-non", "Obi non (tandir)", "Лепёшка тандырная", "bakery", 3500, "dona", "round_bread", [0.24, 0.05, 0.24], "bread", "OBI NON", "tandir", "#e3dccd", "#6b4a2a")
add("bread-baton-sliced", "Baton (kesilgan) 400 g", "Батон нарезной 400 г", "bakery", 6500, "dona", "loaf", [0.1, 0.075, 0.32], "bread", "BATON", "400 g", "#e3dccd", "#6b4a2a")
add("bread-rye-500g", "Javdar noni 500 g", "Хлеб ржаной 500 г", "bakery", 7500, "dona", "loaf", [0.11, 0.09, 0.22], "bread", "JAVDAR", "500 g", "#d8cdb8", "#4a3a2a", crust="dark")
add("bread-toast-500g", "Tost noni 500 g", "Хлеб тостовый 500 г", "bakery", 11990, "dona", "bag_rice", [0.11, 0.12, 0.26], "film", "TOST NONI", "500 g", "#f1ece2", "#9a5a2a", style="bakery_bag")
add("bread-buns-6", "Bulochka 6 dona", "Булочки 6 шт", "bakery", 9990, "dona", "pillow_chips", [0.2, 0.08, 0.14], "film", "BULOCHKA", "6 dona", "#f3eee6", "#a0602a", style="bakery_bag")
add("bread-lavash-3", "Lavash 3 dona", "Лаваш 3 шт", "bakery", 8990, "dona", "sachet", [0.24, 0.025, 0.3], "film", "LAVASH", "3 dona", "#efe9dc", "#8a5a2a", style="bakery_bag", lay="flat")

# --- dairy ----------------------------------------------------------------------------------------------
add("milk-32-1l", "Sut 3,2% 1 l", "Молоко 3,2% 1 л", "dairy", 14990, "dona", "brick", [0.07, 0.19, 0.07], "carton", "SUT", "3,2%", "#f4f4f2", "#1a4fa0")
add("milk-25-1l", "Sut 2,5% 1 l", "Молоко 2,5% 1 л", "dairy", 13990, "dona", "brick", [0.07, 0.19, 0.07], "carton", "SUT", "2,5%", "#f2f3f0", "#3a6aa8")
add("milk-15-05l", "Sut 1,5% 0,5 l", "Молоко 1,5% 0,5 л", "dairy", 8490, "dona", "brick", [0.06, 0.135, 0.06], "carton", "SUT", "1,5%", "#f1f3f2", "#2d7aa0")
add("milk-bottle-32-09l", "Sut 3,2% 0,9 l (shisha)", "Молоко 3,2% 0,9 л (бутылка)", "dairy", 15990, "dona", "bottle_hdpe", [0.085, 0.235, 0.085], "hdpe", "SUT", "3,2% 0,9 l", "#f4f4f1", "#24508a")
add("kefir-1l", "Kefir 1 l", "Кефир 1 л", "dairy", 13990, "dona", "bottle_hdpe", [0.085, 0.24, 0.085], "hdpe", "KEFIR", "2,5% 1 l", "#f0f0ee", "#3a6a4a")
add("ayran-1l", "Ayron 1 l", "Айран 1 л", "dairy", 11990, "dona", "bottle_hdpe", [0.085, 0.24, 0.085], "hdpe", "AYRON", "1 l", "#eff1ef", "#2f6f6a")
add("ryazhenka-05l", "Ryajenka 0,5 l", "Ряженка 0,5 л", "dairy", 9990, "dona", "bottle_hdpe", [0.07, 0.19, 0.07], "hdpe", "RYAJENKA", "4% 0,5 l", "#efe6da", "#8a4a2a")
add("cream-10-05l", "Qaymoq 10% 0,5 l", "Сливки 10% 0,5 л", "dairy", 15990, "dona", "brick", [0.06, 0.135, 0.06], "carton", "QAYMOQ", "10%", "#f3efe6", "#6a5a3a")
add("yogurt-400g", "Yogurt 400 g", "Йогурт 400 г", "dairy", 11990, "dona", "tub", [0.09, 0.08, 0.09], "plastic", "YOGURT", "400 g", "#f2eee8", "#9a4a6a")
add("yogurt-cup-125g", "Yogurt (qulupnay) 125 g", "Йогурт клубничный 125 г", "dairy", 5490, "dona", "tub", [0.07, 0.065, 0.07], "plastic", "YOGURT", "qulupnay", "#f3ece9", "#a8465a")
add("smetana-400g", "Smetana 20% 400 g", "Сметана 20% 400 г", "dairy", 16990, "dona", "tub", [0.095, 0.075, 0.095], "plastic", "SMETANA", "20%", "#f2f2ee", "#2c5a8a")
add("qatiq-500g", "Qatiq 500 g", "Катык 500 г", "dairy", 9990, "dona", "tub", [0.095, 0.09, 0.095], "plastic", "QATIQ", "500 g", "#f1f1ec", "#3a5f8a")
add("suzma-400g", "Suzma 400 g", "Сузьма 400 г", "dairy", 18990, "dona", "tub", [0.095, 0.075, 0.095], "plastic", "SUZMA", "400 g", "#f2efe8", "#4a6a3a")
add("tvorog-500g", "Tvorog 9% 500 g", "Творог 9% 500 г", "dairy", 24990, "dona", "pillow_chips", [0.11, 0.15, 0.05], "film", "TVOROG", "9%", "#f2f2ee", "#2a5a8a", style="dairy")
add("butter-200g", "Sariyog' 82% 200 g", "Масло сливочное 82% 200 г", "dairy", 27990, "dona", "box", [0.11, 0.035, 0.065], "foil", "SARIYOG'", "82,5%", "#efe7c9", "#2e5a3a")
add("cheese-brynza-300g", "Brinza 300 g", "Брынза 300 г", "dairy", 29990, "dona", "tub", [0.11, 0.06, 0.11], "plastic", "BRINZA", "300 g", "#f3f2ee", "#5a6a2a")
add("cheese-slices-150g", "Pishloq (bo'laklangan) 150 g", "Сыр нарезка 150 г", "dairy", 22990, "dona", "tray", [0.13, 0.025, 0.13], "film", "PISHLOQ", "150 g", "#f1d98a", "#7a4a1a", content="cheese")
add("cheese-processed-200g", "Eritilgan pishloq 200 g", "Сыр плавленый 200 г", "dairy", 14990, "dona", "tub", [0.1, 0.045, 0.1], "plastic", "PISHLOQ", "eritilgan", "#f0e7c8", "#7a5a1a")
add("eggs-10", "Tuxum 10 dona", "Яйца 10 шт", "dairy", 19990, "dona", "egg_tray", [0.25, 0.07, 0.1], "carton", "TUXUM", "10 dona", "#cfc4ae", "#5a4a3a")
add("eggs-30", "Tuxum 30 dona", "Яйца 30 шт", "dairy", 54990, "dona", "egg_tray", [0.3, 0.06, 0.3], "carton", "TUXUM", "30 dona", "#cfc4ae", "#5a4a3a")
add("milk-condensed-380g", "Quyultirilgan sut 380 g", "Сгущённое молоко 380 г", "dairy", 15990, "dona", "can", [0.075, 0.08, 0.075], "metal", "QUYULTIRILGAN SUT", "380 g", "#eef0f2", "#1f4a8a")
add("kurt-100g", "Qurt 100 g", "Курт 100 г", "dairy", 9990, "dona", "sachet", [0.12, 0.17, 0.03], "film", "QURT", "100 g", "#f1efe6", "#7a5a2a")

# --- meat ----------------------------------------------------------------------------------------------
add("sausage-boiled-500g", "Kolbasa (qaynatilgan) 500 g", "Колбаса варёная 500 г", "meat", 54990, "dona", "chub", [0.3, 0.07, 0.07], "film", "KOLBASA", "500 g", "#e6d9d4", "#8a3a3a", casing="#c98d84")
add("sausage-smoked-400g", "Kolbasa (dudlangan) 400 g", "Колбаса копчёная 400 г", "meat", 64990, "dona", "chub", [0.28, 0.055, 0.055], "film", "DUDLANGAN", "400 g", "#ded1c4", "#6a2a1a", casing="#7a3a2a")
add("kazy-500g", "Qazi 500 g", "Казы 500 г", "meat", 119990, "dona", "chub", [0.3, 0.06, 0.06], "film", "QAZI", "500 g", "#e2d6cc", "#5a2a1a", casing="#8a4a3a")
add("sosiska-500g", "Sosiska 500 g", "Сосиски 500 г", "meat", 39990, "dona", "pillow_chips", [0.16, 0.2, 0.04], "film", "SOSISKA", "500 g", "#e9ddd6", "#9a3a3a", style="meat_pack")
add("chicken-fillet-1kg", "Tovuq filesi 1 kg", "Куриное филе 1 кг", "meat", 42990, "dona", "tray", [0.18, 0.045, 0.14], "film", "FILE", "1 kg", "#e8e4de", "#8a5a2a", content="chicken")
add("chicken-legs-1kg", "Tovuq son 1 kg", "Куриные голени 1 кг", "meat", 36990, "dona", "tray", [0.2, 0.05, 0.15], "film", "TOVUQ", "son 1 kg", "#e8e4de", "#8a5a2a", content="chicken")
add("beef-1kg", "Mol go'shti 1 kg", "Говядина 1 кг", "meat", 109990, "dona", "tray", [0.2, 0.045, 0.15], "film", "MOL GO'SHTI", "1 kg", "#ece6e2", "#7a2222", content="beef")
add("lamb-1kg", "Qo'y go'shti 1 kg", "Баранина 1 кг", "meat", 119990, "dona", "tray", [0.2, 0.045, 0.15], "film", "QO'Y GO'SHTI", "1 kg", "#ece6e2", "#6a2a2a", content="lamb")
add("beef-mince-500g", "Mol qiymasi 500 g", "Фарш говяжий 500 г", "meat", 59990, "dona", "tray", [0.16, 0.04, 0.12], "film", "QIYMA", "500 g", "#ece6e2", "#7a2222", content="mince")
add("ham-sliced-150g", "Vetchina 150 g", "Ветчина нарезка 150 г", "meat", 21990, "dona", "tray", [0.13, 0.02, 0.13], "film", "VETCHINA", "150 g", "#efe2de", "#8a3a3a", content="ham")
add("chuchvara-500g", "Chuchvara 500 g", "Пельмени 500 г", "meat", 32990, "dona", "pillow_chips", [0.18, 0.24, 0.05], "film", "CHUCHVARA", "500 g", "#e8eef2", "#2a4a7a", style="frozen")
add("manti-800g", "Manti 800 g", "Манты 800 г", "meat", 44990, "dona", "pillow_chips", [0.2, 0.27, 0.06], "film", "MANTI", "800 g", "#e8eef2", "#7a2a2a", style="frozen")
add("chicken-whole-1-5kg", "Tovuq (butun) 1,5 kg", "Курица целая 1,5 кг", "meat", 49990, "dona", "tray", [0.24, 0.1, 0.18], "film", "TOVUQ", "butun", "#e8e4de", "#8a5a2a", content="chicken_whole")

# --- grocery ---------------------------------------------------------------------------------------------
add("rice-1kg", "Guruch 1 kg", "Рис 1 кг", "grocery", 17990, "dona", "bag_rice", [0.1, 0.17, 0.05], "film", "GURUCH", "1 kg", "#e9e4d6", "#6a5a2a")
add("rice-devzira-1kg", "Guruch devzira 1 kg", "Рис девзира 1 кг", "grocery", 32990, "dona", "bag_rice", [0.1, 0.17, 0.05], "film", "DEVZIRA", "osh uchun 1 kg", "#ece3d3", "#8a3a2a")
add("rice-lazer-5kg", "Guruch lazer 5 kg", "Рис лазер 5 кг", "grocery", 79990, "dona", "bag_flour", [0.26, 0.38, 0.11], "film", "GURUCH", "lazer 5 kg", "#efe9dc", "#3a5a2a", style="sack")
add("flour-2kg", "Un 2 kg", "Мука 2 кг", "grocery", 19990, "dona", "bag_flour", [0.14, 0.24, 0.07], "paper", "UN", "2 kg", "#ebe7de", "#5a5a5a")
add("flour-1kg", "Un oliy nav 1 kg", "Мука высший сорт 1 кг", "grocery", 10990, "dona", "bag_flour", [0.11, 0.2, 0.06], "paper", "UN", "oliy nav", "#ece8df", "#2a4a7a")
add("sugar-1kg", "Shakar 1 kg", "Сахар 1 кг", "grocery", 14990, "dona", "bag_flour", [0.11, 0.18, 0.07], "paper", "SHAKAR", "1 kg", "#f1f0ec", "#2a5a9a")
add("salt-1kg", "Osh tuzi 1 kg", "Соль поваренная 1 кг", "grocery", 3990, "dona", "bag_flour", [0.1, 0.17, 0.06], "paper", "TUZ", "yodlangan", "#eef0f2", "#2a5a8a")
add("oil-sunflower-1l", "Kungaboqar yog'i 1 l", "Масло подсолнечное 1 л", "grocery", 21990, "dona", "oil_bottle", [0.09, 0.27, 0.07], "pet", "YOG'", "1 l", "#e4dcb0", "#7a6a1a")
add("oil-cotton-1l", "Paxta yog'i 1 l", "Хлопковое масло 1 л", "grocery", 23990, "dona", "oil_bottle", [0.09, 0.27, 0.07], "pet", "PAXTA YOG'I", "osh uchun", "#e6d8a8", "#7a3a1a")
add("oil-sunflower-5l", "Kungaboqar yog'i 5 l", "Масло подсолнечное 5 л", "grocery", 99990, "dona", "oil_bottle", [0.16, 0.33, 0.12], "pet", "YOG'", "5 l", "#e4dcb0", "#7a6a1a")
add("pasta-400g", "Makaron 400 g", "Макароны 400 г", "grocery", 8990, "dona", "pillow_chips", [0.12, 0.25, 0.04], "film", "MAKARON", "400 g", "#e6e0d2", "#8a6a2a")
add("spaghetti-500g", "Spagetti 500 g", "Спагетти 500 г", "grocery", 10990, "dona", "box", [0.075, 0.28, 0.03], "carton", "SPAGETTI", "500 g", "#e8e2d2", "#2a4a8a")
add("buckwheat-800g", "Grechka 800 g", "Гречка 800 г", "grocery", 18990, "dona", "bag_rice", [0.11, 0.18, 0.05], "film", "GRECHKA", "800 g", "#e7e1d3", "#5a3a1a")
add("chickpeas-1kg", "No'xat 1 kg", "Нут 1 кг", "grocery", 21990, "dona", "bag_rice", [0.1, 0.17, 0.05], "film", "NO'XAT", "1 kg", "#ece4d0", "#7a5a1a")
add("mung-1kg", "Mosh 1 kg", "Маш 1 кг", "grocery", 19990, "dona", "bag_rice", [0.1, 0.17, 0.05], "film", "MOSH", "1 kg", "#e2e6d4", "#3a5a2a")
add("lentils-800g", "Yasmiq 800 g", "Чечевица 800 г", "grocery", 16990, "dona", "bag_rice", [0.1, 0.17, 0.05], "film", "YASMIQ", "800 g", "#ece2d6", "#8a3a1a")
add("oats-500g", "Suli yormasi 500 g", "Овсяные хлопья 500 г", "grocery", 12990, "dona", "box", [0.13, 0.2, 0.06], "carton", "SULI", "500 g", "#eee6d4", "#7a5a2a")
add("cumin-50g", "Zira 50 g", "Зира 50 г", "grocery", 7990, "dona", "sachet", [0.1, 0.15, 0.02], "film", "ZIRA", "50 g", "#e8dcc4", "#6a3a1a", style="spice")
add("barberry-50g", "Zirk 50 g", "Барбарис 50 г", "grocery", 8990, "dona", "sachet", [0.1, 0.15, 0.02], "film", "ZIRK", "50 g", "#efe2da", "#8a2a2a", style="spice")
add("osh-spice-40g", "Osh uchun ziravor 40 g", "Приправа для плова 40 г", "grocery", 6990, "dona", "sachet", [0.1, 0.15, 0.02], "film", "OSH UCHUN", "ziravor 40 g", "#efe4cf", "#7a4a1a", style="spice")
add("pepper-black-50g", "Qora murch 50 g", "Перец чёрный 50 г", "grocery", 6990, "dona", "sachet", [0.1, 0.15, 0.02], "film", "QORA MURCH", "50 g", "#e6e3dc", "#3a3a3a", style="spice")
add("bayleaf-10g", "Dafna bargi 10 g", "Лавровый лист 10 г", "grocery", 3990, "dona", "sachet", [0.1, 0.15, 0.015], "film", "DAFNA", "10 g", "#e6eadc", "#3a5a2a", style="spice")
add("raisins-500g", "Mayiz 500 g", "Изюм 500 г", "grocery", 24990, "dona", "pillow_chips", [0.14, 0.2, 0.05], "film", "MAYIZ", "500 g", "#ece4d4", "#5a3a2a")
add("tomato-paste-500g", "Tomat pastasi 500 g", "Томатная паста 500 г", "grocery", 13990, "dona", "jar", [0.085, 0.115, 0.085], "glass", "TOMAT PASTASI", "500 g", "#efe9e4", "#9a2a1a", content="#8a2416")
add("ketchup-450g", "Ketchup 450 g", "Кетчуп 450 г", "grocery", 11990, "dona", "flat_bottle", [0.08, 0.19, 0.05], "hdpe", "KETCHUP", "450 g", "#f1ebe6", "#9a2a1a", body="#a42a1c")
add("mayonnaise-400g", "Mayonez 67% 400 g", "Майонез 67% 400 г", "grocery", 14990, "dona", "jar", [0.085, 0.11, 0.085], "glass", "MAYONEZ", "67%", "#f3f1ea", "#2a4a8a", content="#efe9d2")
add("honey-500g", "Asal 500 g", "Мёд 500 г", "grocery", 49990, "dona", "jar", [0.08, 0.11, 0.08], "glass", "ASAL", "500 g", "#efe4c8", "#7a4a0a", content="#b8741a")
add("jam-apricot-400g", "O'rik murabbosi 400 g", "Варенье абрикосовое 400 г", "grocery", 17990, "dona", "jar", [0.08, 0.1, 0.08], "glass", "MURABBO", "o'rik", "#f0e6d8", "#9a4a0a", content="#c0661a")
add("pickles-680g", "Tuzlangan bodring 680 g", "Огурцы маринованные 680 г", "grocery", 18990, "dona", "jar", [0.09, 0.15, 0.09], "glass", "BODRING", "tuzlangan", "#e8ecdf", "#3a5a2a", content="#6a7a3a")
add("peas-canned-400g", "Yashil no'xat 400 g", "Горошек зелёный 400 г", "grocery", 11990, "dona", "can", [0.075, 0.11, 0.075], "metal", "YASHIL NO'XAT", "400 g", "#e4ebdc", "#2e5a2a")
add("corn-canned-400g", "Makkajo'xori 400 g", "Кукуруза 400 г", "grocery", 12990, "dona", "can", [0.075, 0.11, 0.075], "metal", "MAKKAJO'XORI", "400 g", "#efe8d0", "#2a5a2a")
add("beans-canned-400g", "Loviya 400 g", "Фасоль 400 г", "grocery", 12990, "dona", "can", [0.075, 0.11, 0.075], "metal", "LOVIYA", "tomatda", "#efe2da", "#8a2a1a")
add("tuna-canned-185g", "Tunes 185 g", "Тунец 185 г", "grocery", 19990, "dona", "can", [0.085, 0.045, 0.085], "metal", "TUNES", "185 g", "#e3eaf0", "#1a4a7a")
add("vinegar-05l", "Sirka 9% 0,5 l", "Уксус 9% 0,5 л", "grocery", 6990, "dona", "bottle_glass", [0.065, 0.24, 0.065], "glass", "SIRKA", "9%", "#eef0ea", "#3a4a3a", glass="#cfd8cf", liquid="#e8ead8")

# --- drinks -----------------------------------------------------------------------------------------------
add("water-1-5l", "Ichimlik suvi 1,5 l", "Вода питьевая 1,5 л", "drinks", 3990, "dona", "bottle_pet", [0.09, 0.3, 0.09], "pet", "SUV", "1,5 l", "#dfe6ea", "#2a6a9a")
add("water-05l", "Ichimlik suvi 0,5 l", "Вода питьевая 0,5 л", "drinks", 2490, "dona", "bottle_pet", [0.065, 0.21, 0.065], "pet", "SUV", "0,5 l", "#dfe6ea", "#2a6a9a")
add("water-gas-1-5l", "Gazli suv 1,5 l", "Вода газированная 1,5 л", "drinks", 4490, "dona", "bottle_pet", [0.09, 0.3, 0.09], "pet", "GAZLI SUV", "1,5 l", "#dde4ea", "#1a4a8a")
add("water-5l", "Ichimlik suvi 5 l", "Вода питьевая 5 л", "drinks", 9990, "dona", "bottle_pet", [0.17, 0.33, 0.17], "pet", "SUV", "5 l", "#dfe6ea", "#2a6a9a")
add("mineral-glass-05l", "Mineral suv 0,5 l (shisha)", "Минеральная вода 0,5 л (стекло)", "drinks", 6990, "dona", "bottle_glass", [0.07, 0.24, 0.07], "glass", "MINERAL", "0,5 l", "#e2e9e6", "#1a5a4a", glass="#9fb8a8", liquid="#dfe8e2")
add("juice-apple-1l", "Olma sharbati 1 l", "Сок яблочный 1 л", "drinks", 15990, "dona", "brick", [0.095, 0.25, 0.06], "carton", "SHARBAT", "olma 1 l", "#e8e4d4", "#7a8a2a")
add("juice-orange-1l", "Apelsin sharbati 1 l", "Сок апельсиновый 1 л", "drinks", 16990, "dona", "brick", [0.095, 0.25, 0.06], "carton", "SHARBAT", "apelsin 1 l", "#efe4cc", "#b0601a")
add("juice-peach-1l", "Shaftoli nektari 1 l", "Нектар персиковый 1 л", "drinks", 15990, "dona", "brick", [0.095, 0.25, 0.06], "carton", "NEKTAR", "shaftoli 1 l", "#f0e2d2", "#b5653a")
add("juice-grape-1l", "Uzum sharbati 1 l", "Сок виноградный 1 л", "drinks", 16990, "dona", "brick", [0.095, 0.25, 0.06], "carton", "SHARBAT", "uzum 1 l", "#e6dde4", "#5a2a5a")
add("juice-cherry-02l", "Olcha nektari 0,2 l", "Нектар вишнёвый 0,2 л", "drinks", 4490, "dona", "brick", [0.055, 0.11, 0.04], "carton", "NEKTAR", "olcha", "#ece0e0", "#7a1a2a")
add("cola-can-330", "Gazli ichimlik (kola) 0,33 l", "Газированный напиток (кола) 0,33 л", "drinks", 6990, "dona", "can", [0.066, 0.115, 0.066], "metal", "GAZ", "330 ml", "#b8b8b4", "#8a2a2a")
add("soda-orange-can-330", "Gazli ichimlik (apelsin) 0,33 l", "Газированный напиток (апельсин) 0,33 л", "drinks", 6490, "dona", "can", [0.066, 0.115, 0.066], "metal", "APELSIN", "330 ml", "#e8c89a", "#9a4a0a")
add("cola-15l", "Gazli ichimlik (kola) 1,5 l", "Газированный напиток (кола) 1,5 л", "drinks", 12990, "dona", "bottle_pet", [0.09, 0.31, 0.09], "pet", "KOLA", "1,5 l", "#2a2222", "#c8b8a8", liquid="#2a1410")
add("soda-lemon-15l", "Limonad 1,5 l", "Лимонад 1,5 л", "drinks", 10990, "dona", "bottle_pet", [0.09, 0.31, 0.09], "pet", "LIMONAD", "1,5 l", "#e8ecd2", "#5a6a1a", liquid="#e7efc0")
add("soda-tarkhun-05l", "Tarxun 0,5 l (shisha)", "Тархун 0,5 л (стекло)", "drinks", 7990, "dona", "bottle_glass", [0.065, 0.25, 0.065], "glass", "TARXUN", "0,5 l", "#dcead6", "#2a5a1a", glass="#a9c8a0", liquid="#5ea04a")
add("icetea-05l", "Muzli choy (shaftoli) 0,5 l", "Холодный чай (персик) 0,5 л", "drinks", 6990, "dona", "bottle_pet", [0.065, 0.21, 0.065], "pet", "MUZLI CHOY", "shaftoli", "#efe0cc", "#9a4a1a", liquid="#b0662a")
add("kvas-15l", "Kvas 1,5 l", "Квас 1,5 л", "drinks", 9990, "dona", "bottle_pet", [0.09, 0.31, 0.09], "pet", "KVAS", "1,5 l", "#e8dcc4", "#5a3a1a", liquid="#5a3010", pet="#7a4a20")
add("kompot-1l", "Kompot (o'rik) 1 l", "Компот абрикосовый 1 л", "drinks", 12990, "dona", "jar", [0.095, 0.19, 0.095], "glass", "KOMPOT", "o'rik 1 l", "#f1e6d4", "#9a5a1a", content="#d88a3a")
add("energy-can-250", "Energetik ichimlik 0,25 l", "Энергетический напиток 0,25 л", "drinks", 9990, "dona", "can", [0.053, 0.135, 0.053], "metal", "ENERGIYA", "250 ml", "#c8ccd0", "#1a2a5a")

# --- sweets -----------------------------------------------------------------------------------------------
add("chocolate-bar-90g", "Shokolad 90 g", "Шоколад 90 г", "sweets", 12990, "dona", "box", [0.16, 0.012, 0.08], "paper", "SHOKOLAD", "90 g", "#d9d0c4", "#4a2a1a", lay="flat")
add("chocolate-milk-90g", "Sutli shokolad 90 g", "Молочный шоколад 90 г", "sweets", 12990, "dona", "box", [0.16, 0.012, 0.08], "paper", "SUTLI SHOKOLAD", "90 g", "#e5dccb", "#3a5a8a", lay="flat")
add("cookies-300g", "Pechenye 300 g", "Печенье 300 г", "sweets", 9990, "dona", "box", [0.2, 0.05, 0.12], "carton", "PECHENYE", "300 g", "#e2d8c4", "#8a5a2a")
add("biscuits-200g", "Galeta pechenye 200 g", "Печенье галетное 200 г", "sweets", 7490, "dona", "pillow_chips", [0.08, 0.2, 0.06], "film", "GALETA", "200 g", "#efe6d2", "#7a4a1a")
add("wafers-250g", "Vafli 250 g", "Вафли 250 г", "sweets", 10990, "dona", "pillow_chips", [0.1, 0.2, 0.05], "film", "VAFLI", "250 g", "#efe2cf", "#6a3a1a")
add("candies-500g", "Konfetlar 500 g", "Конфеты 500 г", "sweets", 29990, "dona", "pillow_chips", [0.16, 0.24, 0.06], "film", "KONFET", "500 g", "#3a2a24", "#d8b878", style="premium")
add("candy-box-250g", "Konfet qutisi 250 g", "Конфеты в коробке 250 г", "sweets", 39990, "dona", "box", [0.22, 0.04, 0.16], "carton", "ASSORTI", "250 g", "#3a1e1a", "#c8a060", style="premium", lay="flat")
add("parvarda-300g", "Parvarda 300 g", "Парварда 300 г", "sweets", 14990, "dona", "pillow_chips", [0.14, 0.2, 0.05], "film", "PARVARDA", "300 g", "#f2ede2", "#7a4a2a")
add("navvot-300g", "Navvot 300 g", "Наввот 300 г", "sweets", 15990, "dona", "box", [0.12, 0.08, 0.08], "carton", "NAVVOT", "300 g", "#efe7d0", "#8a6a1a")
add("halva-350g", "Holva 350 g", "Халва 350 г", "sweets", 16990, "dona", "tub", [0.1, 0.06, 0.1], "plastic", "HOLVA", "kunjutli", "#efe6d4", "#6a4a2a")
add("zefir-250g", "Zefir 250 g", "Зефир 250 г", "sweets", 13990, "dona", "box", [0.17, 0.06, 0.11], "carton", "ZEFIR", "250 g", "#f1e4e4", "#9a4a5a")
add("chips-90g", "Chips (tuzli) 90 g", "Чипсы солёные 90 г", "sweets", 11990, "dona", "pillow_chips", [0.17, 0.25, 0.06], "film", "CHIPS", "tuzli 90 g", "#e9c845", "#6a2a1a", style="snack", metallized=True)
add("chips-paprika-90g", "Chips (qalampir) 90 g", "Чипсы паприка 90 г", "sweets", 11990, "dona", "pillow_chips", [0.17, 0.25, 0.06], "film", "CHIPS", "qalampir 90 g", "#b8402a", "#f2e2c8", style="snack", metallized=True)
add("crackers-180g", "Kreker 180 g", "Крекер 180 г", "sweets", 8990, "dona", "box", [0.2, 0.06, 0.05], "carton", "KREKER", "180 g", "#ede0c4", "#9a3a1a")
add("dried-fruit-500g", "Quruq mevalar 500 g", "Сухофрукты 500 г", "sweets", 34990, "dona", "pillow_chips", [0.15, 0.22, 0.06], "film", "QURUQ MEVA", "assorti", "#efe6d6", "#6a3a1a")
add("nuts-almond-200g", "Bodom 200 g", "Миндаль 200 г", "sweets", 32990, "dona", "pillow_chips", [0.13, 0.19, 0.05], "film", "BODOM", "200 g", "#eee3d0", "#6a4a2a")
add("cake-honey-500g", "Medovik torti 500 g", "Торт Медовик 500 г", "sweets", 49990, "dona", "box", [0.2, 0.09, 0.2], "carton", "MEDOVIK", "500 g", "#efe4cf", "#8a5a1a", lay="flat")
add("sugar-cubes-500g", "Qand 500 g", "Сахар-рафинад 500 г", "sweets", 9990, "dona", "box", [0.12, 0.08, 0.06], "carton", "QAND", "500 g", "#f1f1ef", "#2a4a8a")

# --- tea & coffee ------------------------------------------------------------------------------------------
add("tea-black-100", "Qora choy 100 paket", "Чай чёрный 100 пакетиков", "tea-coffee", 24990, "dona", "box", [0.14, 0.07, 0.1], "carton", "CHOY", "100 dona", "#d8d4c8", "#2a2a2a")
add("tea-green-100", "Ko'k choy 100 paket", "Чай зелёный 100 пакетиков", "tea-coffee", 24990, "dona", "box", [0.14, 0.07, 0.1], "carton", "KO'K CHOY", "100 dona", "#dfe6d8", "#2a5a2a")
add("tea-green-95", "Ko'k choy №95 200 g", "Чай зелёный №95 200 г", "tea-coffee", 19990, "dona", "box", [0.07, 0.16, 0.05], "carton", "KO'K CHOY", "№95 200 g", "#d6e2d2", "#1e4a2a")
add("tea-black-250g", "Qora choy (bargli) 250 g", "Чай чёрный листовой 250 г", "tea-coffee", 29990, "dona", "box", [0.085, 0.2, 0.06], "carton", "QORA CHOY", "250 g", "#2a2622", "#c8a060", style="premium")
add("tea-herbal-20", "O'simlik choyi 20 paket", "Травяной чай 20 пакетиков", "tea-coffee", 14990, "dona", "box", [0.13, 0.075, 0.065], "carton", "O'SIMLIK CHOYI", "20 dona", "#e8e4d6", "#5a6a2a")
add("coffee-instant-100g", "Eriydigan qahva 100 g", "Кофе растворимый 100 г", "tea-coffee", 39990, "dona", "jar", [0.065, 0.11, 0.065], "glass", "QAHVA", "100 g", "#cfc6b8", "#4a2a1a", content="#2a1810")
add("coffee-ground-250g", "Maydalangan qahva 250 g", "Кофе молотый 250 г", "tea-coffee", 44990, "dona", "brick", [0.09, 0.18, 0.06], "foil", "QAHVA", "maydalangan", "#2a201c", "#c89a5a", style="premium", nocap=True)
add("coffee-beans-1kg", "Qahva donlari 1 kg", "Кофе в зёрнах 1 кг", "tea-coffee", 139990, "dona", "bag_rice", [0.14, 0.28, 0.08], "film", "QAHVA", "donli 1 kg", "#3a2a22", "#d8b070", style="premium")
add("coffee-3in1-10", "Qahva 3 in 1 (10 dona)", "Кофе 3 в 1 (10 шт)", "tea-coffee", 15990, "dona", "box", [0.12, 0.17, 0.045], "carton", "QAHVA 3 IN 1", "10 dona", "#c8302a", "#f4e8d8")
add("cocoa-250g", "Kakao kukuni 250 g", "Какао-порошок 250 г", "tea-coffee", 29990, "dona", "can", [0.085, 0.12, 0.085], "metal", "KAKAO", "250 g", "#5a3a2a", "#e8d4b8")

# --- household ---------------------------------------------------------------------------------------------
add("detergent-3l", "Kir yuvish suyuqligi 3 l", "Средство для стирки 3 л", "household", 59990, "dona", "detergent", [0.17, 0.27, 0.09], "hdpe", "YUVISH", "3 l", "#d6dde0", "#3a6a8a", body="#e7ecef")
add("softener-2l", "Kir yumshatgich 2 l", "Кондиционер для белья 2 л", "household", 34990, "dona", "detergent", [0.14, 0.25, 0.08], "hdpe", "YUMSHATGICH", "2 l", "#e8dce8", "#6a3a7a", body="#d9c7e2")
add("floor-cleaner-1l", "Pol yuvish vositasi 1 l", "Средство для мытья пола 1 л", "household", 17990, "dona", "detergent", [0.11, 0.24, 0.065], "hdpe", "POL UCHUN", "1 l", "#dceadf", "#2a6a3a", body="#cfe3d2")
add("dish-soap-500ml", "Idish yuvish vositasi 500 ml", "Средство для мытья посуды 500 мл", "household", 13990, "dona", "flat_bottle", [0.06, 0.21, 0.04], "hdpe", "IDISH", "500 ml", "#d6e0d8", "#4a8a5a", body="#b9d8a0")
add("dish-soap-lemon-1l", "Idish yuvish vositasi (limon) 1 l", "Средство для посуды лимон 1 л", "household", 19990, "dona", "flat_bottle", [0.075, 0.25, 0.05], "hdpe", "IDISH", "limon 1 l", "#efeacc", "#7a6a1a", body="#e6d870")
add("bleach-1l", "Oqartiruvchi 1 l", "Отбеливатель 1 л", "household", 9990, "dona", "bottle_hdpe", [0.085, 0.25, 0.085], "hdpe", "OQARTIRUVCHI", "1 l", "#eef0f2", "#2a5a8a")
add("glass-cleaner-500ml", "Oyna tozalagich 500 ml", "Средство для стёкол 500 мл", "household", 15990, "dona", "flat_bottle", [0.08, 0.26, 0.045], "hdpe", "OYNA UCHUN", "500 ml", "#dfe8f0", "#1a5a9a", body="#8ec0e8")
add("shampoo-400ml", "Shampun 400 ml", "Шампунь 400 мл", "household", 27990, "dona", "flat_bottle", [0.075, 0.22, 0.045], "hdpe", "SHAMPUN", "400 ml", "#f0ece8", "#5a3a6a", body="#f2eee8")
add("hand-soap-300ml", "Suyuq sovun 300 ml", "Жидкое мыло 300 мл", "household", 12990, "dona", "flat_bottle", [0.07, 0.19, 0.045], "hdpe", "SUYUQ SOVUN", "300 ml", "#f1ede6", "#6a4a2a", body="#e8d6c0")
add("powder-3kg", "Kir yuvish kukuni 3 kg", "Стиральный порошок 3 кг", "household", 54990, "dona", "box", [0.26, 0.3, 0.09], "carton", "KUKUN", "avtomat 3 kg", "#e8eef4", "#1a4a8a")
add("soap-4x90g", "Sovun 4 x 90 g", "Мыло 4 x 90 г", "household", 15990, "dona", "box", [0.12, 0.05, 0.1], "carton", "SOVUN", "4 x 90 g", "#f0ece6", "#4a6a5a")
add("toothpaste-100ml", "Tish pastasi 100 ml", "Зубная паста 100 мл", "household", 14990, "dona", "box", [0.2, 0.045, 0.04], "carton", "TISH PASTASI", "100 ml", "#eef2f4", "#1a5a8a", lay="flat")
add("toilet-paper-4", "Hojatxona qog'ozi 4 rulon", "Туалетная бумага 4 рулона", "household", 12990, "dona", "pillow_chips", [0.22, 0.11, 0.11], "film", "QOG'OZ", "4 rulon", "#f2f2f0", "#2a5a8a", style="tissue")
add("paper-towels-2", "Qog'oz sochiq 2 rulon", "Бумажные полотенца 2 рулона", "household", 14990, "dona", "pillow_chips", [0.22, 0.23, 0.11], "film", "SOCHIQ", "2 rulon", "#f2f2f0", "#3a6a3a", style="tissue")
add("wet-wipes-100", "Nam salfetka 100 dona", "Влажные салфетки 100 шт", "household", 11990, "dona", "pillow_chips", [0.2, 0.07, 0.12], "film", "SALFETKA", "100 dona", "#e8f0ee", "#2a6a6a", lay="flat")
add("sponges-5", "Idish yuvish gubkasi 5 dona", "Губки для посуды 5 шт", "household", 6990, "dona", "sachet", [0.13, 0.2, 0.04], "film", "GUBKA", "5 dona", "#f0ebd8", "#6a6a1a")
add("trash-bags-30", "Chiqindi paketi 30 dona", "Мешки для мусора 30 шт", "household", 9990, "dona", "box", [0.12, 0.13, 0.06], "carton", "PAKET", "60 l, 30 dona", "#2a2c2e", "#d8dad8")

# Recipes: osh needs rice-devzira, carrot, onion, garlic, cumin, oil-cotton, lamb/beef, chickpeas, barberry.


def ean13_from_id(pid: str) -> str:
    """Mirror of apps/web/src/products/labels/ean13.ts: GS1 prefix 2xx (restricted, in-store use)."""
    h = 2166136261
    for ch in pid.encode("utf-8"):
        h ^= ch
        h = (h * 16777619) & 0xFFFFFFFF
    body = "2" + str(h % 10**11).zfill(11)
    s = sum(int(c) * (3 if i % 2 else 1) for i, c in enumerate(body))
    return body + str((10 - s % 10) % 10)


def main() -> int:
    ids = [p[0] for p in P]
    dup = {i for i in ids if ids.count(i) > 1}
    if dup:
        print("duplicate ids:", dup)
        return 1
    seen_brand = {}
    products = []
    for pid, uz, ru, cat, price, unit, pack, size, mat, title, sub, bg, fg, extra in P:
        label = {"bg": bg, "fg": fg, "title": title, "sub": sub}
        brands = BRANDS.get(cat, [""])
        k = seen_brand.get(cat, 0)
        seen_brand[cat] = k + 1
        if brands[0]:
            label["brand"] = brands[k % len(brands)]
        for key in ("style", "content", "casing", "body", "glass", "liquid", "pet", "crust"):
            if key in extra:
                label[key] = extra[key]
        if extra.get("metallized"):
            label["metallized"] = True
        item = {
            "id": pid,
            "name": {"uz": uz, "ru": ru},
            "category": cat,
            "price": price,
            "unit": unit,
            "pack": pack,
            "size": size,
            "material": mat,
            "label": label,
            "demo": True,
        }
        if "shape" in extra:
            item["shape"] = extra["shape"]
        if "lay" in extra:
            item["lay"] = extra["lay"]
        if extra.get("nocap"):
            item["cap"] = False
        products.append(item)
    out = {
        "_todo": "TODO(havas): demo prices and product list (generated by content/tools/demo_catalog.py); brand marks are invented placeholders; real catalog to come",
        "version": 1,
        "products": products,
    }
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(out, ensure_ascii=False, indent=2) + "\n")
    print(f"catalog.json: {len(products)} products")
    return 0


if __name__ == "__main__":
    sys.exit(main())
