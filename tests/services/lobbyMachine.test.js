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

/** Test havuzu: NM1–5, HD1–2, HR1–2, DT1–2, FM1 (12) + TB. */
const SLOTS = [
  'NM1',
  'NM2',
  'NM3',
  'NM4',
  'NM5',
  'HD1',
  'HD2',
  'HR1',
  'HR2',
  'DT1',
  'DT2',
  'FM1',
  'TB',
];
const mapsOf = (poolId, slots = SLOTS) =>
  slots.map((slot, i) => ({
    slot,
    beatmapId: poolId * 1000 + i + 1,
    artist: 'A',
    title: `T${i + 1}`,
    version: 'V',
  }));
const loadMaps = (poolId) => mapsOf(poolId);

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
const voting = (match = match1v1, pools = POOLS, maps = loadMaps) =>
  run(createLobbyState({ match, pools, loadMaps: maps }), [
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
    expect(state.pool).toMatchObject({ id: 1, name: 'Kolay', elo: 800 });
    expect(state.pool.maps).toHaveLength(SLOTS.length);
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
    // Roll'u kaybeden (1. oyuncu) önce banlar.
    expect(state).toMatchObject({
      phase: 'ban',
      turn: 1,
      rolls: { 1: 42, 2: 87 },
      firstPickTeam: 2,
    });
    expect(actions).toContainEqual({
      type: 'persistRolls',
      team1Roll: 42,
      team2Roll: 87,
      firstPickTeam: 2,
    });
    expect(says(actions)).toContain('Roll: 42 - 87. İlk seçimi oyuncu2 yapar.');
    expect(says(actions).at(-1)).toMatch(/^Cool Player ban yazsın \(90 sn\)/);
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
    expect(again).toMatchObject({ phase: 'ban', turn: 2, firstPickTeam: 1 });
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
    expect(state).toMatchObject({ phase: 'ban', rolls: { 1: 51, 2: 11 }, firstPickTeam: 1 });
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
    expect(actions).toContainEqual({ type: 'cancel', reason: 'osu! lobisi maç bitmeden kapandı.' });
    expect(state.votes).toEqual({ 1: null, 2: null });
  });
});

// ─── Faz 9: ban / pick / skor ─────────────────────────────────────────────────────────────

/** Roll bitti: Cool Player 42, oyuncu2 87 → ilk pick oyuncu2, önce Cool Player banlar. */
const drafting = (base = rolling()) =>
  run(base, [
    chat('Cool_Player', '!roll'),
    roll('Cool Player', 42),
    chat('oyuncu2', '!roll'),
    roll('oyuncu2', 87),
  ]).state;

const leaveTimeout = (s) => ({ type: 'timeout', token: s.leaveToken, kind: 'leave' });

/** Sırası gelen pick'i yapar ve mapi oynatır; skorlar BanchoBot satırlarıyla gelir. */
const playMap = (picker, slot, scores) => [
  chat(picker, `pick ${slot}`),
  bancho({ type: 'allReady' }),
  bancho({ type: 'matchStarted' }),
  ...Object.entries(scores).map(([name, score]) =>
    bancho({ type: 'playerFinished', name, score, passed: true }),
  ),
  bancho({ type: 'matchFinished' }),
  timeout, // geç skor satırları için kısa bekleme
];
const P1_WINS = { 'Cool Player': 700_000, oyuncu2: 500_000 };
const P2_WINS = { 'Cool Player': 400_000, oyuncu2: 800_000 };
const banned = () =>
  run(drafting(), [chat('Cool_Player', 'ban HD1'), chat('oyuncu2', 'BAN dt1')]).state;

