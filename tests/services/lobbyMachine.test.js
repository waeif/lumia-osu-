import { describe, expect, it } from 'vitest';
import {
  JOIN_TIMEOUT_MS,
  POOL_CHOICES,
  createLobbyState,
  lobbyTitle,
  resolveVote,
  step,
} from '../../src/services/lobbyMachine.js';

/** Sırayla verilen değerleri döndüren sahte rastgele. */
const seq = (...values) => {
  const queue = [...values];
  return () => {
    if (queue.length === 0) throw new Error('rastgele değer bitti');
    return queue.shift();
  };
};
const never = () => {
  throw new Error('rastgele kullanılmamalı');
};

const match1v1 = {
  id: 12,
  mode: '1v1',
  players: [
    { playerId: 1, osuUsername: 'Cool Player', team: 1, eloBefore: 1000 },
    { playerId: 2, osuUsername: 'oyuncu2', team: 2, eloBefore: 1100 },
  ],
};
const match2v2 = {
  id: 13,
  mode: '2v2',
  players: [
    { playerId: 1, osuUsername: 'a1', team: 1, eloBefore: 1200 },
    { playerId: 2, osuUsername: 'a2', team: 1, eloBefore: 1000 },
    { playerId: 3, osuUsername: 'b1', team: 2, eloBefore: 1150 },
    { playerId: 4, osuUsername: 'b2', team: 2, eloBefore: 950 },
  ],
};
const POOLS = [
  { id: 1, name: 'Kolay', elo: 800 },
  { id: 2, name: 'Orta', elo: 1050 },
  { id: 3, name: 'Zor', elo: 1300 },
  { id: 4, name: 'Çok zor', elo: 1600 },
  { id: 5, name: 'Efsane', elo: 2500 },
  { id: 6, name: 'Başlangıç', elo: 400 },
  { id: 7, name: 'Uzman', elo: 2000 },
];

const bancho = (event) => ({ type: 'bancho', event });
const joined = (name, slot = 1) => bancho({ type: 'joined', name, slot, team: null });
const chat = (from, text) => ({ type: 'chat', from, text });
const roll = (name, value) => bancho({ type: 'roll', name, value });

/** Olayları sırayla uygular; tüm eylemleri toplar. */
function run(state, events, random = never) {
  const actions = [];
  let s = state;
  for (const event of events) {
    const out = step(s, typeof event === 'function' ? event(s) : event, random);
    s = out.state;
    actions.push(...out.actions);
  }
  return { state: s, actions };
}
const says = (actions) => actions.filter((a) => a.type === 'say').map((a) => a.text);
const timeout = (s) => ({ type: 'timeout', token: s.timerToken });

describe('başlangıç', () => {
  it('kaptanlar takımın en yüksek ELO’lusu; maç ELO’su ortalama; en yakın havuzlar', () => {
    const s = createLobbyState({ match: match2v2, pools: POOLS });
    expect(s.players.filter((p) => p.captain).map((p) => p.name)).toEqual(['a1', 'b1']);
    expect(s.matchElo).toBe(1075);
    expect(s.choices.map((p) => p.name)).toEqual([
      'Orta',
      'Zor',
      'Kolay',
      'Çok zor',
      'Başlangıç',
      'Uzman',
    ]); // en uzak (Efsane) dışarıda
    expect(s.choices).toHaveLength(POOL_CHOICES);
    expect(lobbyTitle(s)).toBe('Lumia #13: (a1) vs (b1)');
    expect(lobbyTitle(createLobbyState({ match: match1v1, pools: [] }))).toBe(
      'Lumia #12: Cool Player vs oyuncu2',
    );
  });
});

