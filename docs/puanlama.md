# Puanlama (ELO)

> Faz 7. Hesap `src/services/elo.js` içinde saf fonksiyonlardır ve `tests/services/elo.test.js` ile test edilir.

## Kısaca

- Her oyuncu her sunucuda, her mod için (**⚔️ 1v1** ve **👥 2v2**) ayrı bir ELO puanına sahiptir.
- Herkes **1450** puanla başlar; puan **100**'ün altına inmez.
- Puan yalnızca **eşleştirme maçlarının** (`/eslestir`) onaylanmış sonucuyla değişir. Turnuva maçları puanı etkilemez. Elle puan değiştiren bir komut yoktur.

## Hesap

1. **Beklenen skor** — oyuncunun kazanma olasılığı:
   `E = 1 / (1 + 10^((Rakip − Oyuncu) / 400))`
   Eşit puanda %50; 400 puan önde olan oyuncu için yaklaşık %91.
2. **Yeni puan:** `R' = R + K × (S − E)` — kazanınca `S = 1`, kaybedince `S = 0`. Sonuç tam sayıya yuvarlanır.
3. **K katsayısı:** herkes için `40`. Eşit puanda kazanan **+20**, kaybeden **−20**; 1v1'de kazananın aldığı puan kaybedenin verdiği puana eşittir (100 tabanı hariç).

Yani puanı yüksek olan kazanırsa az alır ve rakibi az kaybeder; puanı düşük olan kazanırsa çok alır ve rakibi çok kaybeder.

## 2v2

- Rakip puanı, **karşı takımın ortalamasıdır**.
- Her oyuncu kendi puanı ile hesaplanır: aynı takımdaki güçlü oyuncu kazanınca daha az, zayıf oyuncu daha çok puan alır.

## Örnekler (1v1)

| ELO farkı | Yüksek puanlı kazanırsa | Düşük puanlı kazanırsa |
|---|---|---|
| 0 | +20 / −20 | +20 / −20 |
| 50 | +17 / −17 | +23 / −23 |
| 100 | +14 / −14 | +26 / −26 |
| 200 | +10 / −10 | +30 / −30 |
| 300 (eşleşme sınırı) | +6 / −6 | +34 / −34 |

2v2 örneği: (1200 + 800) – (1000 + 1000), 1. takım kazanır → 1200: +10 · 800: +30 · rakiplerin her biri −20.

## Puanı etkilemeyenler

- **Bay** (rakipsiz tur atlama), **iptal edilen** maçlar ve oyunculardan kaynaklanmayan **teknik iptaller**.
- **Hükmen** kaybeden normal kayıp sayılır.

## Eşleştirme kuralları (`src/services/matchmaking.js`)

- Kuyruk sunucu bazlıdır ve bellekte tutulur; bot yeniden başlarsa kuyruk boşalır.
- **Aralık:** ELO farkı **≤ 100** ise eşleşilir; her **30 sn** beklemede aralık **+25** genişler (en fazla **300**). İki oyuncudan **uzun bekleyenin** aralığı geçerlidir.
- **Öncelik:** en uzun bekleyen önce eşleşir; eşitlikte en yakın ELO.
- **2v2:** tek gelen dört oyuncu en dengeli biçimde ikiye bölünür (ör. en güçlü + en zayıf); aynı takımdaki iki oyuncunun farkı **≤ 200**, takım ortalamaları 1v1 aralık kuralına uymalı.
- Son maçtaki rakiple **hemen tekrar** eşleşilmez; maçı bitmemiş oyuncu kuyruğa giremez.
