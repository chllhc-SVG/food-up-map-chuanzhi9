// Run with Node.js 18+ using node --test tests/test_planner.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../discovery.js');
const {plan} = require('../planner.js');
const [fz, wh] = [require('../data/fuzhou.json'), require('../data/wuhan.json')];
const place = name => fz.places.find(p => p.name === name);
const index = D.create(fz);
const origin = place('La Mesca');
const demo = options => plan({index, origin, first: '面', second: '甜品', budget: 1200, ...options});
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-4, actual + ' ≠ ' + expected);

test('有证据的两站选择：首段多约 80 米，全程少约 605 米', () => {
  const result = demo({});
  assert.ok(result.ok);
  assert.deepEqual([result.total, result.feasible], [32, 1]);
  assert.deepEqual(result.stages.map(s => s.precise), [4, 8]);
  assert.equal(result.best, result.plans[0]);
  assert.equal(result.best.first, place('福噜面馆'));
  assert.equal(result.best.second, place('BUONO BUONO'));
  assert.deepEqual(result.best.evidence.map(e => e.bvid), ['BV1wCjG6nEUH', 'BV1VXMp6yEJT']);
  assert.equal(result.greedy.first, place('THE GOOOD PASTA'));
  assert.equal(result.greedy.second, result.best.second);
  assert.equal(Math.round(result.best.legs[0] - result.greedy.legs[0]), 80);
  close(result.best.total, 1162.94278);
  close(result.greedy.total, 1767.73321);
  close(result.saving, 604.79042);
});

test('按未舍入距离严格过滤，未获确认时超限方案只作预览', () => {
  const r = demo({budget: 1000});
  assert.equal(r.code, 'budget');
  assert.equal(r.ok, false);
  assert.deepEqual(r.plans, []);
  assert.deepEqual([r.minimum, r.extra], [1163, 163]);
  assert.ok(demo({budget: r.minimum}).ok);
  assert.ok(!demo({budget: r.minimum - 1}).ok);
  assert.ok(demo({budget: r.best.total}).ok);
  assert.ok(!demo({budget: r.best.total - 0.0001}).ok);
  const all = demo({budget: Infinity});
  assert.equal(all.feasible, 32);
  assert.ok(all.plans.every((p, i, arr) => !i || arr[i - 1].total <= p.total));
});

test('锁定首站、临时跳过第二站，保留距离上限并支持撤销', () => {
  const original = demo().best;
  const banned = new Set([original.second]);
  const locked = original.first;
  const r = demo({locked, banned});
  assert.equal(r.code, 'budget');
  assert.equal(r.best.first, locked);
  assert.equal(r.best.second, place('jili糖水'));
  assert.deepEqual([r.total, r.extra, r.minimum], [7, 403, 1603]);
  assert.equal(r.saving, 0);
  const changed = demo({locked, banned, budget: r.minimum});
  assert.ok(changed.ok);
  assert.ok(changed.plans.every(p => p.first === locked && p.second !== original.second));
  assert.equal(banned.size, 1);
  assert.equal(demo({locked, banned: [locked]}).code, 'locked');
  assert.equal(demo({locked: place('狼群斯')}).code, 'locked');
  banned.clear();
  assert.equal(demo({locked, banned}).best.second, original.second);
});

test('缺口味证据、点位可信度不足、个人排除与跳过的解释分开', () => {
  const r = demo({first: '小吃'});
  assert.equal(r.code, 'precision');
  assert.equal(r.stages[0].eligible, 3);
  assert.equal(r.stages[0].precise, 0);
  assert.equal(r.extra, null);
  assert.equal(demo({second: '不存在的菜品'}).code, 'evidence');
  assert.equal(demo({avoid: new Set(['面'])}).code, 'avoid');
  assert.equal(demo({avoid: ['甜品']}).code, 'avoid');
  assert.equal(demo({banned: fz.places}).code, 'excluded');
  const closed = {name: '已迁址面馆', closed: true, precision: 'poi', lat: 26, lon: 119, videos: []};
  const unsafe = D.create({places: [closed, place('BUONO BUONO')], catalog: []});
  assert.equal(demo({index: unsafe}).code, 'risk');
});

test('设备位置可用，片区、非数、负上限和空品类不能变成无约束搜索', () => {
  assert.equal(demo({origin: {lat: origin.lat, lon: origin.lon}}).minimum, 1163);
  for (const p of [null, {...origin, precision: 'area'}, {...origin, lon: NaN}, {...origin, lat: 91}]) {
    assert.equal(demo({origin: p}).code, 'origin');
  }
  for (const budget of [-1, NaN, '', '1公里', null]) assert.equal(demo({budget}).code, 'invalid');
  assert.equal(demo({first: ' '}).code, 'invalid');
  assert.equal(demo({budget: '1200'}).code, 'ok');
});