describe('lobi açılışı ve katılma', () => {
  it('1v1: !mp set 0 3 2 (HeadToHead, ScoreV2), herkes davet, 3 dk zamanlayıcı', () => {
    const { state, actions } = run(createLobbyState({ match: match1v1, pools: POOLS }), [
      { type: 'created', lobbyId: 555 },
    ]);
    expect(state).toMatchObject({ phase: 'katilma', lobbyId: 555 });
    expect(actions[0]).toEqual({ type: 'persistLobby', lobbyId: 555 });
    expect(says(actions).slice(0, 3)).toEqual([
      '!mp set 0 3 2',
      '!mp invite cool_player',
      '!mp invite oyuncu2',
    ]);
    expect(actions).toContainEqual({ type: 'timer', ms: JOIN_TIMEOUT_MS, token: 1 });
  });

  it('2v2: !mp set 2 3 4 (TeamVs) ve katılanlara takım rengi', () => {
    const { actions } = run(createLobbyState({ match: match2v2, pools: POOLS }), [
      { type: 'created', lobbyId: 1 },
      joined('a2'),
      joined('b1'),
    ]);
    expect(says(actions)).toContain('!mp set 2 3 4');
    expect(says(actions)).toContain('!mp team a2 red');
    expect(says(actions)).toContain('!mp team b1 blue');
  });

  it('maçta olmayan katılanı yok sayar; adlar boşluk/alt çizgi ve harf duyarsız', () => {
    const { state } = run(createLobbyState({ match: match1v1, pools: POOLS }), [
      { type: 'created', lobbyId: 1 },
      joined('yabanci'),
      joined('COOL PLAYER'),
    ]);
    expect(state.players.map((p) => p.joined)).toEqual([true, false]);
    expect(state.phase).toBe('katilma');
  });

  it('herkes gelince oylama başlar; seçenekler lobiye yazılır', () => {
    const { state, actions } = run(createLobbyState({ match: match1v1, pools: POOLS }), [
      { type: 'created', lobbyId: 1 },
      joined('Cool Player'),
      joined('oyuncu2', 2),
    ]);
    expect(state.phase).toBe('havuz_oylama');
    expect(says(actions).at(-1)).toBe(
      'Herkes geldi. Kaptanlar havuz numarası yazsın (60 sn): 1) Orta [1050] · 2) Kolay [800] · 3) Zor [1300] · 4) Çok zor [1600] · 5) Başlangıç [400] · 6) Uzman [2000]',
    );
  });

  it('3 dk dolunca gelmeyen taraf hükmen kaybeder; lobi kapanır', () => {
    const { state, actions } = run(createLobbyState({ match: match1v1, pools: POOLS }), [
      { type: 'created', lobbyId: 1 },
      joined('oyuncu2'),
      timeout,
    ]);
    expect(state.phase).toBe('bitti');
    expect(actions).toContainEqual({ type: 'forfeit', winnerTeam: 2 });
    expect(actions).toContainEqual({ type: 'close' });
  });

  it('2v2: takımdan biri eksikse o takım hükmen kaybeder', () => {
    const { actions } = run(createLobbyState({ match: match2v2, pools: POOLS }), [
      { type: 'created', lobbyId: 1 },
      joined('a1'),
      joined('a2'),
      joined('b1'),
      timeout,
    ]);
    expect(actions).toContainEqual({ type: 'forfeit', winnerTeam: 1 });
  });

  it('iki taraf da gelmezse iptal (ELO değişmez); gelen ama çıkan sayılmaz', () => {
    const { actions } = run(createLobbyState({ match: match1v1, pools: POOLS }), [
      { type: 'created', lobbyId: 1 },
      joined('oyuncu2'),
      bancho({ type: 'left', name: 'oyuncu2' }),
      timeout,
    ]);
    expect(actions.find((a) => a.type === 'cancel')).toMatchObject({ type: 'cancel' });
    expect(actions.some((a) => a.type === 'forfeit')).toBe(false);
  });

  it('eski zamanlayıcı olayı yok sayılır', () => {
    const { state, actions } = run(createLobbyState({ match: match1v1, pools: POOLS }), [
      { type: 'created', lobbyId: 1 },
      joined('Cool Player'),
      joined('oyuncu2'),
      { type: 'timeout', token: 1 }, // katılma zamanlayıcısı
    ]);
    expect(state.phase).toBe('havuz_oylama');
    expect(actions.some((a) => a.type === 'forfeit' || a.type === 'cancel')).toBe(false);
  });
});

/** Herkesin katıldığı, oylamadaki durum. */
const voting = (match = match1v1, pools = POOLS) =>
  run(createLobbyState({ match, pools }), [
    { type: 'created', lobbyId: 1 },
    ...match.players.map((p) => joined(p.osuUsername)),
  ]).state;

describe('havuz oylaması (kabul kriteri)', () => {
  it('iki kaptan aynı numarayı yazarsa o havuz (rastgele kullanılmaz)', () => {
    const { state, actions } = run(
      voting(),
      [chat('Cool_Player', '2'), chat('oyuncu2', ' 2 ')],
      never,
    );
    expect(state.pool).toEqual({ id: 1, name: 'Kolay', elo: 800 });
    expect(actions).toContainEqual({ type: 'persistPool', poolId: 1 });
    expect(state.phase).toBe('roll');
  });

  it('farklı numaralar: ikisinden biri rastgele (0 → ilk kaptanınki, 0.99 → ikincininki)', () => {
    expect(
      run(voting(), [chat('Cool_Player', '1'), chat('oyuncu2', '2')], seq(0.1)).state.pool.id,
    ).toBe(2);
    expect(
      run(voting(), [chat('Cool_Player', '1'), chat('oyuncu2', '2')], seq(0.9)).state.pool.id,
    ).toBe(1);
  });

  it('kaptan oyunu değiştirebilir; geçersiz numara ve maçta olmayanın oyu yok sayılır', () => {
    const { state } = run(voting(), [
      chat('Cool_Player', '1'),
      chat('Cool_Player', '4'),
      chat('oyuncu2', '9'),
      chat('oyuncu2', '0'),
      chat('oyuncu2', '2 lütfen'),
      chat('yabanci', '1'),
    ]);
    expect(state.votes).toEqual({ 1: 3, 2: null });
    expect(state.phase).toBe('havuz_oylama');
  });

  it('2v2: yalnızca kaptanların oyu sayılır', () => {
    const { state } = run(voting(match2v2), [chat('a2', '1'), chat('b2', '1')]);
    expect(state.votes).toEqual({ 1: null, 2: null });
  });

  it('süre dolarsa tek oy verenin havuzu; kimse vermezse rastgele', () => {
    expect(run(voting(), [chat('oyuncu2', '2'), timeout], never).state.pool.id).toBe(1);
    expect(run(voting(), [timeout], seq(0.99)).state.pool.id).toBe(7);
  });

  it('havuz yoksa veya tek havuz varsa oylama atlanır', () => {
    expect(voting(match1v1, []).phase).toBe('roll');
    const single = voting(match1v1, [POOLS[0]]);
    expect(single).toMatchObject({ phase: 'roll', pool: POOLS[0] });
  });

  it('resolveVote kuralı', () => {
    const base = { choices: POOLS.slice(0, 3) };
    expect(resolveVote({ ...base, votes: { 1: 2, 2: 2 } }, never).index).toBe(2);
    expect(resolveVote({ ...base, votes: { 1: 0, 2: 1 } }, seq(0.4)).index).toBe(0);
    expect(resolveVote({ ...base, votes: { 1: 0, 2: 1 } }, seq(0.6)).index).toBe(1);
    expect(resolveVote({ ...base, votes: { 1: null, 2: 1 } }, never).index).toBe(1);
    expect(resolveVote({ ...base, votes: { 1: null, 2: null } }, seq(0.5)).index).toBe(1);
  });
});

