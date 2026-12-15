# Faz 9 — İstatistik ve Maç Geçmişi Komutları ⬜

**Hedef:** Veritabanında zaten biriken maç ve puan verisinden oyunculara ve organizatörlere anlamlı istatistikler göstermek. Yeni tablo gerekmez; yalnızca okuma sorguları ve yeni komutlar eklenir.
**Ön koşullar:** Faz 7 (puanlama ve `rating_history`), Faz 8 (yetki ve hata altyapısı).

> Bu özellik, proje önerisindeki "zaman kalırsa eklenecek özellikler" listesinden ("Gelişmiş istatistik ve maç geçmişi komutları") alınarak ayrı bir faza dönüştürülmüştür.

## Görevler (TODO)

- [ ] `services/stats.js`: Discord'dan bağımsız saf fonksiyonlar + birim testleri
  - [ ] Toplam maç, galibiyet, mağlubiyet, kazanma oranı
  - [ ] En uzun galibiyet serisi ve şu anki seri
  - [ ] En yüksek ELO ve tarihi
  - [ ] Katıldığı turnuva sayısı, şampiyonluk sayısı, en iyi derece
- [ ] `db/repositories/statsRepository.js`: tek JOIN'li okuma sorguları (yalnızca `guild_id` ile sınırlı)
- [ ] `/istatistik [kullanici]`: oyuncunun istatistik kartı
- [ ] `/kafa-kafaya <oyuncu1> <oyuncu2>`: iki oyuncunun birbirine karşı maç sayısı ve skoru
- [ ] `/gecmis` komutunu genişlet: sayfalama (◀ ▶ butonları) ve turnuvaya göre filtre seçeneği
- [ ] `/turnuva ozet <turnuva>`: tamamlanmış turnuvanın şampiyonu, finalist, toplam maç, en büyük sürpriz (ELO farkı en yüksek galibiyet)
- [ ] `/sunucu-istatistik`: sunucudaki toplam oyuncu, turnuva, maç sayısı ve en aktif 5 oyuncu
- [ ] Hiç maçı olmayan oyuncu ve boş sunucu durumları için anlaşılır mesajlar
- [ ] Yeni komutların `docs/komutlar.md` ve `/yardim` içine eklenmesi

## 4 İlke Kontrolü

- **Güvenlik:** Yalnızca okuma yapan komutlar; tüm sorgular parametreli ve `guild_id` ile sınırlı, bir sunucunun istatistiği başka sunucuda görünmez; `kullanici` parametresi yalnızca Discord kullanıcı seçicisinden alınır.
- **Performans:** İstatistikler tek sorguda hesaplanır (döngü içinde sorgu yok); `matches(player1_id)`, `matches(player2_id)`, `rating_history(player_id)` indeksleri eklenir; geçmiş listesi sayfa başına 10 kayıt; komut yanıtı < 1 sn.
- **UX:** Oyuncu kendi istatistiği için parametre girmek zorunda değil; boş durumda "Henüz maç oynamadın, `/turnuva katil` ile başla" gibi yönlendirme; sayfa butonları süresi dolunca devre dışı kalır.
- **Arayüz Tasarımı:** İstatistik kartı ortak embed şablonuyla; sayılar satır içi alanlarda yan yana; galibiyet serisi 🔥, şampiyonluk 🏆 ile; kafa kafaya karşılaştırmada iki oyuncu iki sütunda hizalı.

## Kabul Kriterleri

- [ ] `/istatistik` bir oyuncunun maç, galibiyet, oran ve seri bilgisini doğru gösteriyor (test verisiyle elle hesaplananla aynı)
- [ ] `/kafa-kafaya` hiç karşılaşmamış iki oyuncuda çökmeden bilgi mesajı veriyor
- [ ] `stats.js` birim testleri geçiyor
