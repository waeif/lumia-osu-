# Faz 10 — Barındırma, Kurulum ve Sunum 🔄 (kod ve belgeler hazır; sunucu, canlı demo ve yayın öğrencide)

**Hedef:** Botu gerçek bir Discord sunucusunda sürekli çalışır hâle getirmek, belgelemek ve sunmak.
**Ön koşullar:** Faz 9.

## Görevler (TODO)

- [ ] Barındırma ortamına karar ver — seçenekler ve öneri: `docs/kurulum-sunucu.md`
- [ ] Sunucuya Node.js 26 LTS kur, depoyu çek, `npm ci --omit=dev`
- [ ] `.env` dosyasını sunucuda oluştur (izin: yalnızca sahibi okuyabilir, `chmod 600`); osu! bot hesabının `OSU_IRC_USERNAME` / `OSU_IRC_PASSWORD` değerleri dahil
- [x] pm2 ayarı: `ecosystem.config.cjs` (çökmede yeniden başlatma yerelde pm2 7.1.4 ile denendi)
- [ ] Sunucuda pm2 ile başlat, sunucu açılışında otomatik başlama (`pm2 startup`)
- [x] `npm run backup` son 7 yedeği saklar
- [ ] Sunucuda cron ile günlük yedek (satır hazır: `docs/kurulum-sunucu.md`)
- [ ] Global slash komutlarını kaydet, botu gerçek kulüp/topluluk sunucusuna davet et
- [x] README.md: proje tanımı, kurulum, `.env` değişkenleri, osu!/Discord uygulaması ve osu! bot hesabı (IRC şifresi) oluşturma, komut listesi, anahtar yenileme
- [ ] README'ye ekran görüntüleri (eşleşme duyurusu, lobi, `/siralama`)
- [x] Kullanım kılavuzu: `docs/kullanim-kilavuzu.md` (sabitlenecek mesaj dahil)
- [ ] Demo: en az 2 gerçek oyuncuyla kuyruktan lobiye tam bir 1v1 maç + en az 4 oyuncuyla kısa bir turnuva
- [x] Sunum planı `docs/sunum.md`: problem → çözüm → canlı demo → mimari → test sonuçları → AI kullanım süreci
- [x] Release notları taslağı: `docs/surum-notlari.md`
- [ ] `v1.0.0` etiketi ve GitHub Release (canlı demo sonrası)

## 4 İlke Kontrolü

- **Güvenlik:** Sunucuda SSH anahtarla giriş, parola ile giriş kapalı; bot kullanıcısı root değil; `.env` dosya izinleri kısıtlı; token sızarsa yenileme adımları README'de.
- **Performans:** Bot RAM/CPU kullanımı ve IRC bağlantısının sürekliliği pm2/loglarla izleniyor; yanıt süresi gerçek sunucuda ölçülüyor (hedef < 1 sn, osu! API çağrısı olan komutlarda < 3 sn).
- **UX:** Yeni kullanıcı için `/yardim` komutu ve sabitlenmiş "nasıl kullanılır" mesajı.
- **Arayüz Tasarımı:** Bot profil resmi, açıklaması ve durum mesajı ("/eslestir | osu! ranked") ayarlı.

## Kabul Kriterleri

- [ ] Bot bilgisayar kapalıyken de gerçek sunucuda çalışıyor
- [ ] Proje önerisi §10'daki 10 başarı ölçütünün tamamı canlı demoda gösteriliyor
- [ ] README'yi izleyen biri botu sıfırdan kurabiliyor
