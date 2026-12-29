# DEVAM — Kaldığımız Yer

**Tarih:** 29.12.2026 · **Faz:** 9 🟡 (ban/pick + otomatik sonuç kodlandı, 870 test; gerçek lobide deneme bekleniyor) · Dal: `claude/zealous-gates-si08nz`

## Son yapılanlar
- RomAI 1400–1500 havuzları (`npm run havuz-yukle -- data/havuzlar/romai-1400-1500.json`), başlangıç ELO 1450, oylamada 6 havuz
- Faz 9: lobide `ban`/`pick`, Lumia `!mp map/mods/start`, skor BanchoBot'tan, her map sonrası `a (1) - b (0)`, BO7 + TB, sonuç ve ELO otomatik
- `/mac sonuc` kaldırıldı; osu! bağlantısı/havuz yoksa `/eslestir` maç kurmaz; lobi açılamazsa, bağlantı koparsa veya bot yeniden başlarsa maç iptal

## Sıradaki adım
- `npm run deploy-commands` (`/mac sonuc` Discord'dan kalkar) → iki arkadaşla gerçek 1v1 (IRC hesabı lobiyi yönetir, oynamaz)
- Faz 9 kalanlar: yetki matrisi kontrolü, bekleme süreleri, `unhandledRejection`, entegrasyon testi, `docs/test-senaryolari.md`, `npm audit`
