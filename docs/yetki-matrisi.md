# Yetki Matrisi

> Faz 1 çıktısı. Yetki **her çağrıda sunucu tarafında** `src/lib/permissions.js` ile kontrol edilir. Discord'da komutu gizlemek (`setDefaultMemberPermissions`) yalnızca görünümdür, yetki kontrolü sayılmaz. Butonlarda `customId`'ye güvenilmez; her basışta yeniden kontrol edilir.

## Roller nasıl belirlenir

| Rol | Kontrol fonksiyonu | Kural |
|---|---|---|
| Oyuncu | — | Sunucu üyesi olan herkes |
| Bağlı oyuncu | `requireLinkedAccount(discordId)` | `players.osu_user_id IS NOT NULL` |
| Maç oyuncusu | `isMatchPlayer(match, playerId)` | `player1_id` veya `player2_id` |
| Turnuva yöneticisi | `isTournamentManager(tournament, actor)` | Turnuvayı **açan kişi** (`tournaments.created_by`) **veya** sunucu yöneticisi. Organizatör rolü yoktur (Faz 6 kararı) |
| Sunucu yöneticisi | `isGuildAdmin(member)` | Discord `ManageGuild` izni |

Roller Discord'dan **etkileşim anındaki** üye bilgisinden (`interaction.member`) okunur; veritabanında rol saklanmaz.

## Komut × Rol

✅ izinli · ❌ yasak · 🔸 koşullu

| Komut | Oyuncu | Bağlı oyuncu | Maç oyuncusu | Turnuva yöneticisi | Sunucu yöneticisi | Koşul / not |
|---|---|---|---|---|---|---|
| `/hesap bagla` | ✅ | ✅ | ✅ | ✅ | ✅ | osu! hesabı başkasına bağlıysa reddedilir |
| `/hesap dogrula` | ✅ | ✅ | ✅ | ✅ | ✅ | Yalnızca kendi bekleyen kodu |
| `/hesap kaldir` | ❌ | 🔸 | 🔸 | 🔸 | 🔸 | Yalnızca kendi hesabı; devam eden turnuvadaysa ❌ |
| `/profil` | ✅ | ✅ | ✅ | ✅ | ✅ | Herkese açık bilgi |
| `/turnuva olustur` | ❌ | ✅ | ✅ | ✅ | 🔸 | Bağlı osu! hesabı şart (yönetici dahil); kişi başı 1 bitmemiş turnuva |
| `/turnuva kayit-kapat` | ❌ | ❌ | ❌ | ✅ | ✅ | Yalnızca `kayit_acik`; öneri listesinde yalnızca yönetebildikleri |
| `/turnuva baslat` | ❌ | ❌ | ❌ | ✅ | ✅ | ≥ 2 katılımcı |
| `/turnuva iptal` | ❌ | ❌ | ❌ | ✅ | ✅ | Bitmemiş turnuva |
| `/turnuva katil` | ❌ | 🔸 | 🔸 | 🔸 | 🔸 | `kayit_acik`, kontenjan, rank aralığı |
| `/turnuva ayril` | ❌ | 🔸 | 🔸 | 🔸 | 🔸 | Kayıtlı + kayıt açık (`kayit_acik`) |
| `/turnuva bilgi` | ✅ | ✅ | ✅ | ✅ | ✅ | |
| `/turnuva katilimcilar` | ✅ | ✅ | ✅ | ✅ | ✅ | |
| `/eslesmeler` | ✅ | ✅ | ✅ | ✅ | ✅ | |
| `/sonuc bildir` | ❌ | ❌ | 🔸 | ✅ | ✅ | Oyuncu: kendi maçı (rakip onaylar); yönetici: maçta oynamıyorsa doğrudan kesinleşir |
| `/sonuc duzelt` | ❌ | ❌ | ❌ | ✅ | ✅ | Bildirilmiş/itirazlı/kesinleşmiş maç; sonraki maç `bekliyor` olmalı; `sebep` zorunlu; kendi maçında ❌ |
| `/eslestir`, `/kuyruk` | ❌ | 🔸 | 🔸 | 🔸 | 🔸 | Bağlı hesap; bitmemiş maç yok; yalnızca kendi kuyruk kaydı |
| `/mac iptal` | ❌ | ❌ | 🔸 | 🔸 | 🔸 | Yalnızca kendi bitmemiş eşleştirme maçı; onay yalnızca rakip takım (istek bellekten yeniden okunur) |
| `/siralama` | ✅ | ✅ | ✅ | ✅ | ✅ | |
| `/gecmis` | ✅ | ✅ | ✅ | ✅ | ✅ | |
| `/ayarlar eslestirme-kanali` | ❌ | ❌ | ❌ | ❌ | ✅ | Botun kanala yazma izni kontrol edilir |
| `/havuz ekle·liste·goster·sil` | ❌ | ❌ | ❌ | ❌ | ✅ | Her alt komut ve buton `requireGuildAdmin`; havuzlar `guild_id` ile sınırlı |
| `/yardim` | ✅ | ✅ | ✅ | ✅ | ✅ | Liste role göre değişir |

