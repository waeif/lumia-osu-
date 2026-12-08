# Faz 04 — Turnuva kaydı

- **Amaç:** Organizatör turnuva açar. Bağlı oyuncu katılır veya ayrılır. Kapasite ve kayıt durumu korunur.
- **Bağımlılık:** Faz 03 (`players` dolu).
- **Bu fazda yok:** Eleme ağacı, maç sonucu, ELO, mappool, takım, birden fazla sunucu.
- **Bitti sayılma:** Organizatör olmayan turnuva açamaz. Bağsız oyuncu katılamaz. Kapasite dolunca katılım reddedilir. Aynı oyuncu iki kez yazılmaz. Ayrılınca yer açılır. Kayıt kapanınca katılım durur. Yeniden başlatınca liste durur.

## Hazır yüzey

- Organizatör kontrolü `src/permissions.js`.
- Yazma `db.transaction` ve `?` parametreleri.
- Duyuru kartı `src/ui/embed.js`. Buton sırası faz 01 sözleşmesi: birincil Katıl, ikincil Ayrıl.

## Tablolar

- [ ] `003_tournaments.sql`
  - `tournaments(id INTEGER PRIMARY KEY, guild_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', cap INTEGER NOT NULL, status TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL)`
  - `entries(tournament_id INTEGER NOT NULL, discord_id TEXT NOT NULL, joined_at TEXT NOT NULL, PRIMARY KEY(tournament_id, discord_id), FOREIGN KEY(tournament_id) REFERENCES tournaments(id), FOREIGN KEY(discord_id) REFERENCES players(discord_id))`
- [ ] İndeks: `entries(tournament_id)`.
- [ ] `status` yalnızca `kayit_acik`, `kayit_kapali`, `devam`, `tamamlandi`. Başka dizgi yazılmaz. `devam` ve `tamamlandi` bu fazda elle konmaz; sonraki fazlar koyar.
- [ ] `cap` 2 ile 32 arasında, zod.

## Komutlar ve butonlar

- [ ] `/turnuva olustur ad: aciklama: kapasite:` organizatör. Satır `kayit_acik`. Denetim `turnuva.olustu`.
- [ ] Kalıcı duyuru kartı: ad, durum, dolu/kapasite. Butonlar Katıl ve Ayrıl.
- [ ] Katıl: oyuncu `players` içinde, durum `kayit_acik`, sayı `cap` altı, çift kayıt yok. Hepsi tek transaction. Yarışta ikinci tıklama reddedilir.
- [ ] Ayrıl: durum `kayit_acik` ve kayıtlıysa silinir. Değilse kısa hata.
- [ ] `/turnuva liste` katılımcıların osu! kullanıcı adları. 15 kişiden sonra sayfa butonu.
- [ ] `/turnuva kaydi-kapat` organizatör, durum `kayit_kapali`. Sonraki katılım reddedilir. Denetim `turnuva.kayit_kapandi`.
- [ ] Buton `customId` turnuva kimliğini taşır. Başka sunucudan veya eski karttan gelen kimlik yoksa işlem yok.

## Demo

- [ ] İki bağlı oyuncu katılır, biri ayrılır, liste doğrudur.
- [ ] Organizatör olmayan hesap oluşturamaz.
- [ ] Kapasite 2 iken üçüncü oyuncu giremez.
