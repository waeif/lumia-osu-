# Slash Komutları

> Faz 1 çıktısı. Komut ve seçenek **adları** ASCII küçük harf (yazması kolay: `katil`, `sonuc`), Discord'da görünen **açıklamalar** Türkçe karakterli ve doldurulmuş.
> Yetkiler → [yetki-matrisi.md](yetki-matrisi.md). Her üst komut `src/commands/` altında **tek dosyadır**; alt komutlar o dosyada yönlendirilir, iş `services/`'e devredilir.

**Sütunlar:**
- **Görünürlük:** 🔒 = ephemeral (yalnızca kullanan görür) · 📢 = kanala
- **Defer:** ✅ = 1 sn'den uzun sürebilir (osu! API, ağaç üretimi) → önce `deferReply()`, sonra `editReply()`
- **AC** = otomatik tamamlama (autocomplete) — kullanıcı ID ezberlemez

> **Turnuva komutları kapalı (Faz 7, 21.12.2026):** `/turnuva`, `/eslesmeler` ve `/sonuc` dosyalarında
> `export const feature = 'turnuva'` vardır. `.env` içinde `TOURNAMENTS_ENABLED=true` yazılmadıkça bu
> komutlar ne Discord'a kaydedilir (`npm run deploy-commands`) ne çalıştırılır; eski duyuru butonları
> "artık kullanılmıyor" yanıtı verir. Kod ve testler yerinde durur. Açmak/kapatmak için ayarı değiştirip
> `npm run deploy-commands` ve botu yeniden başlat.

## /hesap — osu! hesap bağlantısı

| Alt komut | Seçenekler | Açıklama | Görünürlük | Defer |
|---|---|---|---|---|
| `bagla` | `osu_kullanici` (metin, 2–32, zorunlu) — osu! kullanıcı adı veya ID | Doğrulama kodu üretir, ✅ Doğrula butonu verir | 🔒 | ✅ |
| `dogrula` | — | Profildeki kodu osu! API'den kontrol eder, eşleşirse bağlar | 🔒 | ✅ |
| `kaldir` | — | Onay butonuyla bağlantıyı kaldırır; başlamamış turnuvalardaki kayıtlar silinir | 🔒 | — |

## /profil

| Seçenekler | Açıklama | Görünürlük | Defer |
|---|---|---|---|
| `kullanici` (Discord üyesi, isteğe bağlı; boşsa kendisi) | osu! avatarı, 🇹🇷 bayrak, rank, pp; ⚔️ 1v1 ve 👥 2v2 için ELO, sunucu sırası, G/M ve kazanma oranı | 📢 | ✅ (profil 5 dk önbellekte değilse) |

## /turnuva

| Alt komut | Seçenekler | Açıklama | Görünürlük | Defer |
|---|---|---|---|---|
| `olustur` | — (modal açılır) | Modal: **Ad** (≤64), **Açıklama** (≤500, isteğe bağlı), **Kontenjan** (2–64), **Maç formatı** BO (1,3,5,7,9,11,13), **Rank aralığı** (isteğe bağlı, ör. `1000-50000`) | Onay 🔒, duyuru 📢 | — |
| `kayit-kapat` | `turnuva` (AC, `kayit_acik` olanlar) | Kaydı kapatır, Katıl butonu devre dışı | 🔒 + duyuru güncellenir | — |
| `baslat` | `turnuva` (AC, `kayit_acik`/`kayit_kapali`) | ≥2 katılımcı; ▶️ Başlat / ↩️ Vazgeç onayı (5 dk) → sunucu ELO'suna göre seribaşı, ağaç **bir kez** üretilir, ilk tur (BAY'lar dahil) kanala duyurulur | Onay 🔒, eşleşmeler 📢 | ✅ |
| `iptal` | `turnuva` (AC, bitmemişler), `sebep` (metin, ≤200, **zorunlu**) | 🗑️ İptal et / ↩️ Vazgeç onayıyla iptal (5 dk, tek kullanımlık); kanala sebepli iptal duyurusu | Onay 🔒, duyuru 📢 | — |
| `katil` | `turnuva` (AC, `kayit_acik`) | Kayıt olur (rank aralığı varsa güncel rank kontrolü) | 🔒 | ✅ |
| `ayril` | `turnuva` (AC, oyuncunun kayıtlı olduğu, kaydı açık) | Tek tıkla ayrılır (yer varsa yeniden katılabildiği için onay sorulmaz); duyurudaki 🚪 Ayrıl butonu da aynı işi yapar | 🔒 | — |
| `bilgi` | `turnuva` (AC, hepsi) | Durum rozeti, kontenjan, BO, rank aralığı, organizatör, zaman çizelgesi, iptal sebebi; 👤 Katılımcılar butonu | 🔒 | — |
| `katilimcilar` | `turnuva` (AC, hepsi), `sayfa` (tam sayı ≥1, isteğe bağlı) | Sunucu ELO'suna göre sıralı (turnuva başlayınca seribaşına göre), kod bloğunda hizalı tablo, sayfa başına 10, ◀️ ▶️ | 🔒 | — |

