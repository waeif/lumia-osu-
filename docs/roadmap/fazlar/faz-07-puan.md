# Faz 07 — Puan

- **Amaç:** Biten gerçek maç iki oyuncunun puanını sabit ELO ile günceller. Sıralama Discord’da görünür.
- **Bağımlılık:** Faz 06. Maç `status=bitti` ve `winner_id` dolu olduğunda puan yazılır.
- **Bu fazda yok:** Sezon, puan çürümesi, mod başına puan, PP, takım puanı, başlangıç puanını elle verme komutu.
- **Bitti sayılma:** Eşit oyunda kazanan +16, kaybeden −16 (K=32, yuvarlanmış). Bye puan değiştirmez. Aynı maç ikinci kez puan yazmaz. Düzeltme eski puan olayını geri alır, yenisini yazar. `/siralama` yüksek puanı üstte gösterir. Yeniden başlatınca puan durur.

Teslim sade tutulur. Formülün dışına çıkılmaz.

## Hazır yüzey

- Oyuncu satırı faz 03 `players`. Bu faz sütun ekler.
- Sonuç akışı faz 06’dadır. Bağlantı noktası: maçı `bitti` yapan transaction. Bu faz o transaction’a `applyRating` ekler. Faz 06 dosyasını açmadan aranacak iz: `matches.status` `bitti` yapılan tek fonksiyon.

## Tablo

- [ ] `006_rating.sql`: `players` tablosuna `rating INTEGER NOT NULL DEFAULT 1000`.
- [ ] `rating_events(id INTEGER PRIMARY KEY, match_id INTEGER NOT NULL, discord_id TEXT NOT NULL, before_rating INTEGER NOT NULL, after_rating INTEGER NOT NULL, at TEXT NOT NULL, UNIQUE(match_id, discord_id), FOREIGN KEY(match_id) REFERENCES matches(id))`.
- [ ] İndeks: `players(rating DESC)`.

## Formül

- [ ] `src/rating.js` saf fonksiyon. Veritabanı import etmez.
- [ ] Başlangıç 1000. K=32.
- [ ] Beklenti: `1 / (1 + 10 ** ((rakip - oyuncu) / 400))`.
- [ ] Yeni puan: `eski + K * (sonuc - beklenti)`. Kazanan sonuç 1, kaybeden 0. En yakın tam sayı.
- [ ] `status=bye` veya `winner_id` boşsa fonksiyon çağrılmaz.
- [ ] `node --test`: eşit 1000/1000 sonrası 1016 ve 984; yüksek puanlı kaybedince puan düşer ama 0’ın altına özel kural yok; aynı girdi aynı çıktı.

## Yazma

- [ ] `applyRating` maç transaction’ının içinde. Olay satırı ve `players.rating` birlikte yazılır.
- [ ] `UNIQUE(match_id, discord_id)` ikinci yazmayı engeller.
- [ ] Faz 06 düzeltmesi: o maçın `rating_events` satırları silinir, `players.rating` `before_rating` değerine çekilir, yeni kazanan için `applyRating` tekrar çalışır. Üst maç bitmişse faz 06 zaten düzeltmeyi reddeder; puan da değişmez.
- [ ] Herkese açık puan komutu yoktur. Tek yazan yol sonuç transaction’ıdır.
- [ ] Denetim `puan.guncellendi` maç kimliği ve iki yeni puan.

## Sıralama ve profil

- [ ] `/siralama` ilk 10. Sayfa butonu. Satır: sıra, osu! adı, puan.
- [ ] `/profil` kartına puan eklenir. Son 5 `rating_events` tek alanda, `önce → sonra`.
- [ ] Sıralama sorgusu olay tablosunu baştan toplamaz; `players.rating` okunur.

## Demo

- [ ] Eşit iki oyuncu oynar. Kazanan 1016, kaybeden 984. Bye alan oyuncu 1000 kalır.
- [ ] Organizatör sonucu düzeltince puanlar yeni kazanana geçer, eski fark kaybolur.
