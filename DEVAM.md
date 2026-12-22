# DEVAM — Kaldığımız Yer

**Tarih:** 22.12.2026 · **Faz:** 8 ✅ (kod + 848 test; Discord ve gerçek osu! bot hesabıyla deneme bekleniyor) · Dal: `claude/zealous-gates-si08nz`

## Tamamlananlar (Faz 8, her görev ayrı commit)
- 0: `/mac iptal` (iki takım onayı, 5 dk; ELO değişmez) + 24 sa'te sonuçlanmayan maç otomatik iptal (10 dk'lık tarama, kanala duyuru)
- 1: `osuIrc.js` (`node:net`; PING/PONG, 1→60 sn yeniden bağlanma, 5 sn'de 4 mesaj, şifre loglanmaz) + `banchoParser.js`; `OSU_IRC_*` isteğe bağlı
- 2: Migration `003` · `/havuz ekle|liste|goster|sil` (Sunucuyu Yönet, toplu osu! API doğrulaması; modal yerine seçenek: modal en fazla 5 alan) · `nearestPools`
- 3: `lobbyMachine` (saf) + `LobbyTransport` + `lobbyManager`: lobi, 3 dk katılma (hükmen/iptal), oylama, roll, canlı mesaj, `OSU_IRC_MAX_LOBBIES`=4; bağlantı koparsa hükmen yok, `/mac sonuc` yedeği

## Sıradaki adım
- `npm run deploy-commands` (`/mac iptal`, `/havuz` eklenir) → `/havuz ekle` → iki hesapla `/eslestir` → lobi → oylama → `!roll` → `/mac sonuc`
- Ayrı osu! bot hesabı + IRC şifresi yalnızca `.env`; Faz 8 ilk kabul kutusu elle işaretlenecek · Faz 9: ban/pick, otomatik skor
