# Değerlendirme

Öneri, yıl sonu teslimi için doğru iskelete sahip. Aynı metindeki “zaman kalırsa” listesi ve README’deki “platform” sözü, tek dönemlik bir bottan geniş. Aşağısı o metne göre kesimdir. Faz gövdeleri burada tekrarlanmaz.

## Güçlü yanlar

- Teslim ürünü Discord botu. Web paneli bilerek yok. Bu, dönem işini çalışır bir dikey dilime indirir.
- Başarı ölçütü sahne sahne yazılmış: bağlan, hesap bağla, yeniden başlat, turnuva aç, katıl, eşleş, sonuç yaz, puan güncelle, yetkisizi reddet, hatalı girişte çökme.
- Kalıcılık, ortam değişkeni ve yetki, özellik listesinin yanında duruyor. Güvenlik sona bırakılmamış.
- İlk format tek eleme. Çift eleme, takım ve mappool “zaman kalırsa” kutusunda.
- Model kullanımı sınırlı: önerilen kod incelenir, öğrenci karar verir.

## Teslim için büyük kalanlar

Bunlar öneride geçiyor; hepsini aynı dönemde bitirmek çekirdeği zayıflatır.

- Birden fazla turnuva formatı, takım turnuvası, mappool, performansa göre seri başı, ayrıntılı istatistik.
- İtirazın bilet sistemi gibi büyümesi. Teslimde organizatör düzeltmesi ve denetim satırı yeter.
- osu! OAuth yetkilendirme kodu. Geri çağırma adresi küçük bir web sunucusu ister. Öneri web istemiyor.
- Çoklu sunucu ürünü. Öneri “bir sunucu” diye de konuşuyor. Teslim tek `DISCORD_GUILD_ID`.
- Barındırma maliyetinin ayrıca araştırılması. Sunumda açık bir süreç yeter.

## Kesim ve faz karşılığı

| Öneri maddesi | Karar | Faz |
| --- | --- | --- |
| Bot, gizliler, hata, yetki kapısı | Teslim | 01 |
| SQLite kalıcılık, denetim günlüğü | Teslim | 02 |
| osu! hesabı ve profil | Teslim. Doğrulama, profil metnindeki kod ile. OAuth kod akışı yok | 03 |
| Turnuva, katıl, ayrıl, kapasite, durum | Teslim | 04 |
| Tek eleme, bye, ağaç | Teslim | 05 |
| Sonuç, onay, ilerletme, organizatör düzeltmesi | Teslim. İnce model | 06 |
| ELO ve sıralama | Teslim, sade: K=32, başlangıç 1000, tek mod | 07 |
| Test, README, canlı sunucu | Teslim | 08 |
| Çift eleme, takım, mappool, PP seri başı, uzun istatistik, çoklu sunucu, OAuth, web | Teslim dışı | 09 |

Onaylı çekirdek liste ELO’yu içerir. Faz 07 atlanmaz; inceltilir. Süre koparsa faz 09’a girilmez, faz 07 formülde kalır (sezon, çürüme, mod başına puan yok).

## Riskler

- Etkileşim üç saniyede onay ister. osu! çağrısı bunu aşar. Faz 01 ve 03 `deferReply` ile kapanır.
- osu! belgesi dakikada 60 istek der. Aşım anahtarı iptal ettirebilir. Önbellek ve tek uç istemci şart.
- Kullanıcı adı yazmak hesap sahipliğini kanıtlamaz. Faz 03 doğrulamayı atlanırsa başkasının hesabı bağlanır.
- `better-sqlite3` yerel eklentidir. Kurulum takılırsa faz 02’de durup çöz. Node 26’daki `node:sqlite` henüz kararlı değil (Stability 1.2).
- JS sayı tipi kar tanesi kimliği bozar. Kimlikler `TEXT`.
- Tek elemede 3 ve 5 kişilik bye hataları sessizce yanlış şampiyon üretir. Faz 05 testi bunu kilitler.
- Eşzamanlı tıklama çift kayıt veya çift tur atlatır. Yazmalar işlem (transaction) içinde.
- Sunum günü token ve osu! uygulaması yoksa senaryo koşmaz. Faz 08’den önce anahtarlar hazır olur.

## Bu depo

Uygulama kodu henüz yok. `README.md` ve Node `.gitignore` var. Yığın, onaylı önerideki JavaScript, Node.js, discord.js, osu! API v2 ve SQLite çizgisinde sabitlendi. Ayrıntı [02-teknolojiler.md](02-teknolojiler.md).
