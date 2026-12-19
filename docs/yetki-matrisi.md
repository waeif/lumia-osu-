# Yetki Matrisi

> Faz 1 çıktısı. Yetki **her çağrıda sunucu tarafında** `src/lib/permissions.js` ile kontrol edilir. Discord'da komutu gizlemek (`setDefaultMemberPermissions`) yalnızca görünümdür, yetki kontrolü sayılmaz. Butonlarda `customId`'ye güvenilmez; her basışta yeniden kontrol edilir.

## Roller nasıl belirlenir

| Rol | Kontrol fonksiyonu | Kural |
|---|---|---|
| Oyuncu | — | Sunucu üyesi olan herkes |
| Bağlı oyuncu | `requireLinkedAccount(discordId)` | `players.osu_user_id IS NOT NULL` |
| Maç oyuncusu | `isMatchPlayer(match, playerId)` | `player1_id` veya `player2_id` |
| Organizatör | `isOrganizer(member, settings)` | `guild_settings.organizer_role_id` rolüne sahip **veya** sunucu yöneticisi |
| Sunucu yöneticisi | `isGuildAdmin(member)` | Discord `ManageGuild` izni |

Roller Discord'dan **etkileşim anındaki** üye bilgisinden (`interaction.member`) okunur; veritabanında rol saklanmaz.

## Komut × Rol

✅ izinli · ❌ yasak · 🔸 koşullu

| Komut | Oyuncu | Bağlı oyuncu | Maç oyuncusu | Organizatör | Sunucu yöneticisi | Koşul / not |
|---|---|---|---|---|---|---|
| `/hesap bagla` | ✅ | ✅ | ✅ | ✅ | ✅ | osu! hesabı başkasına bağlıysa reddedilir |
| `/hesap dogrula` | ✅ | ✅ | ✅ | ✅ | ✅ | Yalnızca kendi bekleyen kodu |
| `/hesap kaldir` | ❌ | 🔸 | 🔸 | 🔸 | 🔸 | Yalnızca kendi hesabı; devam eden turnuvadaysa ❌ |
| `/profil` | ✅ | ✅ | ✅ | ✅ | ✅ | Herkese açık bilgi |
| `/turnuva olustur` | ❌ | ❌ | ❌ | ✅ | ✅ | |
| `/turnuva kayit-kapat` | ❌ | ❌ | ❌ | ✅ | ✅ | Yalnızca `kayit_acik` |
| `/turnuva baslat` | ❌ | ❌ | ❌ | ✅ | ✅ | ≥ 2 katılımcı |
| `/turnuva iptal` | ❌ | ❌ | ❌ | ✅ | ✅ | Bitmemiş turnuva |
| `/turnuva katil` | ❌ | 🔸 | 🔸 | 🔸 | 🔸 | `kayit_acik`, kontenjan, rank aralığı |
| `/turnuva ayril` | ❌ | 🔸 | 🔸 | 🔸 | 🔸 | Kayıtlı + kayıt açık (`kayit_acik`) |
| `/turnuva bilgi` | ✅ | ✅ | ✅ | ✅ | ✅ | |
| `/turnuva katilimcilar` | ✅ | ✅ | ✅ | ✅ | ✅ | |
| `/eslesmeler` | ✅ | ✅ | ✅ | ✅ | ✅ | |
| `/sonuc bildir` | ❌ | ❌ | 🔸 | ✅ | ✅ | Oyuncu: kendi maçı, `bekliyor`; kazanan iki oyuncudan biri olmalı |
| `/sonuc onayla` | ❌ | ❌ | ❌ | ✅ | ✅ | `bildirildi` / `itiraz` |
| `/sonuc duzelt` | ❌ | ❌ | ❌ | ✅ | ✅ | Sonraki maç `bekliyor` olmalı; `sebep` zorunlu |
| `/siralama` | ✅ | ✅ | ✅ | ✅ | ✅ | |
| `/gecmis` | ✅ | ✅ | ✅ | ✅ | ✅ | |
| `/ayarlar organizator-rolu` | ❌ | ❌ | ❌ | ❌ | ✅ | Organizatör kendi rolünü değiştiremez |
| `/ayarlar kayit-kanali` | ❌ | ❌ | ❌ | ❌ | ✅ | Botun kanala yazma izni kontrol edilir |
| `/yardim` | ✅ | ✅ | ✅ | ✅ | ✅ | Liste role göre değişir |

## Buton × Rol

| Buton | Kim basabilir | Yeniden kontrol edilen |
|---|---|---|
| ✅ Doğrula | Kodu alan kişi | Kod sahibi, süre, deneme sayısı |
| ⚔️ Katıl / 🚪 Ayrıl | Bağlı oyuncu | Turnuva durumu, kontenjan, kayıt |
| ✅ Onayla / ⚠️ İtiraz et (sonuç) | Bildirmeyen **rakip** veya organizatör | Maç durumu hâlâ `bildirildi` mi; basan kişi bildiren değil mi |
| ✅ Onayla / ❌ Vazgeç (onay) | Komutu başlatan kişi | Başlatan kişi + yetki tekrar (rolü bu arada alınmış olabilir) |
| ◀️ ▶️ | Komutu kullanan kişi | — |

## Veri izolasyonu (sunucular arası)

- `tournaments`, `matches`, `player_ratings`, `rating_history`, `audit_log` sorguları **her zaman** `guild_id = ?` içerir.
- Otomatik tamamlama yalnızca aynı sunucunun kayıtlarını önerir; elle girilen ID başka sunucuya aitse "Turnuva bulunamadı" denir (varlığı sızdırılmaz).
- `players` tablosu sunucudan bağımsızdır ama yalnızca herkese açık osu! profil bilgisini içerir.

## Denetim kaydı (`audit_log`)

| Eylem | Kim |
|---|---|
| `turnuva_olustur`, `turnuva_kayit_kapat`, `turnuva_baslat`, `turnuva_iptal` (ayrıntıda `from`/`to`) | Organizatör |
| `turnuva_tamamla` (final onaylanınca, `from`/`to` + şampiyon) | Sonucu onaylayan |
| `sonuc_bildir` (organizatör), `sonuc_onayla`, `sonuc_duzelt` | Organizatör |
| `ayar_degistir` | Sunucu yöneticisi |
| `hesap_bagla`, `hesap_kaldir` | Oyuncu |