const rolling = () => run(voting(), [chat('Cool_Player', '1'), chat('oyuncu2', '1')]).state;

describe('roll (kabul kriteri)', () => {
  it('kaptanlar !roll yazar, BanchoBot sonucu okunur; yüksek atan ilk seçimi yapar', () => {
    const { state, actions } = run(rolling(), [
      chat('Cool_Player', '!roll'),
      roll('Cool Player', 42),
      chat('oyuncu2', '!roll 100'),
      roll('oyuncu2', 87),
    ]);
    expect(state).toMatchObject({ phase: 'hazir', rolls: { 1: 42, 2: 87 }, firstPickTeam: 2 });
    expect(actions).toContainEqual({
      type: 'persistRolls',
      team1Roll: 42,
      team2Roll: 87,
      firstPickTeam: 2,
    });
    expect(says(actions).at(-1)).toContain('İlk seçimi oyuncu2 yapar');
  });

  it('eşitlikte tekrar istenir', () => {
    const { state, actions } = run(rolling(), [
      chat('Cool_Player', '!roll'),
      roll('Cool Player', 50),
      chat('oyuncu2', '!roll'),
      roll('oyuncu2', 50),
    ]);
    expect(state).toMatchObject({ phase: 'roll', rolls: { 1: null, 2: null } });
    expect(says(actions)).toContain('Berabere (50). Kaptanlar tekrar !roll yazsın.');
    const again = run(state, [
      chat('Cool_Player', '!roll'),
      roll('Cool Player', 3),
      chat('oyuncu2', '!roll'),
      roll('oyuncu2', 2),
    ]).state;
    expect(again).toMatchObject({ phase: 'hazir', firstPickTeam: 1 });
  });

  it('hile yok: !roll yazmadan, !roll 1000 ile, ikinci kez veya başkası attığında sayılmaz', () => {
    const { state } = run(rolling(), [
      roll('Cool Player', 99), // !roll yazmadı
      chat('Cool_Player', '!roll 1000'),
      roll('Cool Player', 900),
      chat('Cool_Player', '!roll'),
      roll('Cool Player', 150), // 100 üstü
      roll('Cool Player', 10),
      roll('Cool Player', 95), // ikinci roll
      chat('yabanci', '!roll'),
      roll('yabanci', 100),
    ]);
    expect(state.rolls).toEqual({ 1: 10, 2: null });
  });

  it('süre dolarsa eksik roll bot adına rastgele; oyuncunun roll’u korunur', () => {
    const { state, actions } = run(
      rolling(),
      [chat('oyuncu2', '!roll'), roll('oyuncu2', 30), timeout],
      seq(0.295, 0.8),
    ); // ilk deneme 30 (eşit) → yeniden: 81
    expect(state.rolls).toEqual({ 1: 81, 2: 30 });
    expect(state.firstPickTeam).toBe(1);
    expect(says(actions)).toContain('Cool Player adına Lumia attı: 81');
  });

  it('kimse atmazsa ikisi de bot adına', () => {
    const { state } = run(rolling(), [timeout], seq(0.5, 0.1));
    expect(state).toMatchObject({ phase: 'hazir', rolls: { 1: 51, 2: 11 }, firstPickTeam: 1 });
  });
});

describe('lobi kapanması', () => {
  it('BanchoBot "Closed the match": slot bırakılır, sonraki olaylar yok sayılır', () => {
    const { state, actions } = run(voting(), [
      bancho({ type: 'closed' }),
      chat('Cool_Player', '1'),
    ]);
    expect(state.phase).toBe('bitti');
    expect(actions).toContainEqual({ type: 'release' });
    expect(state.votes).toEqual({ 1: null, 2: null });
  });
});
