# Faz 06 — Maç sonucu

- **Amaç:** Gerçek maçın kazananı iki tarafın uyuşan bildirimi veya organizatör onayı ile kaydolur. Ağaç bir üst tura geçer. Düzeltme organizatördendir ve iz bırakır.
- **Bağımlılık:** Faz 05 (`matches`, durum `devam`).
- **Bu fazda yok:** ELO hesabı, itiraz bileti, sohbet kanalları, mappool skoru, osu! maçının otomatik okunması.
- **Bitti sayılma:** Katılımcı olmayan sonuç yazamaz. İki taraf aynı kazananı bildirirse maç bir kez biter. Çelişen bildirim organizatör olmadan bitmez. Bye maça sonuç girilmez. Üst tur, her iki alt maç bitince dolar. Organizatör düzeltmesi eski kazananı değiştirir ve denetim yazar. Çift tıklama ikinci kez ilerletmez.

## Hazır yüzey

- Maç satırı faz 05 şeması. Bu faz `reports` tablosunu ekler.
- Puan bu fazda yoktur. Biten maçta çağrılacak yer: `winner_id` dolu ve `status=bitti`. Faz 07 oraya bağlanır; bu faz puan sütunu açmaz.
- Butonlar: birincil onay, yıkıcı “bunu düzelt” yalnızca organizatör kartında.

## Tablo

- [ ] `005_reports.sql`: `reports(match_id INTEGER NOT NULL, reporter_discord_id TEXT NOT NULL, winner_id TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(match_id, reporter_discord_id), FOREIGN KEY(match_id) REFERENCES matches(id))`.
- [ ] İndeks: `reports(match_id)`.

## Bildirim

- [ ] `/sonuc mac: kazanan:` veya maç kartındaki buton.
- [ ] Bildiren, `player_a` / `player_b` discord kimliği veya organizatör rolü. Başkası reddedilir. Denetim `sonuc.red`.
- [ ] Maç `bekliyor` değilse (bye veya bitti) yeni bildirim yok.
- [ ] `kazanan` o maçın iki oyuncusundan biri. Üçüncü isim reddedilir.
- [ ] Aynı kişinin ikinci bildirimi satırı günceller, tur ilerletmez.
- [ ] İki farklı katılımcı aynı `winner_id` yazdıysa transaction içinde maç `bitti` olur.
- [ ] İki bildirim çelişirse maç `bekliyor` kalır. Kart “organizatör onayı gerekli” der.
- [ ] Organizatör tek başına bitirebilir. Denetim `sonuc.onay`.

## İlerletme

- [ ] `src/advance.js` saf fonksiyon: biten maçın kazananını üst slota yazar. Üst slottaki diğer çocuk bitmediyse rakip boş kalır.
- [ ] Her iki çocuk `bitti` veya `bye` ise üst maç `bekliyor` olur.
- [ ] Final `bitti` ise turnuva `tamamlandi`. Denetim `turnuva.bitti`.
- [ ] İşlem yinelenirse `winner_id` aynı kalır, ikinci üst satır açılmaz.
- [ ] `node --test`: uyuşma, çelişki, bye’a yazma reddi, final, çift uygulama.

## Düzeltme

- [ ] `/sonuc duzelt mac: kazanan:` yalnızca organizatör. Maç `bitti` ise `winner_id` değişir.
- [ ] Üst turlarda eski kazananla dolu ve henüz kendi sonucu olmayan slotlar yeni kazanana çekilir. Üst maç çoktan bittiyse düzeltme reddedilir; önce üstten geri alınır (aynı komut, üst maç kimliği).
- [ ] Denetim `sonuc.duzelt` eski ve yeni kazananı yazar.
- [ ] Kullanıcıya görünen metin kısa: kim kazandı, hangi tur.

## Demo

- [ ] İki oyuncu aynı kazananı seçer, üst turda adı görünür.
- [ ] Çelişkide organizatör kararı turu açar.
- [ ] Üçüncü bir kullanıcı butona basınca reddedilir.