describe('ban/pick (Faz 9)', () => {
  it('önce roll’u kaybeden, sonra kazanan banlar; ilk pick kazananda', () => {
    const { state, actions } = run(drafting(), [
      chat('oyuncu2', 'ban NM1'), // sırası değil: yok sayılır
      chat('Cool_Player', 'ban HD1'),
      chat('oyuncu2', 'BAN dt1'),
    ]);
    expect(state.bans).toEqual([
      { team: 1, slot: 'HD1' },
      { team: 2, slot: 'DT1' },
    ]);
    expect(state).toMatchObject({ phase: 'pick', turn: 2 });
    expect(says(actions)).toContain('Cool Player banladı: HD1');
    expect(says(actions).at(-1)).toMatch(/^oyuncu2 pick yazsın/);
    expect(says(actions).at(-1)).not.toMatch(/HD1|DT1|TB/);
  });

  it('banlı, TB veya yanlış komut reddedilir ve nedeni lobiye yazılır', () => {
    const { state, actions } = run(banned(), [
      chat('oyuncu2', 'pick HD1'),
      chat('oyuncu2', 'pick TB'),
      chat('oyuncu2', 'ban NM2'),
      chat('oyuncu2', 'pick NM9'), // tanınmayan: sessizce yok sayılır
      chat('oyuncu2', 'merhaba'),
    ]);
    expect(state).toMatchObject({ phase: 'pick', turn: 2 });
    expect(says(actions)).toEqual([
      expect.stringMatching(/^HD1 seçilemez\. Seçenekler: NM1, NM2/),
      expect.stringMatching(/^TB seçilemez/),
      'Şu an pick sırası: ör. pick NM1',
    ]);
  });

  it('pick: Lumia mapi ve modu koyar, hazır olunca başlatır; skoru BanchoBot’tan okur', () => {
    const { state, actions } = run(banned(), [
      chat('oyuncu2', 'pick hr2'),
      bancho({ type: 'allReady' }),
      bancho({ type: 'matchStarted' }),
      bancho({ type: 'playerFinished', name: 'Cool Player', score: 812_345, passed: true }),
      bancho({ type: 'playerFinished', name: 'yabanci', score: 999_999, passed: true }),
      chat('Cool_Player', 'skor 999999'), // oyuncunun yazdığı skor sayılmaz
      bancho({ type: 'playerFinished', name: 'oyuncu2', score: 790_111, passed: false }),
      bancho({ type: 'matchFinished' }),
    ]);
    // HR2 havuzun 9. mapi: beatmap 2009 (Orta havuzu, ID 2)
    expect(says(actions).slice(1, 4)).toEqual([
      '!mp map 2009 0',
      '!mp mods HR NF',
      'Sıradaki: HR2 (A - T9 [V]). Hazır olun; herkes hazır olunca veya 120 sn sonra başlar.',
    ]);
    expect(says(actions)).toContain('!mp start 5');
    expect(state).toMatchObject({ phase: 'oynaniyor', settling: true });

    const done = run(state, [timeout]);
    expect(says(done.actions)[0]).toBe(
      'HR2: Cool Player 812.345 - 790.111 oyuncu2 → Cool Player (1) - oyuncu2 (0)',
    );
    expect(done.state).toMatchObject({ phase: 'pick', turn: 1, score: { 1: 1, 2: 0 } });
    expect(done.state.played).toEqual([
      { slot: 'HR2', pickedBy: 2, winnerTeam: 1, totals: { 1: 812_345, 2: 790_111 } },
    ]);
  });

  it('modlar: NM → NF, DT → DT NF, FM → Freemod', () => {
    const mods = (slot) =>
      says(run(banned(), [chat('oyuncu2', `pick ${slot}`)]).actions).find((t) =>
        t.startsWith('!mp mods'),
      );
    expect(mods('NM3')).toBe('!mp mods NF');
    expect(mods('DT2')).toBe('!mp mods DT NF');
    expect(mods('FM1')).toBe('!mp mods Freemod');
  });

  it('tam BO7: sırayla pick, 4 mapi alan kazanır; sonuç ve ELO için complete, lobi kapanır', () => {
    const { state, actions } = run(banned(), [
      ...playMap('oyuncu2', 'NM1', P2_WINS), // 0-1
      ...playMap('Cool_Player', 'NM2', P1_WINS), // 1-1
      ...playMap('oyuncu2', 'NM3', P2_WINS), // 1-2
      ...playMap('Cool_Player', 'HR1', P2_WINS), // 1-3
      ...playMap('oyuncu2', 'HD2', P1_WINS), // 2-3
      ...playMap('Cool_Player', 'DT2', P2_WINS), // 2-4
    ]);
    expect(state).toMatchObject({ phase: 'bitti', score: { 1: 2, 2: 4 } });
    expect(state.played.map((p) => p.pickedBy)).toEqual([2, 1, 2, 1, 2, 1]);
    expect(actions).toContainEqual({ type: 'complete', team1Score: 2, team2Score: 4 });
    expect(actions.at(-2)).toEqual({ type: 'close' });
    expect(says(actions).at(-1)).toBe(
      "Maç bitti: Cool Player (2) - oyuncu2 (4). Kazanan: oyuncu2! ELO Discord'da güncellendi.",
    );
  });

  it('3–3 olursa TB otomatik oynanır (Freemod), kazanan 4–3 alır', () => {
    const toThree = [
      ...playMap('oyuncu2', 'NM1', P2_WINS),
      ...playMap('Cool_Player', 'NM2', P1_WINS),
      ...playMap('oyuncu2', 'NM3', P2_WINS),
      ...playMap('Cool_Player', 'NM4', P1_WINS),
      ...playMap('oyuncu2', 'HR1', P2_WINS),
      ...playMap('Cool_Player', 'HR2', P1_WINS),
    ];
    const atThree = run(banned(), toThree);
    expect(atThree.state).toMatchObject({ phase: 'bekleniyor', score: { 1: 3, 2: 3 } });
    expect(atThree.state.current).toMatchObject({ slot: 'TB', beatmapId: 2013, pickedBy: null });
    expect(says(atThree.actions)).toContain('Cool Player (3) - oyuncu2 (3): tiebreaker!');
    expect(says(atThree.actions)).toContain('!mp mods Freemod');

    const end = run(atThree.state, [
      bancho({ type: 'matchStarted' }),
      bancho({ type: 'playerFinished', name: 'Cool Player', score: 1, passed: true }),
      bancho({ type: 'matchFinished' }),
      timeout,
    ]);
    expect(end.actions).toContainEqual({ type: 'complete', team1Score: 4, team2Score: 3 });
  });

  it('süre: ban atlanır; pick’te Lumia rastgele seçer; hazır olunmazsa 120 sn sonra başlar', () => {
    const { state, actions } = run(
      drafting(),
      [timeout, chat('oyuncu2', 'ban NM1'), timeout, timeout],
      seq(0),
    );
    expect(state.bans).toEqual([
      { team: 1, slot: null },
      { team: 2, slot: 'NM1' },
    ]);
    expect(says(actions)).toContain('Cool Player süre içinde banlamadı; ban atlandı.');
    expect(says(actions)).toContain('oyuncu2 süre içinde seçmedi; Lumia rastgele seçti.');
    expect(says(actions)).toContain('oyuncu2 seçti: NM2'); // NM1 banlı, ilk seçenek NM2
    expect(says(actions).at(-1)).toBe('!mp start 5');
    expect(state.current.slot).toBe('NM2');
  });

  it('berabere veya durdurulan map tekrar oynanır; skor değişmez', () => {
    const tie = run(banned(), playMap('oyuncu2', 'NM1', { 'Cool Player': 5, oyuncu2: 5 }));
    expect(says(tie.actions)).toContain('NM1 berabere (5); map tekrar oynanacak.');
    expect(tie.state).toMatchObject({ phase: 'bekleniyor', score: { 1: 0, 2: 0 } });
    expect(tie.state.current.slot).toBe('NM1');

    const aborted = run(banned(), [
      chat('oyuncu2', 'pick NM1'),
      bancho({ type: 'matchStarted' }),
      bancho({ type: 'aborted' }),
    ]);
    expect(aborted.state).toMatchObject({ phase: 'bekleniyor', mapScores: {} });
    expect(says(aborted.actions)).toContain('NM1 durduruldu; map tekrar oynanacak.');
  });

  it('küçük havuzda (TB dışı 8 mapten az) ban yok; mapler bitince oynanmışlar tekrar seçilir', () => {
    const small = (id) => mapsOf(id, ['NM1', 'NM2', 'HD1']);
    const base = run(voting(match1v1, POOLS, small), [
      chat('Cool_Player', '1'),
      chat('oyuncu2', '1'),
    ]).state;
    const s = drafting(base);
    expect(s).toMatchObject({ phase: 'pick', turn: 2, bans: [] });
    const after = run(s, [
      ...playMap('oyuncu2', 'NM1', P2_WINS),
      ...playMap('Cool_Player', 'NM2', P2_WINS),
      ...playMap('oyuncu2', 'HD1', P2_WINS),
    ]);
    expect(after.state).toMatchObject({ phase: 'pick', score: { 1: 0, 2: 3 } });
    expect(says(after.actions).at(-1)).toMatch(/Seçenekler: NM1, NM2, HD1$/);
  });

  it('2v2: takım toplamı; skor satırı kaptan takımıyla', () => {
    const lobby = run(voting(match2v2), [chat('a1', '1'), chat('b1', '1')]).state;
    const s = run(lobby, [
      chat('a1', '!roll'),
      roll('a1', 10),
      chat('b1', '!roll'),
      roll('b1', 90),
      chat('a1', 'ban HD1'),
      chat('b1', 'ban HD2'),
      ...[
        chat('b1', 'pick NM1'),
        bancho({ type: 'matchStarted' }),
        bancho({ type: 'playerFinished', name: 'a1', score: 300, passed: true }),
        bancho({ type: 'playerFinished', name: 'a2', score: 300, passed: true }),
        bancho({ type: 'playerFinished', name: 'b1', score: 500, passed: true }),
        bancho({ type: 'playerFinished', name: 'b2', score: 50, passed: true }),
        bancho({ type: 'matchFinished' }),
        timeout,
      ],
    ]);
    expect(says(s.actions)).toContain(
      'NM1: a1 takımı 600 - 550 b1 takımı → a1 takımı (1) - b1 takımı (0)',
    );
  });
});