## /eslesmeler

| Seçenekler | Açıklama | Görünürlük | Defer |
|---|---|---|---|
| `turnuva` (AC: başlamış/bitmiş/iptal; sunucuda tek devam eden turnuva varsa isteğe bağlı), `tur` (1–6, isteğe bağlı) | Eşleşme ağacı: tur başlıkları ("Yarı Final", "Final"), kod bloğunda hizalı satırlar, maç durumları yazıyla (Bekliyor / Bildirildi / İtiraz / Tamamlandı / Düzeltildi / Bay); kişinin kendi maçı `▶` ile işaretli ve "Sıradaki maçın" satırı; uzun ağaç (64 kişi) sayfalara bölünür, ◀️ ▶️ | 🔒 | — |

## /sonuc

Skor her zaman **maçtaki sırayla** yazılır: `1. oyuncu-2. oyuncu` (ör. `3-1`); kazanan skordan anlaşılır. BO*n* için kazanan skoru `⌈n/2⌉`, kaybeden `0 … ⌈n/2⌉−1` (BO5 → 3-0, 3-1, 3-2). Kontrol sunucu tarafında yapılır.

| Alt komut | Seçenekler | Açıklama | Görünürlük | Defer |
|---|---|---|---|---|
| `bildir` | `mac` (AC: kişinin kendi kesinleşmemiş maçları + yönettiği turnuvaların maçları), `skor` (metin) | Oyuncu bildirirse kanala mesaj + rakibe ✅ Onayla / ⚠️ İtiraz et (yalnızca rakip bildirim alır). Rakip de bildirirse: aynı sonuç → onay, farklı → itiraz. Maçta oynamayan turnuva yöneticisi bildirirse doğrudan kesinleşir (itirazı da böyle çözer) | Bildirim 📢, hata 🔒 | — |
| `duzelt` | `mac` (AC: yönettiği turnuvaların bildirilmiş/itirazlı/kesinleşmiş maçları), `skor`, `sebep` (metin, ≤200, zorunlu) | ✅ Düzelt / ↩️ Vazgeç onayı (5 dk, tek kullanımlık); kanala eski sonuç + sebep ile duyuru. Kazananın sonraki maçı bildirilmiş/oynanmışsa reddedilir | Onay 🔒, sonuç 📢 | — |

Final kesinleşince kanala **şampiyon duyurusu** (osu! avatarı, final skoru, finalist) gider ve turnuva duyurusu ⚪ Tamamlandı olur. Kendi oynadığı maçta turnuva yöneticisi de oyuncu gibi davranır (doğrudan kesinleştiremez, düzeltemez).

## /eslestir ve /kuyruk — eşleştirme kuyruğu (Faz 7)

| Komut | Seçenekler | Açıklama | Görünürlük | Defer |
|---|---|---|---|---|
| `/eslestir` | `mod` (zorunlu: ⚔️ 1v1 / 👥 2v2) | Bağlı hesap şart; Lumia osu!'ya bağlı değilse veya sunucuda havuz yoksa kuyruğa almaz (Faz 9). Kuyruğa girer. ELO, şu anki aralık, bekleyen sayısı ve ❌ Kuyruktan çık butonu | 🔒 | — |
| `/kuyruk durum` | — | Kuyruktaysan bekleme süresi, aralık, bekleyenler, ❌ butonu; değilsen bitmemiş maçın ve sunucudaki kuyruk sayıları | 🔒 | — |
| `/kuyruk ayril` | — | Kendini kuyruktan çıkarır (başkasını çıkaramazsın) | 🔒 | — |
| `/mac iptal` | — | Bitmemiş maçının iptalini ister (5 dk geçerli); rakip takım 🗑️ İptali onayla ile kabul eder veya o da `/mac iptal` yazar → maç 🔴 İptal, **ELO değişmez**. 24 saatte sonuçlanmayan maç kendiliğinden iptal edilir ve duyuru kanalına yazılır | 📢 (hatalar 🔒) | — |

