# Sunucuya Kurulum (7/24 çalışma)

Hedef: bilgisayar kapalıyken de çalışan, çökünce ve sunucu yeniden başlayınca kendiliğinden açılan bot.

## Sunucu seçimi

| Seçenek | Artı | Eksi |
|---|---|---|
| **Linux VPS** (Ubuntu/Debian) — önerilen | Kalıcı disk, tam kontrol, aşağıdaki adımlar birebir geçerli | Genelde aylık ücretli |
| Evde sürekli açık bilgisayar / Raspberry Pi | Ek sunucu ücreti yok | Elektrik veya internet kesilirse bot kapanır |

Kalıcı diski olmayan (yeniden başlayınca dosyaları silen) hizmetler **kullanılmaz**: SQLite verisi kaybolur. Sunucunun `irc.ppy.sh:6667` adresine çıkışı açık olmalı.

## 1. Güvenli kullanıcı

Bot root ile çalışmaz.

```bash
sudo adduser --disabled-password --gecos "" lumia
```

SSH'a anahtarla girdiğini **ayrı bir pencerede doğruladıktan sonra** parolayla girişi kapat; önce kapatırsan sunucuya giremeyebilirsin.

```bash
echo "PasswordAuthentication no" | sudo tee /etc/ssh/sshd_config.d/00-lumia.conf
```

```bash
sudo sshd -t && sudo systemctl reload ssh
```

## 2. Node.js 26, Git ve pm2

ARM işlemcide `x64` yerine `arm64` yaz.

```bash
sudo apt-get update && sudo apt-get install -y git curl xz-utils
```

```bash
curl -fsSLO https://nodejs.org/dist/v26.15.1/node-v26.15.1-linux-x64.tar.xz
```

```bash
curl -fsSL https://nodejs.org/dist/v26.15.1/SHASUMS256.txt | grep node-v26.15.1-linux-x64.tar.xz | sha256sum -c
```

`OK` yazmalı. Sonra:

```bash
sudo tar -xJf node-v26.15.1-linux-x64.tar.xz -C /usr/local --strip-components=1
```

```bash
sudo npm install -g pm2@7.1.4
```

## 3. Bot

Buradan sonrası `lumia` kullanıcısıyla:

```bash
sudo -iu lumia
```

```bash
git clone https://github.com/waeif/lumia-osu-.git lumia && cd lumia
```

```bash
npm ci --omit=dev
```

`.env` dosyasını yalnızca sahibi okuyabilir:

```bash
install -m 600 .env.example .env && nano .env
```

Aynı token ile iki bot çalışmasın: **bilgisayarındaki botu kapat**. Mevcut ELO'yu taşımak istiyorsan bilgisayarında `npm run backup` çalıştır, oluşan dosyayı sunucuda `data/lumia.db` olarak kaydet (bot ilk kez başlamadan önce).

```bash
npm run deploy-commands:global
```

Global komutların görünmesi biraz sürebilir. Test sunucusuna ayrıca kaydedilmiş komutlar bu sırada silinir, böylece komutlar iki kez görünmez.

## 4. pm2

```bash
pm2 start ecosystem.config.cjs && pm2 save
```

```bash
pm2 startup
```

`pm2 startup` bir `sudo …` komutu yazdırır; onu sudo yetkisi olan kendi kullanıcınla çalıştır. Sonra sunucuyu bir kez yeniden başlatıp botun açıldığını gör.

## 5. Günlük yedek

`crontab -e` ile (yine `lumia` kullanıcısı) iki satır ekle:

```
PATH=/usr/local/bin:/usr/bin:/bin
17 4 * * * cd /home/lumia/lumia && npm run -s backup >> /home/lumia/yedek.log 2>&1
```

Yedekler `data/backups/` altındadır, son 7'si tutulur. Aynı diskte oldukları için arada bir bilgisayarına da kopyala.

**Geri yükleme:** botu durdur, `data/lumia.db-wal` ve `data/lumia.db-shm` varsa sil, yedeği `data/lumia.db` üzerine kopyala, botu başlat.

## İzleme ve güncelleme

| Komut | Ne yapar |
|---|---|
| `pm2 status` | Durum, yeniden başlama sayısı, RAM/CPU |
| `pm2 logs lumia` | Canlı günlük |
| `pm2 restart lumia` | Yeniden başlatır (`.env` değişince de) |

Güncelleme:

```bash
npm run backup && git pull && npm ci --omit=dev && pm2 restart lumia
```

Komutlar değiştiyse `npm run deploy-commands:global` da çalıştır.

## Son kontrol

- [ ] `pm2 status` → `lumia` **online**, sunucu yeniden başlayınca da
- [ ] `ls -l .env` → `-rw-------`
- [ ] Günlükte `Lumia çevrimiçi` ve `osu! IRC bağlantısı hazır` var
- [ ] Bilgisayarın kapalıyken `/yardim` yanıt veriyor
- [ ] `npm run backup` yedek dosyasını oluşturuyor
