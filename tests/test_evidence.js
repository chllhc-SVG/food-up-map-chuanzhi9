'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../evidence.js');
const fuzhou = require('../data/fuzhou.json');
const bvid = 'BV1N17e6HEq2';
const clip = fuzhou.catalog.find((v) => v.bvid === bvid);
const stores = fuzhou.places.filter((p) => p.videos.some((v) => v.bvid === bvid));

// All timed text below is synthetic test input. No example asserts what the author said.
test('only full BV codes and canonical watch hosts work, missing times have no fabricated offset', () => {
  assert.equal(E.parseBV(' ' + bvid + ' '), bvid);
  assert.equal(E.parseBV('https://m.bilibili.com/video/' + bvid + '?t=12'), bvid);
  for (const bad of [
    'https://bilibili.com.example.com/video/' + bvid,
    'javascript:foo',
    'BV1gLZUYgEMz/',
    'https://b23.tv/test',
    '',
  ]) {
    assert.equal(E.parseBV(bad), '');
    assert.equal(E.linkFor(bad, 12), '');
  }
  const url = 'https://www.bilibili.com/video/' + bvid + '/';
  assert.equal(E.linkFor(bvid, null), url);
  assert.equal(E.linkFor(bvid, 0), url + '?t=0');
  assert.equal(E.linkFor(bvid, 12.999), url + '?t=12');
  assert.equal(E.timeLabel(3723.4), '01:02:03');
});

test('UTF-8 SRT, WebVTT, timestamped lines, out-of-order starts, ranges and markup', () => {
  const srt =
    '\uFEFF1\r\n00:00:04,500 --> 00:00:08,000\r\n<b>牛肉面</b>\r\n好吃\r\n\r\n2\r\n00:00:11,000 --> 00:00:12,000\r\n很好\r\n';
  assert.deepEqual(E.parseCues(srt), [
    { start: 4.5, end: 8, quote: '牛肉面 好吃' },
    { start: 11, end: 12, quote: '很好' },
  ]);
  const vtt =
    'WEBVTT\n\nNOTE ignore me\n\nfirst\n01:01:12.550 --> 01:01:13.250 align:start position:50%\n<c.green>第一站</c>';
  assert.deepEqual(E.parseCues(vtt), [{ start: 3672.55, end: 3673.25, quote: '第一站' }]);
  assert.deepEqual(
    E.parseCues('[03:01] 甜品\n00:10 汤面').map((c) => c.start),
    [10, 181],
  );
  for (const input of [
    '普通文本',
    '00:12 --> 00:01\nA',
    '00:70 x',
    '00:10 --> tomorrow\nx',
    '00:01 ' + 'a'.repeat(481),
    '00:10 过长\n'.repeat(2501),
  ])
    assert.throws(() => E.parseCues(input));
});

test('bind to prior shop for at most 20 seconds, stop at a transition, unlinked name or ambiguity', () => {
  const lines = [
    '00:05 今天来到 bitter shop',
    '00:07 蛋糕好吃',
    '00:26 这杯拿铁我很喜欢',
    '00:32 来到三甘室',
    '00:33 这里的泡芙不好吃',
    '00:36 下一家',
    '00:37 这家冰淇淋好吃',
    '00:45 三甘室与 bitter shop 的甜品都不错',
    '00:49 和拍咖啡的美式咖啡我喜欢',
  ];
  const rows = E.analyzeCues(E.parseCues(lines.join('\n')), stores, clip);
  assert.deepEqual(
    rows.map((d) => d.location?.name),
    ['bitter shop', undefined, '三甘室', undefined, undefined, undefined],
  );
  assert.equal(rows[0].stance, 'positive');
  assert.equal(rows[0].context.start, 5);
  assert.equal(rows[0].context.quote, '今天来到 bitter shop');
  assert.equal(rows[2].stance, 'negative');
  assert.equal(rows[2].dish, '泡芙');
  assert.equal(rows[0].quote, '蛋糕好吃');
  const hiddenOther = { title: '多店', namedPlaces: ['梅园', '春园'] };
  assert.equal(E.analyzeCues(E.parseCues('00:20 蛋糕好吃'), [{ name: '梅园' }], hiddenOther)[0].location, null);
  const one = E.analyzeCues(E.parseCues('00:20 蛋糕好吃\n00:22 下一家\n00:25 拿铁很好喝'), [{ name: '梅园' }], {
    title: '单店体验',
  });
  assert.equal(one[0].location.name, '梅园');
  assert.equal(one[1].location, null);
});

