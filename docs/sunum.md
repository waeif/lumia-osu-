# Sunum Planı (yaklaşık 10 dakika)

## 1. Problem (1 dk)
osu! topluluklarında rakip bulma, lobi açma, skor tutma ve puan hesaplama elle yapılıyor. Yavaş, hataya ve tartışmaya açık.

## 2. Çözüm (1 dk)
Oyuncu Discord'da tek komut yazar: `/eslestir`. Rakip bulma, lobi, ban/pick, skor ve ELO Lumia'da.

## 3. Canlı demo (4 dk)
1. `/yardim` ve `/profil`
2. İki oyuncu `/eslestir mod:1v1`; kanaldaki eşleşme duyurusu
3. osu! lobisi: oylama, roll, ban, pick, bir map
4. Discord'da canlı güncellenen maç mesajı
5. Önceden oynanmış maçla `/siralama` ve `/gecmis`
6. İzinsiz hesapla `/havuz liste`: yetki reddi

Tam BO7 uzun sürer: sonucu önceden oynanmış maçla göster. **Yedek:** internet sorununa karşı tam bir maçın ekran kaydını hazır tut.

## 4. Mimari (2 dk)

```
Discord ──> interactions ──> commands ──> services ──> db/repositories ──> SQLite
                                             │
osu! API v2 (profil, map) <── osuApi ────────┤
osu! IRC (lobi, skor)     <── osuIrc ── banchoTransport ── lobbyManager ── lobbyMachine
```

- `lobbyMachine` saf durum makinesidir: ağ, saat ve veritabanı yok; bu yüzden her maç senaryosu test edilebilir.
- Sonuç, ELO, geçmiş ve denetim kaydı tek transaction'dadır: ya hepsi yazılır ya hiçbiri.
- Skor yalnızca BanchoBot'tan okunur; oyuncunun yazdığı skor sayılmaz.

## 5. Test ve güvenlik (1 dk)
- `npm test` çıktısını göster: 902 test, saniyeler içinde
- Baştan sona maç testi: kuyruktan TB'ye, sonuca ve ELO'ya
- `npm audit`: 0 açık. Ayrıntı: [test senaryoları](test-senaryolari.md)

## 6. AI kullanım süreci (1 dk)
- Claude, Cursor ve Grok'tan yararlanıldı; kurallar `.cursor/rules/` ve `AGENTS.md` içinde
- İş 10 faza ve küçük görevlere bölündü; kararları öğrenci verdi (ör. elle sonuç girişinin kaldırılması, K = 40)
- Kendi örneğini anlat: AI'ın önerip senin değiştirdiğin bir karar, oyun testinde bulduğun bir sorun

## Gelebilecek sorular
- **Neden SQLite?** Tek bot, küçük veri; ayrı sunucu istemez, yedeği tek dosyadır.
- **Bot maçta kapanırsa?** Maç iptal olur, ELO değişmez.
- **Skor hilesi?** Skoru oyuncu değil osu! bildirir.
- **Turnuva komutları neden kapalı?** Ana akış eşleştirme oldu; kod ve testler duruyor, tek ayarla açılır.