test('同一地点不能重复使用，最近首站可能占用唯一的第二站', () => {
  const both = {name: '咖啡甜品店', address: '甲路1号', lat: 26.081, lon: 119.3, precision: 'poi'};
  const other = {...both, name: '咖啡馆', address: '乙路3号', lat: 26.085};
  const from = {lat: 26.08, lon: 119.3};
  const run = (places, start = from) => plan({
    index: D.create({places, catalog: []}), origin: start, first: '咖啡', second: '甜品',
  });
  assert.equal(run([both, {...both}]).code, 'distinct');
  assert.equal(run([both, other], {...both}).code, 'excluded');
  const r = run([both, other]);
  assert.equal(r.greedy, null);
  assert.equal(r.saving, null);
  assert.equal(r.best.first, other);
  assert.equal(r.best.second, both);
  assert.equal(run([both, {...both, address: '甲路2号'}]).total, 2);
});

test('替换已核准的检索索引后原样保留地点和时间片证据，不污染地图状态', () => {
  const a = Object.freeze({...origin, name: '甲', _rank: {eligible: false}});
  const b = Object.freeze({...origin, name: '乙'});
  const cue = Object.freeze({tag: '面', source: '测试片段', start: 30, end: 44});
  const dessert = {tag: '甜品'};
  const custom = {search: ({tag}) => {
    const [p, evidence] = tag === '面' ? [a, cue] : [b, dessert];
    return {visible: [p], ranks: new Map([[p, {eligible: true, evidence: [evidence]}]])};
  }};
  const r = demo({index: custom});
  assert.equal(r.best.first, a);
  assert.equal(r.best.second, b);
  assert.equal(r.best.evidence[0], cue);
  assert.equal(r.best.evidence[1], dessert);
});

// Independent reference: central angle between unit vectors via atan2(|u×v|, u·v).
// The planner uses haversine. The reference picks each greedy stop independently.
function referenceMeters(a, b) {
  const toRadians = Math.PI / 180;
  const t = a.lat * toRadians, u = b.lat * toRadians, d = (b.lon - a.lon) * toRadians;
  const y = Math.hypot(Math.cos(u) * Math.sin(d),
    Math.cos(t) * Math.sin(u) - Math.sin(t) * Math.cos(u) * Math.cos(d));
  const x = Math.sin(t) * Math.sin(u) + Math.cos(t) * Math.cos(u) * Math.cos(d);
  return 6371008.8 * Math.atan2(y, x);
}

test('双城全部合格起点逐个独立验算，应用回填视频后结果一致', t => {
  for (const [i, source] of [fz, wh].entries()) {
    const data = structuredClone(source);
    const catalog = new Map(data.catalog.map(v => [v.bvid, v]));
    data.places.forEach((p, j) => {
      p._i = j;
      p.videos = p.videos.map(v => catalog.get(v.bvid) || v);
    });
    const snapshot = JSON.stringify(data);
    const ix = D.create(data);
    const get = q => ix.search({q, recommendOnly: true}).visible
      .filter(p => ['poi','address'].includes(p.precision));
    const points = get(''), noodles = get('面'), sweets = get('甜品');
    const nearest = (p, list) => list.reduce((a, b) => referenceMeters(p, a) <= referenceMeters(p, b) ? a : b);
    let shorter = 0, halfKm = 0, before = 0, after = 0;
    for (const start of points) {
      const a = noodles.filter(p => p !== start);
      const b = sweets.filter(p => p !== start);
      const greedy1 = nearest(start, a);
      const greedy2 = nearest(greedy1, b.filter(p => p !== greedy1));
      const greedy = referenceMeters(start, greedy1) + referenceMeters(greedy1, greedy2);
      const costs = a.flatMap(x => b.filter(y => y !== x).map(y => referenceMeters(start,x) + referenceMeters(x,y)));
      const r = plan({index: ix, origin: start, first: '面', second: '甜品', budget: 1200});
      close(r.best.total, Math.min(...costs));
      close(r.greedy.total, greedy);
      assert.equal(r.total, costs.length);
      assert.equal(r.feasible, costs.filter(n => n <= 1200).length);
      if (r.saving > 0.001) shorter++;
      if (r.saving >= 500) halfKm++;
      if (r.greedy.total <= 1200) before++;
      if (r.ok) after++;
    }
    assert.equal(JSON.stringify(data), snapshot);
    assert.deepEqual([points.length, shorter, halfKm, before, after],
      i === 0 ? [33, 13, 5, 8, 9] : [240, 145, 89, 49, 51]);
    t.diagnostic(data.region + ' ' + points.length + ' 个模拟起点，合计更短 ' + shorter +
      ' 个，至少少 500 米 ' + halfKm + ' 个，1200 米内 ' + before + ' → ' + after + ' 个。');
  }
});
