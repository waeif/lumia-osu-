# Kullanıcı Senaryoları

> Faz 1 çıktısı. Her senaryo **en fazla 2–3 adımda** tamamlanır (UX ilkesi). Komutların ayrıntısı → [komutlar.md](komutlar.md), kimin ne yapabileceği → [yetki-matrisi.md](yetki-matrisi.md).

## Roller

| Rol | Tanım |
|---|---|
| **Oyuncu** | Sunucudaki herhangi bir üye. osu! hesabını bağlayınca turnuvalara katılabilir. |
| **Maç oyuncusu** | Belirli bir maçın iki oyuncusundan biri (bağlama göre oluşan rol). |
| **Turnuva yöneticisi** | Turnuvayı açan kişi. osu! hesabı bağlı herkes turnuva açabilir (organizatör rolü yoktur); turnuvasını yalnızca o ve sunucu yöneticileri yönetir. |
| **Sunucu yöneticisi** | Discord'da **Sunucuyu Yönet** (`ManageGuild`) iznine sahip üye. Ayarları yapar; her turnuvayı yönetebilir. |

---

## Sunucu Yöneticisi

### Y1 — Botu sunucuya kurma
1. Botu sunucuya ekler.
2. (Faz 7) `/ayarlar eslestirme-kanali kanal:#ranked`

**Sonuç:** Bot hazır; organizatör rolü seçmek gerekmez — osu! hesabını bağlayan herkes `/eslestir` ile maç arayabilir ve turnuva açabilir.
**Alternatif akış:** Turnuva duyurusu, komutun kullanıldığı kanala gönderilir.

---

## Oyuncu

### P1 — osu! hesabını bağlama (3 adım)
1. `/hesap bagla osu_kullanici:Mrekk` → Bot, oyuncunun profil sayfasını gösterir ve **tek kullanımlık bir kod** verir (ör. `LUMIA-7K2QX9`), yalnızca oyuncuya görünür.
2. Oyuncu kodu osu! profil ayarlarındaki **Konum (location)** alanına yazar.
3. Mesajdaki **✅ Doğrula** butonuna (veya `/hesap dogrula`) basar → Bot osu! API'den profili okur, kod eşleşirse hesap bağlanır.

**Sonuç:** "osu! hesabın bağlandı: **Mrekk** 🇦🇺 #1 — konum alanındaki kodu artık silebilirsin."
**Alternatif akışlar:**
- Kod 10 dakika içinde kullanılmazsa süresi dolar → "Kodun süresi doldu, `/hesap bagla` ile yeni kod al."
- Kod profilde bulunamazsa → "Kod profilinde görünmüyor. Konum alanına `LUMIA-7K2QX9` yazıp kaydettiğinden emin ol, sonra tekrar dene." (en fazla 5 deneme)
- osu! hesabı başka bir Discord hesabına bağlıysa → reddedilir.
- osu! kullanıcı adı bulunamazsa → hangi parametrenin hatalı olduğu söylenir.

### P2 — Turnuvaya katılma (1 adım)
1. Duyuru mesajındaki **⚔️ Katıl** butonuna basar (veya `/turnuva katil turnuva:…` — otomatik tamamlama).

**Sonuç:** "🏆 **Lumia Kış Kupası**'na katıldın (12/16)." Duyurudaki katılımcı sayısı güncellenir.
**Alternatif akışlar:**
- Hesap bağlı değil → "Bu turnuvaya katılmak için önce osu! hesabını bağlamalısın → `/hesap bagla`"
- Kontenjan dolu → buton **devre dışı** görünür ("Kontenjan dolu").
- Rank aralığı dışında → "Bu turnuva #1.000–#50.000 arası oyuncular için. Şu anki rankın: #72.410."
- Zaten katılmış → "Bu turnuvaya zaten kayıtlısın. Ayrılmak için 🚪 Ayrıl."

### P3 — Turnuvadan ayrılma (1–2 adım)
1. **🚪 Ayrıl** butonu veya `/turnuva ayril` → onay sorusu.
2. **✅ Onayla**.

**Kural:** Yalnızca turnuva başlamadan (`kayit_acik` / `kayit_kapali`) ayrılınabilir.

### P4 — Maç sonucunu bildirme (2 adım)
1. Maç bitince `/sonuc bildir mac:… kazanan:@oyuncu kazanan_skor:4 kaybeden_skor:2` (maç listesi otomatik tamamlamayla gelir, yalnızca oyuncunun kendi bekleyen maçları).
2. Rakip, kanaldaki mesajda **✅ Onayla** veya **⚠️ İtiraz et** butonuna basar.

