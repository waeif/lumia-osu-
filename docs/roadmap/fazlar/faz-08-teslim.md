# Faz 08 — Teslim

- **Amaç:** Onaylı başarı ölçütleri gerçek sunucuda gösterilir. Kurulum yazısı başka bir makinede botu ayağa kaldırır. Testler tek komutla koşar.
- **Bağımlılık:** Faz 01–06 zorunlu. Faz 07 kodlandıysa o senaryo da koşar.
- **Bu fazda yok:** Yeni komut ailesi, faz 09 özellikleri, web, ücretli barındırma araştırması.
- **Bitti sayılma:** `npm test` ve `npm run lint` temiz. Aşağıdaki canlı liste bir sunucuda işaretli. README kurulum, ortam değişkeni ve komutları anlatır. Repoda `.env` ve `*.db` yoktur.

## Test

- [ ] `package.json`: `"test": "node --test"`.
- [ ] Eksik kalan saf fonksiyon testleri tamamlanır: yetki (faz 01), göç (faz 02), ağaç (faz 05), sonuç (faz 06), puan (faz 07 varsa).
- [ ] Yeni özellik eklenmez. Kırık test, ilgili fazın kabulüne göre düzeltilir.

## Canlı liste

Öğretmen senaryosu. Her satır bir oturumda gösterilir.

- [ ] Bot çevrimiçi, `/ping` yanıtlar.
- [ ] Oyuncu osu! hesabını kodla bağlar.
- [ ] Süreç kapanıp açılınca profil durur.
- [ ] Organizatör turnuva açar. Başka rol açamaz.
- [ ] İki veya daha fazla bağlı oyuncu katılır. Bağsız oyuncu katılamaz.
- [ ] Başlatınca ağaç, kayıtlı oyuncularla kurulur. Bye varsa üst turda görünür.
- [ ] Uyuşan sonuç kaydolur, kazanan ilerler.
- [ ] Faz 07 varsa puanlar güncellenir ve `/siralama` değişir.
- [ ] Yetkisiz `/sonuc duzelt` ve `/turnuva olustur` reddedilir.
- [ ] Boş parametre veya olmayan maç süreci düşürmez; çağırana Türkçe uyarı gider.

## Kurulum yazısı

- [ ] `README.md` mevcut cümlesi durur. Üzerine kurulum eklenir: Node.js 26.14.0, `npm install`, `.env.example` kopyası, davet, `node src/index.js`.
- [ ] Komut tablosu: ad, kim kullanır, tek cümle.
- [ ] Gizli anahtarın repoya konmayacağı yazılır.
- [ ] Sürekli açık tutmak için tek süreç notu (örnek: `systemd` birimi veya açık terminal). Sunumda terminal yeter. Ayrı bir bulut araştırması yok.

## Son kontrol

- [ ] `git grep` ile token benzeri dize yok. `.env` izlenmiyor.
- [ ] Embed rengi yalnızca `src/ui/embed.js` içinde.
- [ ] Yönetici yetkisi istenmemiş.
- [ ] `data/lumia.db` commitlenmemiş.

## Demo

- [ ] Temiz bir klon, README adımları, canlı listenin tamamı.
