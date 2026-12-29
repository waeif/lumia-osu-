# DEVAM — Kaldığımız Yer

**Tarih:** 29.12.2026 · **Faz:** 9 🟡 (oyun testi yapıldı, istenen değişiklikler kodlandı; gerçek lobide yeniden deneme bekleniyor) · Dal: `claude/friendly-tesla-i7hbnn` (`claude/zealous-gates-si08nz` üstüne)

## Son yapılanlar
- Lobi: havuz listesi alt alta, ban/pick seçenekleri tek mesajda, roll'u Lumia atar, ban/pick'te yalnızca map kodu (`NM1`)
- Lobiden her çıkışta hükmen uyarısı (katılma aşaması ve ikinci çıkan dahil); her oyuncunun 3 dakikası ayrı
- ELO: K = 40 herkes için (eşit puanda ±20, 100 farkta ±14 / ±26); `docs/puanlama.md`
- `/yardim` eklendi, `/ping` kaldırıldı

## Sıradaki adım
- `npm run deploy-commands` → botu yeniden başlat → gerçek lobide dene (çıkıp girme dahil)
- Faz 9 kalanlar: yetki matrisi kontrolü, bekleme süreleri, `unhandledRejection`, entegrasyon testi, `docs/test-senaryolari.md`, `npm audit`
