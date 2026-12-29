/**
 * Son savunma hattı: hiçbir yerde yakalanmamış hatalar botu düşürmez, günlüğe yazılır.
 *
 * Yakalanmamış istisnalar kısa sürede üst üste gelirse sorun geçici değildir: `onFatal` çağrılır,
 * bot düzgün kapanır (lobiler ve veritabanı) ve pm2 temiz bir kopya başlatır. Böylece bozuk
 * durumda çalışmayı sürdürmez.
 */

/** Bu pencere içinde bu kadar istisna olursa bot yeniden başlatılmak üzere kapanır. */
export const FATAL_LIMIT = 5;
export const FATAL_WINDOW_MS = 60_000;

/**
 * @param {object} deps
 * @param {import('pino').Logger} deps.logger
 * @param {() => void} deps.onFatal En fazla bir kez çağrılır
 * @param {Pick<NodeJS.Process, 'on'>} [deps.target] Testte sahte process
 * @param {() => number} [deps.now]
 */
export function installProcessGuards({ logger, onFatal, target = process, now = Date.now }) {
  /** @type {number[]} */
  let recent = [];
  let fatal = false;

  target.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'Yakalanmamış Promise hatası');
  });

  target.on('uncaughtException', (error) => {
    logger.error({ err: error }, 'Yakalanmamış istisna');
    const at = now();
    recent = [...recent.filter((t) => at - t < FATAL_WINDOW_MS), at];
    if (recent.length < FATAL_LIMIT || fatal) return;
    fatal = true;
    logger.fatal(
      { count: recent.length },
      'Art arda istisna: bot yeniden başlatılmak için kapanıyor',
    );
    onFatal();
  });
}
