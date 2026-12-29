# Faz 8 — Mappool'lar ve osu! Lobisi (IRC) ✅ (kod + testler; gerçek bot hesabıyla deneme bekleniyor)

**Hedef:** Eşleşen oyuncular için Lumia'nın osu! içinde **multiplayer lobisi açması**, oyuncuları davet etmesi, ELO'ya yakın mappool'ları oylatması ve roll ile ilk seçimi belirlemesi.
**Ön koşullar:** Faz 7.

## Tasarım Kararları

- Lumia osu!'ya **ayrı bir bot osu! hesabıyla** bağlanır (`irc.ppy.sh:6667`). Kullanıcı adı ve IRC şifresi yalnızca ortam değişkeninden okunur: `OSU_IRC_USERNAME`, `OSU_IRC_PASSWORD`.
- **Yeni paket yok:** RomAI'nin kullandığı `bancho.js` GPL-3.0 lisanslıdır ve projeye bağımlılık ekler. osu! IRC protokolü basit olduğu için küçük bir istemci Node'un yerleşik `node:net` modülüyle yazılır.
- Tüm lobi mantığı **saf durum makinesi** olarak yazılır; IRC bağlantısı bir arayüzün (`LobbyTransport`) arkasındadır. Testlerde sahte bir lobi kullanılır, gerçek osu! gerekmez.
- Normal osu! hesapları aynı anda sınırlı sayıda lobi açabilir ve mesaj hızı sınırlıdır; bot buna göre kuyruklar (eşzamanlı lobi sınırı ayarlanabilir).

## Görevler (TODO)

### Faz 7 açığı (ilk görev)
- [x] `/mac iptal`: iki takım da onaylarsa maç iptal (ELO değişmez); 24 saatte sonuçlanmayan maç otomatik iptal (10 dk'da bir tarama, duyuru kanalına bildirim)

### osu! IRC istemcisi
> `OSU_IRC_USERNAME` / `OSU_IRC_PASSWORD` isteğe bağlı: ikisi de boşsa lobi kapalı (maçlar `/mac sonuc`), yalnızca biri doluysa bot açılmaz. `OSU_IRC_MAX_LOBBIES` (1–20, varsayılan 4). Varsayılan hız sınırı 5 sn'de 4 mesaj.
- [x] `services/osuIrc.js`: bağlan (`PASS`/`NICK`/`USER`), `PING`/`PONG`, kopunca artan beklemeyle yeniden bağlan, mesaj hız sınırı (gönderim kuyruğu)
- [x] `services/banchoParser.js` (saf): BanchoBot mesajlarını olaylara çevirir — lobi açıldı (`Created the tournament match …/mp/ID`), oyuncu katıldı/ayrıldı (slot), herkes hazır, `X rolls N point(s)`, map bitti, `X finished playing (Score: N, PASSED/FAILED)` + testler (gerçek mesaj örnekleriyle)
- [x] Bağlantı yoksa veya şifre yanlışsa: bot Discord tarafında çalışmaya devam eder, eşleşmeler "lobi açılamadı, `/mac sonuc` ile bildirin" yedeğine düşer

### Mappool yönetimi
- [x] Migration `003`: `map_pools` (guild_id, ad, ELO) ve `map_pool_maps` (slot: NM1…, HD1…, HR1…, DT1…, FM1…, TB; beatmap ID, map adı/yıldız önbelleği); `ranked_matches`'e lobi ID, havuz, roll, ilk seçim, sonuç türü (skor/hükmen)
- [x] `/havuz ekle` ("Sunucuyu Yönet"): ad, ELO, NM/HD/HR/DT/FM map ID'leri, TB; ID'ler osu! API'den tek istekte doğrulanır (var mı, osu!standard mı). *Modal yerine komut seçenekleri: Discord modalı en fazla 5 alan alır.*
- [x] `/havuz liste [sayfa]`, `/havuz goster <havuz>` (slotlar, map adları, yıldız), `/havuz sil <havuz>` (onaylı)
- [x] `nearestPools(elo, n)` (saf): maç ELO'suna en yakın havuzlar + test

### Lobi akışı
- [x] Eşleşmede lobi aç: `!mp make Lumia: A vs B`, `!mp set` (1v1 HeadToHead, 2v2 TeamVs; ScoreV2), `!mp invite`, 2v2'de takım renkleri; Discord'a lobi bağlantısı
- [x] Katılma süresi (3 dk): gelmeyen taraf hükmen kaybeder; iki taraf da gelmezse maç iptal (ELO değişmez); `!mp close`
- [x] Havuz oylaması: en yakın **6** havuz lobiye yazılır (`POOL_CHOICES`); iki kaptan numara yazar — **aynıysa o havuz, farklıysa ikisinden biri rastgele**; süre dolarsa seçen tek kaptanın havuzu, kimse seçmezse rastgele
- [x] Roll: kaptanlar lobide `!roll` yazar (BanchoBot sonucu okunur); eşitlikte tekrar; süre dolarsa bot adına rastgele; yüksek atan ilk seçimi yapar
- [x] Discord'da canlı maç mesajı: havuz, roll sonuçları, lobi bağlantısı
- [x] Eşzamanlı lobi sınırı `OSU_IRC_MAX_LOBBIES` (varsayılan 4): fazlası "Sırada" gösterilir, yer açılınca lobisi açılır

> Uygulama: `services/lobbyMachine.js` (saf durum makinesi), `services/banchoTransport.js` (`LobbyTransport`, testte `tests/helpers/fakeLobby.js`), `services/lobbyManager.js` (zamanlayıcı, DB, sıra), `lib/lobbyEmbeds.js` + `createLobbyPublisher`. Bağlantı lobi sürerken koparsa olaylar kaçırılabileceği için **hükmen/iptal verilmez**, maç yedek yola (`/mac sonuc`) düşer. Roll hilesine karşı yalnızca kaptanın kendi `!roll` (1–100) isteğinin sonucu sayılır. Ban/pick ve otomatik skor Faz 9.

## 4 İlke Kontrolü

- **Güvenlik:** IRC şifresi yalnızca ortam değişkeninde; loglara yazılmaz. Lobide yalnızca maçtaki oyuncuların (osu! adı bağlı hesapla eşleşen) komutları dikkate alınır; başkasının yazdığı numara/komut yok sayılır. `/havuz` komutları yalnızca "Sunucuyu Yönet".
- **Performans:** IRC mesajları hız sınırıyla gönderilir (osu! sınırını aşıp atılmamak için); tek bağlantı tüm lobileri taşır; havuz arama tek sorgu.
- **UX:** Lobi mesajları kısa ve sıralı ("Havuz seçin: 1, 2, 3 …"); Discord'daki maç mesajı her adımda güncellenir; bağlantı kopukluğunda oyuncuya ne yapacağı söylenir.
- **Arayüz Tasarımı:** Maç embed'inde iki taraf iki sütunda, havuz adı ve ELO'su, roll sonuçları 🎲; lobi bağlantısı Link butonu.

## Kabul Kriterleri

- [ ] İki oyuncu eşleşince Lumia osu!'da lobi açıp ikisini davet ediyor (gerçek bot hesabıyla elle test)
- [x] Havuz oylaması kuralı (aynı → o, farklı → rastgele) ve roll testlerle doğrulanıyor
- [x] IRC bağlantısı yokken bot çökmeden yedek sonuç yoluna düşüyor
