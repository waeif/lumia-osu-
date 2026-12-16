import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../../src/lib/logger.js';

function captureLogger() {
  const lines = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    },
  });
  return { logger: createLogger(stream), lines };
}

describe('logger', () => {
  it('gizli alanları maskeler', () => {
    const { logger, lines } = captureLogger();
    logger.info(
      {
        token: 'gizli-1',
        config: { discordToken: 'gizli-2', osuClientSecret: 'gizli-3' },
        headers: { authorization: 'Bearer gizli-4' },
        osu: { access_token: 'gizli-5', client_secret: 'gizli-6' },
        userId: '123',
      },
      'deneme',
    );
    const output = lines.join('');
    for (const secret of ['gizli-1', 'gizli-2', 'gizli-3', 'gizli-4', 'gizli-5', 'gizli-6']) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain('[GİZLİ]');
    expect(output).toContain('"userId":"123"');
  });
});
