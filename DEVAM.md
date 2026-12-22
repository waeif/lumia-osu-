# DEVAM — Kaldığımız Yer

**Tarih:** 22.12.2026 · **Faz:** 7 ✅ (kod + 707 test; Discord denemesi bekleniyor) · Faz 8 ⬜ (plan onaylı) · Dal: `claude/zealous-gates-si08nz`

## Faz 7 (özet) ve yarım kalanlar
- `/eslestir`, `/kuyruk`, `/mac sonuc`, `/siralama`, `/gecmis`, `/ayarlar eslestirme-kanali`; turnuva komutları `TOURNAMENTS_ENABLED` ile kapalı; migration `002`
- Öğrenci: `npm.cmd test` (Windows EPERM: botu kapat, OneDrive dışına taşı) → `npm.cmd run deploy-commands` → iki hesapla `/eslestir` → `/mac sonuc` → Onayla; son kabul kutusu işaretlenecek

## Faz 8 planı (onaylı, sırayla; her görev ayrı commit + test)
0. Faz 7 açığı: onaylanmayan maç oyuncuyu kilitliyor → `/mac iptal` (iki takım onaylar, ELO değişmez) + 24 sa'te sonuçlanmayan maç otomatik iptal
1. `services/osuIrc.js` (`node:net`, paket yok; PING/PONG, yeniden bağlanma, hız sınırı, sahte soket testi) + `services/banchoParser.js` (saf). `OSU_IRC_USERNAME/PASSWORD` isteğe bağlı: ikisi boş → lobi kapalı, `/mac sonuc` yedeği; biri boş → açılış hatası
2. Migration `003`: `map_pools`, `map_pool_maps` (NM/HD/HR/DT/FM/TB); `ranked_matches`'e lobi ID, havuz, roll, hükmen türü · `/havuz ekle|liste|goster|sil` (Sunucuyu Yönet, osu! API doğrulama) · `nearestPools` saf
3. Lobi: saf durum makinesi + `LobbyTransport`; `!mp make/set/invite`, 3 dk katılma (gelmeyen hükmen kaybeder, ikisi de gelmezse iptal), oylama (aynı → o, farklı → rastgele), roll, canlı Discord mesajı, `OSU_IRC_MAX_LOBBIES`=4

**Sıradaki adım:** Faz 8 görev 0 · Kabul testi için ayrı bir osu! bot hesabı + IRC şifresi (yalnızca `.env`) · Ban/pick ve otomatik skor Faz 9 · Açık: turnuva maddeleri öğretmene sorulacak
