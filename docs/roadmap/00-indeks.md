# Lumia yol haritası

osu! toplulukları için Discord turnuva botu. Teslim bir web sitesi değildir: komut, buton ve kalıcı veri.

## Bu dosyayı nasıl kullan

1. Bu indeksi bir kez oku.
2. Paket kuracaksan yalnızca [02-teknolojiler.md](02-teknolojiler.md) aç.
3. Çalışma oturumunda **tek faz dosyası** aç. Diğer fazların gövdesini yükleme.
4. Ortak ilke bu sayfadadır. Faz dosyası ilkeyi yeniden yazmaz.
5. Kabul maddesi sağlanmadan sonraki faza geçme.

## İlkeler

Dikkat sırası: güvenlik, hız, deneyim, Discord arayüzü.

1. **Güvenlik.** Gizli bilgi repoda durmaz. Yönetim komutu varsayılan kapalıdır. Girdi şemadan geçer. SQL parametrelidir. Discord ve osu! kimlikleri metin saklanır. Önemli işlem denetim günlüğüne yazılır.
2. **Hız.** Discord üç saniyede yanıt bekler; uzun işten önce `deferReply`. osu! çağrısı kısa süre önbellekte kalır ve dakikada 60 isteğin altında tutulur. SQLite tek bağlantı, WAL ve indeks kullanır. Komutlar tek sunucuya kaydolur.
3. **Deneyim.** Ekran metni Türkçedir. Komut adları ASCII'dir (`kayit`, `turnuva`). Hata, sonraki adımı söyler ve yalnızca çağırana görünür. Geri alınamaz işlem onay ister.
4. **Discord arayüzü.** Renk, altbilgi ve buton sırası `src/ui/embed.js` içindedir (faz 01). Yeni ekran o yardımcıyı çağırır. Bu teslimde web arayüzü yoktur.

Model çıktısı, fazın kabul maddesini geçmeden birleşmez. Kararı öğrenci verir.

## Teslim dilimi

Faz 01–08 öğretmen teslimidir. Faz 07 sade kalır: sabit K, tek mod, sezon yok. Süre daralırsa önce faz 07 inceltilir. Faz 09 açılmaz; teslim ölçütü değildir.

## Fazlar

| Faz | Başlık | Amaç | Bağımlılık | Dosya |
| --- | --- | --- | --- | --- |
| 01 | İskelet | Bot bir sunucuda açılır, gizli sızmaz, yetkisiz komut reddedilir | yok | [faz-01-iskelet.md](fazlar/faz-01-iskelet.md) |
| 02 | Veritabanı | Veri yeniden başlatınca durur, yazma denetlenir | 01 | [faz-02-veritabani.md](fazlar/faz-02-veritabani.md) |
| 03 | Hesap | Oyuncu osu! hesabını doğrular ve profilini görür | 02 | [faz-03-hesap.md](fazlar/faz-03-hesap.md) |
| 04 | Turnuva | Yetkili turnuva açar, kayıtlı oyuncu katılır veya ayrılır | 03 | [faz-04-turnuva.md](fazlar/faz-04-turnuva.md) |
| 05 | Eleme | Tek eleme ağacı ve bye doğru kurulur | 04 | [faz-05-eleme.md](fazlar/faz-05-eleme.md) |
| 06 | Sonuç | Onaylı sonuç kaydolur, kazanan tur atlar | 05 | [faz-06-sonuc.md](fazlar/faz-06-sonuc.md) |
| 07 | Puan | Maç, sabit ELO ve sıralamayı günceller | 06 | [faz-07-puan.md](fazlar/faz-07-puan.md) |
| 08 | Teslim | Test, kurulum yazısı ve canlı sunucu senaryosu biter | 01–07 | [faz-08-teslim.md](fazlar/faz-08-teslim.md) |
| 09 | Sonra | Teslim dışı ekler | 08 | [faz-09-sonra.md](fazlar/faz-09-sonra.md) |

Değerlendirme: [01-degerlendirme.md](01-degerlendirme.md).
