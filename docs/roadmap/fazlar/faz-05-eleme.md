# Faz 05 — Tek eleme

- **Amaç:** Kayıt kapanınca katılımcılardan tek eleme ağacı kurulur. Bye doğru ilerler. Ağaç Discord’da sayfalanır.
- **Bağımlılık:** Faz 04 (`tournaments`, `entries`, durum `kayit_kapali`).
- **Bu fazda yok:** Skor girme, ELO, çift eleme, PP’ye göre seri başı, takım.
- **Bitti sayılma:** 2, 3, 4, 5 ve 8 oyunculuk testler geçer. Bye maçı otomatik biter ve kazananı bir üst tura yazar. İlk gerçek sonuç yazılmadan ağaç bir kez kurulur. `/agac` sayfaları karışmaz.

## Hazır yüzey

- Kayıt durumu faz 04’te. Bu faz `kayit_kapali` ve en az 2 kayıt arar.
- Kart yardımcısı `src/ui/embed.js`. Sayfa butonu ikincil stil.

## Tablo

- [ ] `004_matches.sql`: `matches(id INTEGER PRIMARY KEY, tournament_id INTEGER NOT NULL, round INTEGER NOT NULL, slot INTEGER NOT NULL, player_a TEXT, player_b TEXT, winner_id TEXT, status TEXT NOT NULL, UNIQUE(tournament_id, round, slot), FOREIGN KEY(tournament_id) REFERENCES tournaments(id))`.
- [ ] `status`: `bekliyor`, `bye`, `bitti`.
- [ ] `tournaments.bracket_seed TEXT`. Kurulumda yazılır. Aynı tohum aynı dizilimi verir.

## Üretim

- [ ] `src/bracket.js` saf fonksiyon: oyuncu kimliği listesi ve tohum girer, tur ve slot listesi çıkar. Veritabanı import etmez.
- [ ] Dizilim: tohumla karıştırılmış kayıt sırası. PP sırası yok.
- [ ] Sonraki tur sayısı ikiye yuvarlanır. Eksik yer bye.
- [ ] Bye: tek oyuncu `winner_id` olur, `status=bye`. Rakip beklenmez.
- [ ] İki oyuncu da doluysa `status=bekliyor`, `winner_id` boş.
- [ ] Üst tur slotu, alttaki iki maçın kazananı belli olunca doldurulur. Bu fazda kazanan yalnızca bye’dan gelir. İnsan sonucu faz 06’dadır.
- [ ] `/turnuva baslat` organizatör. Transaction: maçları yaz, durum `devam`, denetim `turnuva.basladi`. Zaten `devam` ise ikinci ağaç yazılmaz.
- [ ] 2’den az kayıtta başlatma reddedilir, durum değişmez.

## Test

- [ ] `node --test` `src/bracket.js`: 2 oyuncu tek maç; 3 oyuncu bir bye; 4 oyuncu bye’sız iki yarı final; 5 ve 8 oyuncu tur sayıları doğru; aynı tohum aynı slot; bye kazananı üst slota yazılmış.

## Gösterim

- [ ] `/agac` o anki turu basar. Bir sayfada en fazla 8 maç. Önceki ve sonraki butonları `round` taşır.
- [ ] Satır: slot, iki osu! adı veya “bye”, durum.
- [ ] Uzun ad kesilir, kimlik alt satırda kalır.

## Demo

- [ ] 3 kayıtlı turnuva başlar. Bye alan oyuncu üst turda görünür. Diğer maç `bekliyor` kalır.
