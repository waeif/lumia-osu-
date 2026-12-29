/**
 * pm2 ayarı (sunucuda): pm2 start ecosystem.config.cjs
 * Kurulum adımları: docs/kurulum-sunucu.md
 */
module.exports = {
  apps: [
    {
      name: 'lumia',
      script: 'src/index.js',
      cwd: __dirname,
      node_args: '--env-file=.env',
      // Tek kopya: aynı token ile iki bot çalışırsa her komut iki kez işlenir.
      instances: 1,
      exec_mode: 'fork',
      // Çökmede yeniden başlatır; sürekli çökerse araları giderek açar (en fazla 15 sn).
      autorestart: true,
      exp_backoff_restart_delay: 200,
      max_memory_restart: '400M',
      // Kapanırken açık osu! lobileri kapatılır; pm2'nin varsayılan 1,6 sn'si buna yetmez.
      kill_timeout: 10_000,
      time: true,
    },
  ],
};
