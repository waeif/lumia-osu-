# DEVAM — Kaldığımız Yer

**Tarih:** 29.12.2026 · **Faz:** 9 🟡 (oyun testi sonrası istekler kodlandı, 881 test) → sırada Faz 10 · **Güncel dal:** `claude/friendly-tesla-i7hbnn` (Faz 5–9 burada; PR #4'teki `claude/zealous-gates-si08nz` bunun içinde, `main` Faz 4'te kaldı)

## Son yapılanlar
- Lobi: havuz listesi alt alta, kısa ban/pick satırı (yalnızca map kodu yazılır), otomatik roll, `MAÇ PUANI` / `TB HYPE!`
- Map oynanırken çıkan hemen hükmen kaybeder; diğer aşamalarda 3 dk ve her çıkışta uyarı
- Lobiler BanchoBot onayıyla kapatılır; bot kapanınca/açılınca açık kalanlar temizlenir
- ELO K = 40 herkes için (eşit puanda ±20); `/yardim` eklendi, `/ping` kaldırıldı

## Sıradaki adım
- Gerçek lobide denenmeyenler: lobi kapanması, map ortasında çıkış, `MAÇ PUANI` / `TB HYPE!`
- Faz 9 kalanlar (`faz-9.md`): yetki matrisi kontrolü, bekleme süreleri, `uncaughtException`, entegrasyon testi, `docs/test-senaryolari.md`, `npm audit`
- Sonra Faz 10 — `yol-haritasi/faz-10.md`
