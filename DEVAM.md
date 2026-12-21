# DEVAM — Kaldığımız Yer

**Tarih:** 21.12.2026 · **Faz:** 7 ✅ (kod + testler bitti, Discord denemesi bekleniyor) · Dal: `claude/zealous-gates-si08nz` · 707 test

## Tamamlananlar (Faz 7, her görev ayrı commit)
- Turnuva komutları kapalı: `TOURNAMENTS_ENABLED` (varsayılan false), komut dosyasında `feature = 'turnuva'`; kod/testler duruyor
- Migration `002`: mod bazlı `player_ratings`/`rating_history`, `ranked_matches`, `ranked_match_players`, `guild_settings.matchmaking_channel_id`
- `services/elo.js`, `services/matchmaking.js`, `services/queueService.js` (bellekte, 5 sn tarama), `services/rankedMatchService.js`
- Komutlar: `/eslestir`, `/kuyruk durum|ayril`, `/mac sonuc` (✅ Onayla / ⚠️ İtiraz et), `/siralama`, `/gecmis`, `/ayarlar eslestirme-kanali`; `/profil` mod bazlı ELO

## Notlar
- `npm run deploy-commands` şart: `/turnuva`, `/eslesmeler`, `/sonuc` Discord'dan kalkar, yeni 6 komut eklenir
- Bitmeyen maç için iptal/zaman aşımı yok (onaylanmayan maç oyuncuyu kilitler) → Faz 8–9'da lobi zaman aşımı ile çözülecek

## Sıradaki adım
- Discord'da dene: iki hesapla `/eslestir mod:1v1` → duyuru → `/mac sonuc 3-1` → Onayla → `/siralama`
- Faz 8 (mappool + osu! IRC lobisi) · Açık: zorunlu kapsamdaki turnuva maddeleri öğretmene sorulacak