describe('maç sırasında lobiden çıkma (Faz 9)', () => {
  it('3 dk içinde dönmeyen hükmen kaybeder', () => {
    const { state, actions } = run(banned(), [bancho({ type: 'left', name: 'Cool Player' })]);
    expect(actions).toContainEqual({ type: 'timer', kind: 'leave', ms: 180_000, token: 1 });
    expect(says(actions)).toContain(
      'Cool Player lobiden çıktı; 3 dakika içinde dönmezse takımı hükmen kaybeder.',
    );
    const end = run(state, [leaveTimeout]);
    expect(end.actions).toContainEqual({ type: 'forfeit', winnerTeam: 2 });
    expect(end.state.phase).toBe('bitti');
  });

  it('dönerse süre iptal olur, maç devam eder', () => {
    const left = run(banned(), [bancho({ type: 'left', name: 'Cool Player' })]).state;
    const back = run(left, [joined('Cool Player')]);
    expect(says(back.actions)).toContain('Cool Player döndü, devam.');
    const stale = run(back.state, [{ type: 'timeout', token: left.leaveToken, kind: 'leave' }]);
    expect(stale.actions).toEqual([]);
    expect(stale.state.phase).toBe('pick');
  });

  it('iki taraf da dönmezse maç iptal (ELO değişmez)', () => {
    const { state } = run(banned(), [
      bancho({ type: 'left', name: 'Cool Player' }),
      bancho({ type: 'left', name: 'oyuncu2' }),
    ]);
    const end = run(state, [leaveTimeout]);
    expect(end.actions).toContainEqual(expect.objectContaining({ type: 'cancel' }));
  });
});