test('unrelated shop names, a backward reference and crossing the shop boundary stop attribution', () => {
  const gelato = fuzhou.catalog.find((v) => v.bvid === 'BV1VXMp6yEJT');
  const gelatoStores = fuzhou.places.filter((p) => p.videos.some((v) => v.bvid === gelato.bvid));
  const input = '00:02 福噜面馆的牛肉面很好吃\n00:05 这里的蛋糕也很好吃\n00:20 BUONO BUONO 的冰淇淋我喜欢';
  const rows = E.analyzeCues(E.parseCues(input), gelatoStores, gelato, null, [], fuzhou.places);
  assert.deepEqual(
    rows.map((row) => row.location?.name),
    [undefined, undefined, 'BUONO BUONO'],
  );
  const multi = E.parseCues(
    '00:10 下一家是三甘室，上一家的泡芙好吃\n00:14 蛋糕我喜欢\n00:16 下一家是三甘室，蛋糕好吃\n00:18 三甘室吃完了，下一家来杯咖啡',
  );
  assert.deepEqual(
    E.analyzeCues(multi, stores, clip, null, [], fuzhou.places).map((row) => row.location?.name),
    [undefined, undefined, '三甘室', undefined],
  );
});

test('negative and conflicting language override a model suggestion, multiple dishes stay unassigned', () => {
  const alwaysPositive = () => ({ stance: 'positive' });
  for (const quote of [
    '咖啡不好喝',
    '这家的牛肉面不推荐',
    '蛋挞太甜了',
    '蛋糕不会回购',
    '拿铁不再推荐',
    '拿铁不会再回购',
  ])
    assert.equal(E.opinion(quote, alwaysPositive).stance, 'negative');
  for (const quote of ['推荐吗', '这碗面值得推荐吗。', '蛋糕会不会回购', '拿铁推不推荐'])
    assert.equal(E.opinion(quote, alwaysPositive).stance, 'uncertain');
  assert.equal(E.opinion('咖啡很香，但有点贵', alwaysPositive).stance, 'mixed');
  assert.equal(E.opinion('听说这里的蛋糕很好吃', alwaysPositive).stance, 'uncertain');
  assert.equal(E.opinion('蛋糕没有那么好吃', alwaysPositive).stance, 'uncertain');
  assert.equal(E.opinion('这里的咖啡我不怎么推荐', alwaysPositive).stance, 'uncertain');
  assert.equal(E.opinion('芒果冰还会买', alwaysPositive).reason, '本地模型建议');
  const rows = E.analyzeCues(E.parseCues('01:02 蛋糕好吃，泡芙我不推荐'), stores, clip);
  assert.deepEqual(
    rows.map((d) => [d.dish, d.stance]),
    [
      ['蛋糕', 'uncertain'],
      ['泡芙', 'uncertain'],
    ],
  );
});

test('known ingredients help only when actually present in the timed excerpt', () => {
  const rows = E.analyzeCues(E.parseCues('00:05 bitter shop 的干巴菌炒饭真的很香'), stores, clip, null, [
    '干巴菌炒饭',
    '肉燕',
    '牛排',
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].dish, '干巴菌炒饭');
});

test('JSON drafts keep only approved data fields and reject conflicting sources or fabricated time syntax', () => {
  const draft = { quote: '泡芙', dish: '泡芙', place: '三甘室', stance: 'neutral' };
  assert.deepEqual(
    E.parseRows(JSON.stringify({ bvid, rows: [{ ...draft, url: 'untrusted', verified: true }] }), bvid),
    [{ ...draft, start: null, end: null }],
  );
  for (const row of [
    { quote: '' },
    { start: -5 },
    { start: '10' },
    { end: 5 },
    { start: 10, end: 1 },
    { bvid: 'other' },
    { stance: 'definitely' },
    { dish: ['糖水'] },
    { quote: 'a'.repeat(481) },
  ]) {
    assert.throws(() => E.parseRows(JSON.stringify([{ ...draft, ...row }]), bvid));
  }
  assert.throws(() => E.parseRows('{"bvid":"other","rows":[{"quote":"test"}]}', bvid));
});
