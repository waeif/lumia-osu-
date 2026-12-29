# Kullanım Kılavuzu

## Oyuncular

### İlk kez geliyorsan
1. `/hesap bagla osu_kullanici:<adın>` yaz. Lumia sana bir kod verir.
2. Kodu osu! profilindeki **Konum** alanına yapıştır, kaydet.
3. Discord'da **✅ Doğrula**'ya bas. Kodu artık profilinden silebilirsin.

### Maç yapmak
1. `/eslestir` yaz, **1v1** ya da **2v2** seç. 2v2'de takım arkadaşını Lumia bulur.
2. Rakip bulununca kanalda etiketlenirsin, osu!'da lobi daveti gelir. **3 dakika** içinde lobiye gir.
3. Lobide kaptanlar yazar (1v1'de iki oyuncu da kaptandır):

| Aşama | Ne yazılır | Süre |
|---|---|---|
| Havuz oylaması | Havuzun numarası: `2` | 60 sn |
| Roll | Bir şey yazma, Lumia atar | — |
| Ban | Map kodu: `NM1` | 90 sn |
| Pick | Map kodu: `HD2` | 90 sn |
| Map öncesi | Yazma, **Ready**'ye bas | 120 sn |

4. 4 map alan kazanır; 3–3 olursa TB oynanır. Sonuç ve ELO kendiliğinden yazılır.

### Bilmen gerekenler
- Map **oynanırken** lobiden çıkan hemen hükmen kaybeder. Diğer aşamalarda dönmek için 3 dakikan var.
- Sıradan çıkmak: **❌ Kuyruktan çık** ya da `/kuyruk ayril`.
- Maç oynanmayacaksa `/mac iptal` yaz; rakip de onaylarsa ELO değişmez.
- "Çok hızlı kullanıyorsun" uyarısı gelirse yazan saniye kadar bekle.
- Puanın: `/profil` · sıralama: `/siralama` · eski maçlar: `/gecmis`. Hesaplama: [puanlama](puanlama.md).

## Sunucu yöneticileri

"Sunucuyu Yönet" izni gerekir.

1. `/ayarlar eslestirme-kanali` ile duyuruların gideceği kanalı seç.
2. `/havuz ekle` ile en az bir havuz ekle. Ban yapılabilmesi için TB dışında en az 8 map koy.
3. `/havuz liste` ve `/havuz goster` ile kontrol et.
4. Aşağıdaki mesajı kanala sabitle.

### Sabitlenecek mesaj

```
⚔️ Lumia ile osu! ranked
1) /hesap bagla ile osu! hesabını bağla
2) /eslestir yaz, 1v1 veya 2v2 seç
3) osu!'da gelen daveti 3 dakika içinde kabul et
Lobide yalnızca havuz numarasını (2) ve map kodunu (NM1) yazarsın, gerisi Lumia'da.
Takıldıysan: /yardim
```

## Turnuva komutları (varsayılan kapalı)

`.env` içinde `TOURNAMENTS_ENABLED=true` yaz, komutları yeniden kaydet, botu yeniden başlat.

1. `/turnuva olustur` ile formu doldur; duyuruda ⚔️ Katıl / 🚪 Ayrıl butonları çıkar.
2. `/turnuva kayit-kapat`, ardından `/turnuva baslat`. Ağaç kendiliğinden kurulur.
3. Oyuncular `/sonuc bildir` ile skoru yazar, rakip ✅ Onayla'ya basar. Ağaç: `/eslesmeler`.

Turnuvayı yalnızca açan kişi ve sunucu yöneticileri yönetir. Turnuva maçları ELO'yu etkilemez.
