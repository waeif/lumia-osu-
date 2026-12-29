import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FATAL_LIMIT, FATAL_WINDOW_MS, installProcessGuards } from '../../src/lib/processGuards.js';

let target, logger, onFatal, at;
beforeEach(() => {
  target = new EventEmitter();
  logger = { error: vi.fn(), fatal: vi.fn() };
  onFatal = vi.fn();
  at = 0;
  installProcessGuards({ logger, onFatal, target, now: () => at });
});

describe('installProcessGuards', () => {
  it('tek istisna ve Promise hatası günlüğe yazılır, bot kapanmaz', () => {
    const error = new Error('beklenmedik');
    target.emit('uncaughtException', error);
    target.emit('unhandledRejection', error);
    expect(logger.error).toHaveBeenCalledTimes(2);
    expect(logger.error.mock.calls[0][0]).toEqual({ err: error });
    expect(onFatal).not.toHaveBeenCalled();
  });

  it('kısa sürede art arda istisna: bir kez kapanış istenir', () => {
    for (let i = 0; i < FATAL_LIMIT + 3; i++) target.emit('uncaughtException', new Error('x'));
    expect(onFatal).toHaveBeenCalledOnce();
  });

  it('seyrek istisnalar birikmez', () => {
    for (let i = 0; i < FATAL_LIMIT * 2; i++) {
      target.emit('uncaughtException', new Error('x'));
      at += FATAL_WINDOW_MS / 2;
    }
    expect(onFatal).not.toHaveBeenCalled();
  });
});
