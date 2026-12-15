# Faz 1 — Analiz ve Tasarım ✅

**Hedef:** Kod yazmaya başlamadan önce komutları, veri modelini, turnuva durumlarını ve yetki kurallarını netleştirmek.
**Ön koşullar:** Onaylanmış proje önerisi.

## Görevler (TODO)

- [x] Kullanıcı senaryolarını yaz (oyuncu, organizatör, sunucu yöneticisi) → `docs/senaryolar.md`
- [x] Slash komut listesini ve parametrelerini belirle → `docs/komutlar.md`

  | Komut | Kim kullanır |
  |---|---|
  | `/hesap bagla`, `/hesap dogrula`, `/hesap kaldir` | Herkes |
  | `/profil [kullanici]` | Herkes |
  | `/turnuva olustur`, `/turnuva kayit-kapat`, `/turnuva baslat`, `/turnuva iptal` | Organizatör |
  | `/turnuva katil`, `/turnuva ayril`, `/turnuva bilgi`, `/turnuva katilimcilar` | Herkes |
  | `/eslesmeler [turnuva]` | Herkes |
  | `/sonuc bildir` | Maç oyuncuları, Organizatör |
  | `/sonuc onayla`, `/sonuc duzelt` | Organizatör |
  | `/siralama`, `/gecmis [kullanici]` | Herkes |
  | `/yardim` *(Faz 1'de eklendi)* | Herkes |
  | `/ayarlar organizator-rolu`, `/ayarlar kayit-kanali` | Sunucu yöneticisi |

- [x] Veri modelini (ER diyagramı) çiz: `players`, `guild_settings`, `tournaments`, `tournament_participants`, `matches`, `match_reports`, `rating_history`, `audit_log`
- [x] Turnuva durum makinesini tanımla: `kayit_acik → kayit_kapali → devam_ediyor → tamamlandi` (+ `iptal`)
- [x] Maç durum makinesini tanımla: `bekliyor → bildirildi → onaylandi` (+ `itiraz`, `duzeltildi`, `bay`)
- [x] osu! hesap doğrulama yöntemine karar ver (öneri: bot geçici bir kod verir, oyuncu kodu osu! profilinin "konum" alanına yazar, bot osu! API'den okuyarak doğrular)
- [x] ELO kurallarını yaz: başlangıç puanı, K katsayısı, bay maçlarının puanı etkilememesi
- [x] Yetki matrisini çıkar (komut × rol)
- [x] Klasör yapısını belirle:

  ```
  src/
    commands/      # her slash komut bir dosya
    interactions/  # buton, menü, modal işleyicileri
    services/      # iş kuralları (turnuva, eşleşme, elo, osu)
    db/            # bağlantı, migration'lar, repository'ler
    lib/           # yardımcılar: embed, hata, yetki, logger
  tests/
  ```

## 4 İlke Kontrolü

- **Güvenlik:** Yetki matrisi her yönetim komutunu kapsıyor; hesap bağlamada sahiplik doğrulaması tasarlandı (başkasının osu! hesabını bağlamak engelleniyor).
- **Performans:** Sık sorgulanacak alanlar (Discord ID, turnuva durumu) indeks adayı olarak işaretlendi.
- **UX:** Komut adları Türkçe, kısa ve tahmin edilebilir; her senaryo en fazla 2–3 adımda tamamlanıyor.
- **Arayüz Tasarımı:** Embed renk ve şablonları (başarı / hata / bilgi / turnuva) taslak olarak belirlendi.

## Kabul Kriterleri

- [ ] `docs/` altındaki 4 belge (senaryolar, komutlar, veri modeli, yetki matrisi) GitHub'da
- [x] Belgeler proje önerisindeki tüm "teslim için temel özellikler"i kapsıyor
