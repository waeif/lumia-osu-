# Faz 2 — Proje Altyapısı 🔄

**Hedef:** Discord sunucusuna bağlanan, slash komutlarına yanıt veren ve hataları güvenli yakalayan iskelet bot.
**Ön koşullar:** Faz 1.

## Görevler (TODO)

- [x] GitHub deposunu oluştur, `.gitignore` ve `.env.example` ekle
- [x] `npm init`, `"type": "module"`, TEKNOLOJILER.md'deki sürümleri **tam sürüm** olarak yükle
- [ ] ESLint + Prettier ayarları, `npm run lint` / `npm run format` betikleri
- [ ] Discord Developer Portal'da uygulama ve bot oluştur; yalnızca gereken izinleri ve intent'leri aç (`Guilds`)
- [ ] `src/index.js`: istemciyi başlat, `node --env-file=.env` ile çalıştır
- [ ] Ortam değişkeni doğrulayıcı: eksik değişken varsa bot açılmadan anlaşılır hata ver
- [ ] Komut yükleyici: `src/commands/` klasöründeki dosyaları otomatik kaydet
- [ ] Komut kayıt betiği `npm run deploy-commands` (geliştirmede sunucuya özel, yayında global)
- [ ] Merkezi etkileşim işleyici: her komut `try/catch` içinde, hata kullanıcıya kısa mesaj + günlüğe ayrıntı
- [ ] pino ile logger (`lib/logger.js`), gizli değerleri maskeleyen ayar
- [ ] İlk komut: `/ping` (gecikme süresini gösterir)
- [ ] Ortak embed oluşturucu (`lib/embeds.js`): `basari()`, `hata()`, `bilgi()`
- [ ] Test sunucusu oluştur ve botu davet et

## 4 İlke Kontrolü

- **Güvenlik:** `DISCORD_TOKEN` yalnızca `.env`'de; `.env` Git'te yok; bot davet bağlantısında Administrator izni **yok**, yalnızca gereken izinler var.
- **Performans:** Yalnızca gerekli Gateway intent'leri açık; komutlar başlangıçta bir kez yükleniyor.
- **UX:** Bilinmeyen hata durumunda bile kullanıcı "Bir şeyler ters gitti, tekrar dene" mesajı alıyor; bot sessiz kalmıyor.
- **Arayüz Tasarımı:** Ortak embed şablonu ve renk paleti tek dosyada.

## Kabul Kriterleri

- [ ] Bot test sunucusunda çevrimiçi ve `/ping`'e yanıt veriyor *(başarı ölçütü: botun bağlanması ve yanıt vermesi)*
- [ ] Bir komut içinde bilerek hata atıldığında bot çökmüyor
- [ ] Depo herkese açık, içinde hiçbir gizli anahtar yok