**Sonuç (onay):** Maç `onaylandi` olur, kazanan bir sonraki tura geçer, ELO güncellenir, eşleşme ağacı mesajı güncellenir.
**Alternatif akışlar:**
- Rakip de ters sonuç bildirirse → otomatik olarak **itiraz** durumuna geçer ve turnuva yöneticisine bildirilir.
- Rakip **İtiraz et** derse → maç `itiraz` olur; turnuva yöneticisi çözer (O3).
- Skor geçersizse (BO7'de kazanan 4 almalı) → "Bu maç BO7: kazanan skoru 4, kaybeden skoru 0–3 olmalı."
- Kazanan, maçın iki oyuncusundan biri değilse → reddedilir.

### P5 — Profil, sıralama, geçmiş (1 adım)
- `/profil [kullanici]` → osu! avatarı, bayrak, rank, pp, sunucu ELO'su, galibiyet/mağlubiyet.
- `/siralama` → sunucunun ELO sıralaması, sayfa başına 10 oyuncu, ◀️ ▶️ butonları.
- `/gecmis [kullanici]` → son maçlar ve ELO değişimleri, sayfalı.

### P6 — osu! hesabını kaldırma (2 adım)
1. `/hesap kaldir` → "Bu işlem osu! bağlantını kaldırır. ELO geçmişin silinmez." açıklaması.
2. **✅ Onayla**.

**Kural:** Devam eden (`devam_ediyor`) bir turnuvada oyuncuysa kaldırılamaz. Başlamamış
(`kayit_acik`, `kayit_kapali`) turnuvalardaki kayıtları silinir; onay mesajı kaç kayıt silineceğini
önceden söyler ve ilgili duyurulardaki katılımcı sayısı güncellenir (Faz 5 kararı).

### P7 — Yeni kullanıcı
- `/yardim` → rolüne göre kullanabileceği komutlar.
- Hesap bağlamamış biri herhangi bir oyuncu komutunu ilk kez kullanırsa yanıtın sonunda: "İlk adım: `/hesap bagla` ile osu! hesabını bağla."

---

## Turnuva Yöneticisi (turnuvayı açan kişi)

### O1 — Turnuva oluşturma (2 adım)
1. `/turnuva olustur` → **modal form** açılır: Ad, Açıklama, Kontenjan, Maç formatı (BO), Rank aralığı (isteğe bağlı). Her alanda örnek yer tutucu metin.
2. **Gönder** → Kayıt kanalına duyuru embed'i: 🟢 Kayıt açık · ⚔️ Katıl / 🚪 Ayrıl / ℹ️ Bilgi butonları.

**Alternatif akış:** Hatalı alan varsa hangi alanın neden hatalı olduğu söylenir (ör. "Kontenjan 2 ile 64 arasında olmalı").

### O2 — Kaydı kapatıp turnuvayı başlatma (2 adım)
1. `/turnuva kayit-kapat turnuva:…` → durum 🟡 Kayıt kapalı; Katıl butonu devre dışı.
2. `/turnuva baslat turnuva:…` → onay butonu → eşleşme ağacı **bir kez** üretilir (sunucu ELO'suna göre seribaşı; eşitlikte osu! rank'ı), ilk tur eşleşmeleri ve BAY'lar kanala gönderilir; durum 🔵 Devam ediyor.

**Alternatif akışlar:**
- `kayit_acik` iken doğrudan `baslat` → aynı işlemde kayıt da kapatılır.
- 2'den az katılımcı → "Turnuvayı başlatmak için en az 2 katılımcı gerekli (şu an 1)."

### O3 — Sonucu onaylama / itirazı çözme / düzeltme (1–2 adım)
- `/sonuc onayla mac:…` → bildirilmiş veya itirazlı sonucu kabul eder.
- `/sonuc duzelt mac:… kazanan:… kazanan_skor:… kaybeden_skor:… sebep:…` → onay butonu → sonuç değişir, ELO geri alınıp yeniden hesaplanır, işlem `audit_log`'a yazılır.

**Kural:** Kazananın bir sonraki maçı zaten bildirilmiş/sonuçlanmışsa düzeltme reddedilir ("Önce sonraki tur maçını düzeltmelisin").

### O4 — Turnuvayı iptal etme (2 adım)
1. `/turnuva iptal turnuva:… sebep:…` → "Turnuva iptal edilecek. Oynanmış maçların ELO değişiklikleri korunur. Bu işlem geri alınamaz."
2. **🗑️ İptal et** (Danger) → durum 🔴 İptal, duyuru güncellenir.

### O5 — Turnuva bitişi (otomatik)
Final maçı onaylanınca turnuva ⚪ Tamamlandı olur ve kanala şampiyon duyurusu gönderilir.

---

## Zorunlu Kapsam Karşılama Tablosu (proje önerisi §5)

| # | Teslim için temel özellik | Senaryo(lar) |
|---|---|---|
| 1 | Bot gerçek Discord sunucusunda çalışıyor | Y1 |
| 2 | Oyuncu kaydı ve osu! hesap bağlama | P1, P6, P7 |
| 3 | Kalıcı veri saklama | Tüm senaryolar → [veri-modeli.md](veri-modeli.md) |
| 4 | Turnuva oluşturma ve katılımcı kaydı | O1, P2, P3 |
| 5 | Tek eleme eşleşmeleri | O2 |
| 6 | Maç sonucu kaydetme ve turnuvayı ilerletme | P4, O3, O5 |
| 7 | Temel ELO puanlama ve sıralama | P4, P5 → [tasarim-kararlari.md](tasarim-kararlari.md#2-elo-kurallari) |
| 8 | Yetkilendirme, hata yönetimi, temel testler | O1–O4 → [yetki-matrisi.md](yetki-matrisi.md) |
