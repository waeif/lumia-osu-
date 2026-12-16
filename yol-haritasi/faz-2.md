# Faz 2 — Proje Altyapısı ✅

**Hedef:** Discord sunucusuna bağlanan, slash komutlarına yanıt veren ve hataları güvenli yakalayan iskelet bot.
**Ön koşullar:** Faz 1.

## Görevler (TODO)

- [x] GitHub deposunu oluştur, `.gitignore` ve `.env.example` ekle
- [x] `npm init`, `"type": "module"`, TEKNOLOJILER.md'deki sürümleri **tam sürüm** olarak yükle
- [x] ESLint + Prettier ayarları, `npm run lint` / `npm run format` betikleri
- [x] Discord Developer Portal'da uygulama ve bot oluştur; yalnızca gereken izinleri ve intent'leri aç (`Guilds`)
- [x] `src/index.js`: istemciyi başlat, `node --env-file=.env` ile çalıştır
- [x] Ortam değişkeni doğrulayıcı: eksik değişken varsa bot açılmadan anlaşılır hata ver
- [x] Komut yükleyici: `src/commands/` klasöründeki dosyaları otomatik kaydet
- [x] Komut kayıt betiği `npm run deploy-commands` (geliştirmede sunucuya özel, yayında global)
- [x] Merkezi etkileşim işleyici: her komut `try/catch` içinde, hata kullanıcıya kısa mesaj + günlüğe ayrıntı
- [x] pino ile logger (`lib/logger.js`), gizli değerleri maskeleyen ayar
- [x] İlk komut: `/ping` (gecikme süresini gösterir)
- [x] Ortak embed oluşturucu (`lib/embeds.js`): `successEmbed()`, `errorEmbed()`, `infoEmbed()`, `warningEmbed()` (adlar `docs/tasarim-kararlari.md` ile aynı)
- [x] Test sunucusu oluştur ve botu davet et

## 4 İlke Kontrolü

- **Güvenlik:** `DISCORD_TOKEN` yalnızca `.env`'de; `.env` Git'te yok; bot davet bağlantısında Administrator izni **yok**, yalnızca gereken izinler var.
- **Performans:** Yalnızca gerekli Gateway intent'leri açık; komutlar başlangıçta bir kez yükleniyor.
- **UX:** Bilinmeyen hata durumunda bile kullanıcı "Bir şeyler ters gitti, tekrar dene" mesajı alıyor; bot sessiz kalmıyor.
- **Arayüz Tasarımı:** Ortak embed şablonu ve renk paleti tek dosyada.

## Kabul Kriterleri

- [x] Bot test sunucusunda çevrimiçi ve `/ping`'e yanıt veriyor *(başarı ölçütü: botun bağlanması ve yanıt vermesi)*
- [x] Bir komut içinde bilerek hata atıldığında bot çökmüyor *(birim testiyle doğrulandı: `tests/interactions/commandHandler.test.js`)*
- [x] Depo herkese açık, içinde hiçbir gizli anahtar yok
