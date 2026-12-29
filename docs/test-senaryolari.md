# Test Senaryoları ve Güvenlik Taraması

`npm test` tüm otomatik testleri çalıştırır. Bu belge, elle yapılacak denemeleri ve taramanın sonucunu içerir.

## 1. On başarı ölçütü

"Otomatik test" sütunu kodun doğru çalıştığını gösterir. **Elle** sütunu gerçek Discord ve osu! ile denenince işaretlenir.

| # | Ölçüt | Otomatik test | Elle nasıl denenir | Elle |
|---|---|---|---|---|
| 1 | Bot sunucuya bağlanıyor, yanıt veriyor | `commands/yardim` | `/yardim` yaz | ✅ 16.12.2026 (o günkü `/ping` ile) |
| 2 | osu! hesabı bağlanıyor | `services/accountService`, `commands/hesap` | `/hesap bagla` → Konum'a kod → ✅ Doğrula | ✅ 16.12.2026 |
| 3 | Veriler kalıcı | `db/persistence` | Botu kapat-aç, `/profil` aynı mı | ⬜ |
| 4 | Yetkili kişi turnuva oluşturuyor | `commands/turnuva`, `services/tournamentService` | `/turnuva olustur` | ⬜ |
| 5 | Oyuncular turnuvaya katılıyor | `services/tournamentJoin` | ⚔️ Katıl | ⬜ |
| 6 | Eşleşmeler doğru oluşuyor | `services/bracket` | `/turnuva baslat`, `/eslesmeler` | ⬜ |
| 7 | Sonuç kaydediliyor, turnuva ilerliyor | `services/matchResultService`, `commands/sonuc` | `/sonuc bildir` → rakip ✅ Onayla | ⬜ |
| 8 | ELO güncelleniyor | `integration/fullMatch`, `services/elo` | Maçtan sonra `/siralama` | ⬜ |
| 9 | Yetkisiz kişi yönetim işlemi yapamıyor | `security/permissions` | İzinsiz hesapla `/turnuva baslat` | ⬜ |
| 10 | Hatalı girişte bot çökmüyor, uyarıyor | `interactions/commandHandler`, `lib/processGuards` | Bölüm 3 | ⬜ |

4–7 için `TOURNAMENTS_ENABLED=true` gerekir.

## 2. Gerçek 1v1 maç

- [ ] İki oyuncu `/eslestir mod:1v1` yazar, kanalda ikisi de etiketlenir
- [ ] osu!'da lobi açılır, ikisine davet gelir
- [ ] Havuz oylaması, roll, ban ve pick kılavuzdaki gibi ilerler
- [ ] Sırası olmayan oyuncunun yazdığı kod sayılmaz
- [ ] 3 map alan için `MAÇ PUANI`, 3–3'te `TB HYPE!` yazılır
- [ ] Maç bitince skor ve ELO Discord mesajında görünür
- [ ] Lobi kendiliğinden kapanır
- [ ] Ayrı bir maçta: map oynanırken çıkan hemen hükmen kaybeder
- [ ] Ayrı bir maçta: map arasında çıkan 3 dakika içinde dönünce maç sürer

## 3. Hatalı kullanım

| Dene | Beklenen |
|---|---|
| Hesap bağlamadan `/eslestir` | `/hesap bagla` önerilir |
| Art arda iki kez `/eslestir` | "Çok hızlı", kaç saniye bekleneceği yazar |
| 5 sn sonra yeniden `/eslestir` | "Zaten 1v1 kuyruğundasın" |
| Maçtayken `/eslestir` | Bitmemiş maç uyarısı |
| `/havuz ekle nm:abc` | Hatalı seçeneğin adı yazar |
| İzinsiz hesapla `/havuz liste`, `/ayarlar` | "Sunucuyu Yönet iznin olmalı" |
| Botun yazamadığı kanalı `/ayarlar` ile seçme | Gerekli izinler söylenir |
| Başkasının `/mac iptal` butonuna basma | Reddedilir |

## 4. Dayanıklılık

- [ ] Maç ortasında botu kapat-aç: maç iptal olur, ELO değişmez, yeniden `/eslestir` yazılabilir
- [ ] İnternet kesilip gelince osu! IRC kendiliğinden yeniden bağlanır
- [ ] Sunucuda `pm2 restart lumia` sonrası bot çevrimiçi olur

## 5. Güvenlik taraması (29.12.2026)

| Kontrol | Sonuç |
|---|---|
| `npm audit` | 0 açık |
| Git geçmişinde token, şifre, `.env` veya veritabanı dosyası | Bulunmadı (yalnızca `.env.example`, değerleri boş) |
| SQL'e kullanıcı metni birleştirme | Yok; sorgulara yalnızca sabit sütun listeleri ve sayılar ekleniyor |
| Yönetim komutları ve butonlarında sunucu tarafı yetki | Hepsinde var; `tests/security/permissions.test.js` yeni komutları da denetler |
| Otomatik tamamlamada yetki | **Eksikti, düzeltildi:** `/havuz` önerileri artık yalnızca yöneticiye döner |
| `@everyone` / rol bahsetmesi | Kapalı; yalnızca maçın oyuncuları etiketlenir |
| IRC komut enjeksiyonu | Satır sonları ayıklanıyor, hedef doğrulanıyor |
| IRC şifresinin günlüğe düşmesi | Düşmüyor (testte denetleniyor) |

**Bilinen sınır:** osu! IRC (`irc.ppy.sh:6667`) şifrelenmemiş bağlantıdır; IRC şifresi ağda açık gider. Bu yüzden ayrı bir bot hesabı kullanılır ve hesap şifresi asla yazılmaz.