## Buton × Rol

| Buton | Kim basabilir | Yeniden kontrol edilen |
|---|---|---|
| ✅ Doğrula | Kodu alan kişi | Kod sahibi, süre, deneme sayısı |
| ⚔️ Katıl / 🚪 Ayrıl | Bağlı oyuncu | Turnuva durumu, kontenjan, kayıt |
| ✅ Onayla / ⚠️ İtiraz et (sonuç) | Bildirmeyen **rakip** veya turnuva yöneticisi | Maç durumu hâlâ `bildirildi` mi; basan kişi bildiren değil mi |
| ✅ Onayla / ❌ Vazgeç (onay) | Komutu başlatan kişi | Başlatan kişi + yönetim yetkisi tekrar ("Sunucuyu Yönet" izni bu arada alınmış olabilir) |
| ◀️ ▶️ | Komutu kullanan kişi | `/havuz liste` sayfasında "Sunucuyu Yönet" izni; diğer listeler herkese açık bilgidir |
| ❌ Kuyruktan çık | Kuyruktaki kişi | Yalnızca basan kişinin kendi kaydı |
| 🗑️ İptali onayla (`/mac iptal`) | Rakip takımın oyuncusu | İstek ve maç yeniden okunur; isteyen takım kendisi onaylayamaz |
| 🗑️ Sil / ↩️ Vazgeç (`/havuz sil`) | Sunucu yöneticisi | İzin, süre, havuzun değişmediği |

Kod ile bu belge `tests/security/permissions.test.js` ile karşılaştırılır: yönetim komutu ve butonları yetkisiz kişiyle denenir, belgede olmayan komut testi kırar.

## Veri izolasyonu (sunucular arası)

- `tournaments`, `matches`, `player_ratings`, `rating_history`, `audit_log` sorguları **her zaman** `guild_id = ?` içerir.
- `/havuz` otomatik tamamlaması yönetici olmayana boş liste döner.
- Otomatik tamamlama yalnızca aynı sunucunun kayıtlarını önerir; elle girilen ID başka sunucuya aitse "Turnuva bulunamadı" denir (varlığı sızdırılmaz).
- `players` tablosu sunucudan bağımsızdır ama yalnızca herkese açık osu! profil bilgisini içerir.

## Denetim kaydı (`audit_log`)

| Eylem | Kim |
|---|---|
| `turnuva_olustur`, `turnuva_kayit_kapat`, `turnuva_baslat`, `turnuva_iptal` (ayrıntıda `from`/`to`) | Turnuva yöneticisi |
| `turnuva_tamamla` (final onaylanınca, `from`/`to` + şampiyon) | Sonucu onaylayan |
| `sonuc_bildir`, `sonuc_itiraz` | Oyuncu |
| `sonuc_onayla` | Onaylayan rakip veya turnuva yöneticisi |
| `sonuc_duzelt` (sebep dahil) | Turnuva yöneticisi |
| `ayar_degistir` | Sunucu yöneticisi |
| `hesap_bagla`, `hesap_kaldir` | Oyuncu |

**Lobi (osu! sohbeti, Faz 9):** havuz oyu, ban ve pick yalnızca maçtaki **kaptanlardan** ve yalnızca sırası gelenden kabul edilir; roll'u Lumia atar; skor yalnızca BanchoBot'un mesajından okunur (oyuncunun yazdığı skor sayılmaz). `/mac sonuc` kaldırıldı.
