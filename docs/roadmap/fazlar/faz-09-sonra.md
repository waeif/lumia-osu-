# Faz 09 — Sonra

Teslim ölçütü değildir. Faz 01–08 bitmeden bu dosya açılmaz. Bir oturumda tek kutu seçilir.

- **Amaç:** Onaylı çekirdeğin dışında kalan ürün fikirlerini, çekirdeği bozmadan sıraya koymak.
- **Bağımlılık:** Faz 08 kabulü.
- **Bu fazda yok:** Çekirdek komutların yeniden tasarımı. Seçilmeyen kutular.
- **Bitti sayılma:** Seçilen tek kutunun kendi kabulü sağlanır. Diğer kutular açık kalabilir.

## Kutular

- [ ] **Çoklu sunucu.** `DISCORD_GUILD_ID` tekilliği kalkar. Her tablo sunucu kimliği taşır (turnuvalar taşır; oyuncu ve puan için kural yaz). Komutlar sunucu dışına sızmaz. Kabul: iki sunucunun turnuvası birbirine karışmaz.
- [ ] **Çift eleme.** Ayrı tablo. Tek eleme kodu silinmez. Kabul: bir mağlubiyet elenmez, ikincisi eler. `src/bracket.js` tek eleme testleri durur.
- [ ] **Takım.** İki kişilik takım kaydı. ELO takıma yazılmaz; kutu onu istemez. Kabul: takım dağılmadan turnuva biter, tek oyuncu katılımı reddedilir.
- [ ] **Mappool.** Havuz adı ve beatmap kimliği listesi, maç kartında gösterilir. Skor otomatik çekilmez. Kabul: organizatör olmayan havuzu değiştiremez.
- [ ] **Seri başı.** Ağaç kurulurken bağlı profilin pp sırası tohumu değiştirir. Rastgele tohum seçeneği durur. Kabul: faz 05 testleri tohum verilince aynı sonucu verir.
- [ ] **Uzun istatistik.** `/gecmis` sayfalı maç listesi. Yeni puan formülü yok. Kabul: başka oyuncunun gizlenmiş doğrulama kodu listede yoktur.
- [ ] **OAuth kod akışı.** Geri çağırma adresi ve kullanıcı jetonu ister. Bu kutu küçük bir HTTP yüzeyi açar; ayrı güvenlik notu (state, HTTPS, jetonu loglamama) yazılmadan başlanmaz. Profil kodu doğrulaması durur.
- [ ] **Web panel.** Bu deponun teslimi değildir. Ayrı depo kararı. Burada yalnızca “yapılacak” işareti durur, kod açılmaz.
