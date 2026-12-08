# Faz 02 — Veritabanı

- **Amaç:** SQLite dosyası bot yeniden açılınca durur. Yazmalar parametrelidir. Yetki ve önemli işlemler denetim günlüğüne düşer.
- **Bağımlılık:** Faz 01 (`config`, `log`, hata kapısı).
- **Bu fazda yok:** osu! HTTP çağrısı, turnuva komutları, eşleşme, ELO, ORM.
- **Bitti sayılma:** `data/lumia.db` oluşur, yeniden başlatınca denetim satırı durur, `*.db` gitte yoktur, kullanıcı girdisi SQL metnine yapıştırılmaz, yetkisiz `/durum` denemesi denetim satırı yazar.

Sürüm: `better-sqlite3` 13.2.0, [02-teknolojiler.md](../02-teknolojiler.md).

## Bağlantı

- [ ] `src/db.js` tek bağlantı açar: `data/lumia.db`.
- [ ] Açılışta `journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000`.
- [ ] İkinci bir `new Database` yok. Testler aynı modülü kullanır veya `:memory:` için ayrı fabrika; üretim yolu tektir.
- [ ] `SIGINT` bağlantıyı kapatır (faz 01 kapanışına eklenir).
- [ ] `.gitignore` içine `data/` ve `*.db`.

## Kimlik ve göç

- [ ] Discord ve osu! kimlikleri `TEXT`. Sayı sütunu yok.
- [ ] `migrations/` altında numaralı SQL. `schema_migrations(version TEXT PRIMARY KEY)` uygulananı atlar.
- [ ] `001_audit.sql`: `audit_log(id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor_discord_id TEXT NOT NULL, action TEXT NOT NULL, target TEXT, detail TEXT)`.
- [ ] `src/audit.js` `yaz(actor, action, target, detail)`. `detail` düz metin veya JSON dizgisi. Sorgu `?` ile bağlı.

## Yazma kuralı

- [ ] Depo fonksiyonları dizi birleştirerek SQL kurmaz.
- [ ] Çok adımlı yazma `db.transaction`.
- [ ] `node --test`: göç iki kez çalışınca hata vermez; satır ekle, bağlantıyı kapat, aç, satır durur.

## Kapıya bağla

- [ ] Faz 01 `/durum` reddi `audit_log` satırı yazar (`action=yetkisiz`).
- [ ] Kullanıcıya gösterilen hata metni değişmez. Günlük ham SQL hatasını kullanıcıya basmaz.

## Hız

- [ ] Denetim okuması için indeks gerekmez; tablo bu fazda küçük.
- [ ] Sonraki fazlar kendi yabancı anahtarlarına indeks ekler. Bu faz genel indeks denemesi yapmaz.

## Demo

- [ ] Botu durdur, `data/lumia.db` duruyor, tekrar aç, yetkisiz deneme sayısı artmış.
- [ ] `git status` veritabanı dosyasını göstermez.