**Elle sonuç yok (Faz 9):** `/mac sonuc` kaldırıldı; sonuç ve ELO yalnızca osu! lobisinden yazılır. Lobi açılamazsa, osu! bağlantısı koparsa veya bot yeniden başlarsa maç iptal edilir (ELO değişmez).

**Lobi komutları** (osu! sohbetinde, yalnızca kaptan ve sırası gelince): havuz numarası `1`–`6`; ban ve pick sırasında yalnızca map kodu, ör. `NM2` (büyük/küçük harf fark etmez, ban mı pick mi olduğunu aşama belirler). Roll'u Lumia iki taraf adına atar. Havuz listesi alt alta (satır başına bir mesaj), ban/pick seçenekleri tek mesajda yan yana yazılır. Map oynanırken lobiden çıkan hemen hükmen kaybeder; diğer aşamalarda her çıkışta kalan süre ve hükmen uyarısı yazılır. Lumia `!mp map/mods/start` gönderir; her mapten sonra lobiye `a (1) - b (0)` yazar; 4 map alan kazanır, 3–3'te TB. Ayrıntı: `services/lobbyMachine.js`, `services/draftRules.js`.

**Eşleşme duyurusu** (📢, `lib/matchAnnouncer.js`): `/ayarlar eslestirme-kanali` kanalına, ayar yoksa son kuyruğa girenin kanalına. Mod rozeti, oyuncular ve ELO'ları; yalnızca eşleşen kişiler etiketlenir (`allowedMentions: { parse: [], users }`).

