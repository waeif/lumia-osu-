# Faz 01 — İskelet

- **Amaç:** Bot tek bir Discord sunucusunda açılır. Gizli sızmaz. Yetkisiz yönetim komutu reddedilir. Hatalı kullanım süreci düşürmez.
- **Bağımlılık:** Yok.
- **Bu fazda yok:** Veritabanı, osu! çağrısı, turnuva, eşleşme, puan, web.
- **Bitti sayılma:** `/ping` yanıt verir. Eksik ortam değişkeninde süreç kod 1 ile çıkar ve token yazdırmaz. Organizatör rolü olmayan `/durum` çağrısı yalnızca çağırana görünür şekilde reddedilir. Günlükte token geçmez. Komutlar tek sunucuya kaydolur.

İlkeler [00-indeks.md](../00-indeks.md). Sürümler [02-teknolojiler.md](../02-teknolojiler.md).

## Proje

- [ ] `package.json` özeti teknolojiler sayfasındaki gibi, şapkasız sürümler, `"type": "module"`.
- [ ] `npm install`. `package-lock.json` commitlenir.
- [ ] `eslint.config.js`, `@eslint/js` recommended. `npm run lint` script’i.
- [ ] Klasör: `src/index.js`, `src/config.js`, `src/log.js`, `src/permissions.js`, `src/errors.js`, `src/ui/embed.js`, `src/commands/`.

## Gizliler

- [ ] `.env.example` anahtarları boş değerle: `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID`, `ORGANIZER_ROLE_ID`.
- [ ] `.env` commitlenmez. Mevcut `.gitignore` bunu zaten dışlar.
- [ ] `src/config.js` bu dört alanı zod ile okur. Eksik veya boşsa mesaj alan adını söyler, değerini söylemez, `process.exit(1)`.
- [ ] Bot daveti `bot` + `applications.commands`. İstenen yetki: mesaj gönderme, embed, uygulama komutları. Yönetici yetkisi istenmez.

## Günlük ve süreç

- [ ] pino. Redact: `token`, `authorization`, `client_secret`, `access_token`.
- [ ] `unhandledRejection` ve `uncaughtException` loglanır; token redact’ten geçer.
- [ ] `SIGINT` süreci temiz kapatır.

## Komut kapısı

- [ ] İstemci intent’i yalnızca `Guilds`. Message Content intent’i yok.
- [ ] Slash komutları `applicationGuildCommands` ile `DISCORD_GUILD_ID` üzerine yazılır. Global kayıt yok.
- [ ] `/ping` herkese. Kısa Türkçe yanıt.
- [ ] `/durum` yalnızca `ORGANIZER_ROLE_ID`. Rol yoksa komut çalışmaz.
- [ ] `src/permissions.js` etkileşim üyesinin rolüne bakar. Üye yoksa reddeder.
- [ ] `node --test`: rol var, rol yok, üye yok. Üç durum.

## Hata

- [ ] Komut gövdesi fırlatırsa süreç ayakta kalır.
- [ ] Çağırana görünen Türkçe metin: ne olduğu ve ne yapacağı. Ham yığın izi kullanıcıya gitmez.
- [ ] Bilinmeyen komut aynı kapıdan döner.

## Arayüz sözleşmesi

Bu sözleşmenin tek yeri burasıdır. Sonraki fazlar renk seçmez; `src/ui/embed.js` çağırır.

- [ ] Renkler: bilgi `#5865F2`, başarı `#57F287`, uyarı `#FEE75C`, hata `#ED4245`.
- [ ] Başlık tek satır. Açıklama en fazla 300 karakter. Alan en fazla 6.
- [ ] Altbilgi `Lumia` ve kısa bağlam. Zaman damgası açık.
- [ ] Buton en fazla 4. Sıra: birincil, ikincil, yıkıcı en sonda.
- [ ] Hata ve kişisel sonuç yalnızca çağırana. Sunucuya düşen duyuru kalıcıdır.
- [ ] Üç saniyeyi aşabilecek işte önce `deferReply`, sonra düzenle. Bu fazda dış çağrı yoktur; yardımcı hazır olur.

## Demo

- [ ] Gerçek sunucuda `/ping`.
- [ ] Organizatör olmayan hesapla `/durum` reddi.
- [ ] Boş token ile süreç çıkışı ve temiz log.
