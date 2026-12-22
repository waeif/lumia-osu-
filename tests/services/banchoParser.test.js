import { describe, expect, it } from 'vitest';
import {
  lobbyIdOf,
  parseBanchoMessage,
  sameUser,
  userKey,
} from '../../src/services/banchoParser.js';

/** Gerçek BanchoBot mesajları (osu! multiplayer lobilerinden, adlar değiştirilmiş). */
describe('parseBanchoMessage — gerçek BanchoBot mesajları', () => {
  it.each([
    [
      'Created the tournament match https://osu.ppy.sh/mp/110457193 Lumia #12: oyuncu1 vs oyuncu2',
      { type: 'created', lobbyId: 110457193, title: 'Lumia #12: oyuncu1 vs oyuncu2' },
    ],
    [
      'You cannot create any more tournament matches. Please close any previous tournament matches you have open.',
      { type: 'createLimit' },
    ],
    ['oyuncu1 joined in slot 1.', { type: 'joined', name: 'oyuncu1', slot: 1, team: null }],
    [
      'Cool Player joined in slot 3 for team blue.',
      { type: 'joined', name: 'Cool Player', slot: 3, team: 'blue' },
    ],
    [
      '-[Kuro]- joined in slot 2 for team red.',
      { type: 'joined', name: '-[Kuro]-', slot: 2, team: 'red' },
    ],
    ['oyuncu1 moved to slot 4', { type: 'moved', name: 'oyuncu1', slot: 4 }],
    ['Cool Player changed to Blue', { type: 'teamChanged', name: 'Cool Player', team: 'blue' }],
    ['oyuncu2 left the game.', { type: 'left', name: 'oyuncu2' }],
    ['oyuncu1 became the host.', { type: 'hostChanged', name: 'oyuncu1' }],
    ['All players are ready', { type: 'allReady' }],
    ['The match has started!', { type: 'matchStarted' }],
    ['The match has finished!', { type: 'matchFinished' }],
    ['Aborted the match', { type: 'aborted' }],
    [
      'oyuncu1 finished playing (Score: 834521, PASSED).',
      { type: 'playerFinished', name: 'oyuncu1', score: 834521, passed: true },
    ],
    [
      'Cool Player finished playing (Score: 0, FAILED).',
      { type: 'playerFinished', name: 'Cool Player', score: 0, passed: false },
    ],
    ['oyuncu1 rolls 57 point(s)', { type: 'roll', name: 'oyuncu1', value: 57 }],
    ['Cool Player rolls 100 point(s)', { type: 'roll', name: 'Cool Player', value: 100 }],
    [
      'Beatmap changed to: xi - Blue Zenith [FOUR DIMENSIONS] (https://osu.ppy.sh/b/658127)',
      { type: 'beatmapChanged', beatmapId: 658127, title: 'xi - Blue Zenith [FOUR DIMENSIONS]' },
    ],
    [
      'Changed beatmap to https://osu.ppy.sh/b/658127 xi - Blue Zenith [FOUR DIMENSIONS]',
      { type: 'beatmapChanged', beatmapId: 658127, title: 'xi - Blue Zenith [FOUR DIMENSIONS]' },
    ],
    ['Invited oyuncu2 to the room', { type: 'invited', name: 'oyuncu2' }],
    ['User not found', { type: 'userNotFound' }],
    ['Closed the match', { type: 'closed' }],
  ])('%s', (text, expected) => {
    expect(parseBanchoMessage(text)).toEqual(expected);
  });

  it('tanınmayan veya oyuncu benzeri metinler null', () => {
    for (const text of [
      'Room name: Lumia #12, History: https://osu.ppy.sh/mp/110457193',
      'Team mode: TeamVs, Win condition: ScoreV2',
      'Slot 1  Not Ready https://osu.ppy.sh/u/5001 oyuncu1',
      'oyuncu1 rolls lots point(s)',
      '',
      null,
    ]) {
      expect(parseBanchoMessage(text)).toBeNull();
    }
  });
});

describe('ad karşılaştırma ve kanal', () => {
  it('BanchoBot adı (boşluklu) ile IRC takma adı (alt çizgili) aynı kişi', () => {
    expect(sameUser('Cool Player', 'cool_player')).toBe(true);
    expect(sameUser('oyuncu1', 'oyuncu2')).toBe(false);
    expect(userKey(' Cool Player ')).toBe('cool_player');
  });

  it('lobbyIdOf: yalnızca #mp_<sayı>', () => {
    expect(lobbyIdOf('#mp_110457193')).toBe(110457193);
    expect(lobbyIdOf('#osu')).toBeNull();
    expect(lobbyIdOf('#mp_12x')).toBeNull();
  });
});