Kurallar: [puanlama.md](puanlama.md#eşleştirme-kuralları-srcservicesmatchmakingjs). Kuyruk bellekte tutulur; bot yeniden başlarsa boşalır (yanıtlarda söylenir).

## /siralama ve /gecmis

| Komut | Seçenekler | Açıklama | Görünürlük | Defer |
|---|---|---|---|---|
| `/siralama` | `mod` (isteğe bağlı, varsayılan 1v1), `sayfa` (isteğe bağlı) | Sunucunun moddaki ELO sıralaması: 🥇🥈🥉, kod bloğunda hizalı tablo (ELO, G-M, %), isteyenin kendi sırası; 10'arlı sayfa (◀️/▶️ basana gizli sayfa açar) | 📢 | — |
| `/gecmis` | `kullanici` (isteğe bağlı) | Son eşleştirme maçları: mod, sonuç, skor, rakip, ELO değişimi (`+16 → 1016`); 10'arlı sayfa (◀️/▶️) | 🔒 | — |

## /ayarlar

> Faz 6'da `organizator-rolu` kaldırıldı (organizatör rolü yok; turnuvayı açan kişi yönetir). `kayit-kanali` turnuva komutlarıyla birlikte kapalı olduğu için yazılmadı.

| Alt komut | Seçenekler | Açıklama | Görünürlük |
|---|---|---|---|
| `eslestirme-kanali` | `kanal` (yazı/duyuru kanalı, zorunlu) | Eşleşme duyurularının kanalı; botun görme/yazma/bağlantı izni kontrol edilir; denetim kaydı | 🔒 |

`/ayarlar` Discord'da `setDefaultMemberPermissions(ManageGuild)` ile gizlenir — **bu yalnızca görünümdür**, yetki her çağrıda `lib/permissions.js` ile tekrar kontrol edilir.

## /havuz — mappool'lar (Faz 8, yalnızca Sunucuyu Yönet)

Tüm alt komutlarda yetki her çağrıda ve butonda sunucu tarafında kontrol edilir; yanıtlar 🔒.

| Alt komut | Seçenekler | Açıklama | Görünürlük | Defer |
|---|---|---|---|---|
| `ekle` | `ad` (≤64), `elo` (100–5000), `nm` (1–6 map, zorunlu), `hd`/`hr`/`dt`/`fm` (en fazla 4), `tb` (tek) | Map ID'leri boşluk/virgülle ya da osu! bağlantısı; osu! API'den **tek istekte** doğrulanır (var mı, osu!standard mı); map adı ve ★ önbelleğe yazılır. Modal yerine seçenek: Discord modalı en fazla 5 alan alır, seçenekle hatalı alan adıyla söylenir | 🔒 | ✅ |
| `liste` | `sayfa` (≥1) | ELO sırasıyla, kod bloğunda ad/ELO/map sayısı, 10'ar, ◀️ ▶️ | 🔒 | — |
| `goster` | `havuz` (AC) | NM/HD/HR/DT/FM/TB alanları, map bağlantıları, ★ | 🔒 | — |
| `sil` | `havuz` (AC) | 🗑️ Sil / ↩️ Vazgeç (5 dk); maç geçmişi ve ELO değişmez | 🔒 | — |

**Toplu yükleme (Discord dışı):** `npm run havuz-yukle -- data/havuzlar/romai-1400-1500.json` dosyadaki havuzları `DISCORD_GUILD_ID` sunucusuna ekler. Her havuz `/havuz ekle` ile aynı kurallardan ve osu! API doğrulamasından geçer (havuz başına tek istek, arada 1 sn); aynı adlı havuz atlanır, kurala uymayan havuz nedeniyle yazılıp atlanır, osu! API'ye ulaşılamazsa yükleme durur. Sunucuya erişimi olan kişi çalıştırır; denetim kaydında yapan `lumia`. `data/havuzlar/romai-1400-1500.json`: romai.dev/pools'tan ELO 1400–1500 arası 121 havuz (2026-12-29); 7 havuzda slot sınırını aşan NM/DT mapleri ilk 6 NM / ilk 4 DT olarak kırpıldı.

## /yardim *(Faz 1'de eklendi — UX kuralı gereği)*

| Seçenekler | Açıklama | Görünürlük |
|---|---|---|
| — | Yüklü komutları listeler (kapalı özellikler görünmez); Sunucuyu Yönet izni olana yönetici komutlarını da gösterir. Lobide ne yazılacağını ve hesap bağlı değilse ilk adımı söyler. | 🔒 |

---

## Butonlar ve Modallar

`customId` biçimi: `alan:eylem:id` (ör. `turnuva:katil:42`). **ID'ye güvenilmez**: her basışta kayıt veritabanından `guild_id` ile okunur ve kullanıcının yetkisi yeniden kontrol edilir.

| Bileşen | Nerede | Stil | Kim basabilir |
|---|---|---|---|
| ✅ Doğrula | `/hesap bagla` yanıtı | Success | Kodu alan kişi |
| ⚔️ Katıl | Turnuva duyurusu | Primary (dolu/kapalıysa devre dışı) | Herkes |
| 🚪 Ayrıl | Turnuva duyurusu | Secondary | Kayıtlı oyuncu |
| ℹ️ Bilgi | Turnuva duyurusu | Secondary | Herkes |
| ✅ Onayla / ⚠️ İtiraz et | Sonuç bildirimi | Success / Danger | Bildirmeyen rakip, turnuva yöneticisi |
| ✅ Onayla / ❌ Vazgeç | Geri alınamaz işlemler | Success veya Danger / Secondary | Komutu başlatan kişi |
| ◀️ ▶️ | Sayfalı listeler | Secondary | Komutu kullanan kişi |
| Turnuva oluştur modalı | `/turnuva olustur` | — | Hesabı bağlı herkes |

Onay butonlarının süresi **5 dakika**; dolunca devre dışı bırakılır, eski butona basan kişiye "Bu onayın süresi doldu, komutu tekrar çalıştır." denir.

## Bekleme Süreleri

Kişi + komut bazlıdır (`src/lib/cooldown.js`); süre dolmadan yazılan komut çalışmaz, kalan saniye gizli yanıtla söylenir.

| Komut | Süre | Neden |
|---|---|---|
| `/mac iptal` | 30 sn | Rakibi etiketler |
| `/hesap bagla` | 15 sn | osu! API çağrısı |
| `/havuz ekle`, `/turnuva olustur` | 10 sn | osu! API çağrısı / kanala duyuru |
| `/eslestir`, `/profil`, `/siralama`, `/sonuc bildir` | 5 sn | Sık tekrar, kanala mesaj |
| Diğerleri | 2 sn | Çift tıklama |

`/hesap dogrula` ve ✅ Doğrula butonunun ayrıca kendi sınırı vardır: denemeler arası 10 sn, en fazla 5 deneme.

## Girdi Doğrulama Özeti

| Alan | Kural |
|---|---|
| Turnuva adı | 3–64 karakter; harf (Türkçe dahil), rakam, boşluk, `- _ . # ! ( )`; aynı sunucuda **aktif** turnuvalar arasında benzersiz |
| Açıklama | ≤ 500 karakter, Markdown kaçışlanır |
| Kontenjan | 2–64 tam sayı |
| BO | 1, 3, 5, 7, 9, 11, 13 |
| Rank aralığı | `alt-üst`, 1 ≤ alt ≤ üst ≤ 10.000.000 |
| Sebep | ≤ 200 karakter |
| osu! kullanıcı adı | 2–32 karakter; harf, rakam, boşluk, `- _ [ ]` veya yalnızca rakam (ID) |

Kullanıcı metni içeren her bot mesajında `allowedMentions: { parse: [] }`.
