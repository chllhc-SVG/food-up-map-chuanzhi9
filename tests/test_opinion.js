'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const Opinion = require('../opinion'),
  seeds = require('../review-seeds'),
  D = require('../discovery');
const cities = [require('../data/fuzhou.json'), require('../data/wuhan.json')];
test('two-stop requests keep constraints explicit', () => {
  const parse = require('../pair-intent');
  const opts = { choices: ['面', '甜品'], places: [{ name: 'La Mesca' }], region: '福州' };
  const text = '我在福州，想先吃面，再顺路买一份甜品，两段路程加起来尽量控制在1.2公里以内，不想重复走路。';
  assert.deepEqual(parse(text, opts), {
    first: '面',
    second: '甜品',
    meters: 1200,
    needsRoads: true,
    start: null,
  });
  assert.equal(parse('从 La Mesca 出发，先吃面再吃甜点，900米以内', opts).start, opts.places[0]);
  for (const q of ['我在武汉先吃面再吃甜品', '先吃面再吃甜点，不要牛肉', '先吃面再吃甜品，3分钟内'])
    assert.ok(parse(q, opts).error);
});
test('local vote / positive, negative, unclear', () => {
  assert.equal(Opinion.trainingSize, 108);
  assert.equal(Opinion.predict('这碗面我忍不住又加了一份').stance, 'positive');
  assert.equal(Opinion.predict('这咖啡我不会回购').stance, 'negative');
  assert.equal(Opinion.predict('欢迎来到福州').stance, 'uncertain');
  assert.equal(Opinion.predict('听说大家都喜欢，真的好吃吗？').stance, 'uncertain');
  assert.equal(Opinion.predict('这家店够我特意跑一趟').stance, 'uncertain');
  assert.equal(Opinion.predict('这家店值得我特意跑一趟').stance, 'positive');
  assert.notEqual(Opinion.predict('这家店不值得我特意跑一趟').stance, 'positive');
});
test('all AI seeds use a local source and no invented timecodes', () => {
  for (const [i, d] of cities.entries()) {
    const drafts = seeds(d);
    assert.equal(drafts.length, [29, 5][i]);
    assert.equal(new Set(drafts.map((r) => r.bvid)).size, [14, 3][i]);
    for (const row of drafts) {
      const v = d.catalog.find((f) => f.bvid === row.bvid);
      assert.ok([v.title, v.reviewNote].includes(row.quote) && row.quote.includes(row.dish));
      assert.equal(row.start, null);
      assert.equal(row.end, null);
    }
  }
});
test('confirm one dish on one shop only, protect both negative and unrelated mentions', () => {
  const d = cities[0];
  const p = d.places.find((p) => p.name === '福噜面馆');
  const r = { ...seeds(d)[0], address: p.address };
  const result = (rows) => D.create({ ...d, confirmed: rows }).search({ q: r.dish });
  assert.equal(result([]).visible.length, 0);
  assert.equal(result([{ ...r, stance: 'negative' }]).visible.length, 0);
  assert.equal(result([{ ...r, quote: '无关描述' }]).visible.length, 0);
  assert.equal(result([{ ...r, bvid: 'BV1VXMp6yEJT' }]).visible.length, 0);
  assert.equal(result([{ ...r, address: '另一家分店' }]).visible.length, 0);
  assert.deepEqual(result([r]).visible, [p]);
  assert.equal(result([r, r]).ranks.get(p).parts.taste, 4);
  const multi = seeds(d).find((x) => x.dish === '泡芙');
  const place = d.places.find((x) => x.name === multi.place);
  const index = D.create({
    ...d,
    confirmed: [{ ...multi, address: place.address || '', stance: 'positive' }],
  });
  assert.ok(!index.search({ q: '泡芙' }).visible.some((x) => x.name === 'bitter shop'));
  assert.ok(!index.search({ q: '焙茶龙眼' }).visible.includes(place));
});

test('an explicit objection outranks a name match at exactly one branch, independent of approval order', () => {
  const data = cities[0];
  const raw = seeds(data);
  for (const [dish, liked] of [
    ['咖啡', '拿破仑'],
    ['扁肉', '炸芋泥'],
  ]) {
    const neg = raw.find((r) => r.stance === 'negative' && r.dish === dish);
    const p = data.places.find((p) => p.name === neg.place);
    const row = { ...neg, address: p.address || '' };
    const pos = { ...row, stance: 'positive' };
    const alt = { ...raw.find((r) => r.place === row.place && r.dish === liked), address: row.address };
    const base = D.create(data).search({ tag: dish, recommendOnly: true }).visible;
    assert.ok(base.includes(p));
    for (const confirmed of [
      [row, alt],
      [row, pos, alt],
      [pos, row, alt],
    ]) {
      const index = D.create({ ...data, confirmed });
      assert.deepEqual(index.approvedDishes, [liked]);
      const result = index.search({ tag: dish, recommendOnly: true });
      assert.deepEqual(
        result.visible,
        base.filter((q) => q !== p),
      );
      assert.ok(!index.search({ q: dish }).visible.includes(p));
      assert.ok(result.intent.notices.some((x) => x.includes('不推荐')));
      assert.ok(index.search({ q: liked }).visible.includes(p));
      assert.ok(index.search({ q: p.name }).visible.includes(p));
      assert.equal(index.search({ prefer: [dish] }).ranks.get(p).parts.taste, 0);
      if (dish === '扁肉') assert.ok(!index.search({ tag: '小吃' }).visible.includes(p));
    }
  }
});

test('a person can explicitly approve a bare category without matching the same character in addresses', () => {
  const data = cities[0];
  const p = data.places.find((p) => p.name === '三甘室');
  const row = { place: p.name, address: p.address || '', bvid: 'BV1N17e6HEq2', stance: 'positive' };
  for (const dish of ['面', '粉', '鱼']) {
    const index = D.create({ ...data, confirmed: [{ ...row, dish, quote: '测试 ' + dish + ' 好吃' }] });
    assert.equal(index.search({ q: dish }).ranks.get(p).parts.taste, 4);
    assert.equal(index.search({ tag: dish }).ranks.get(p).evidence[0].source, '个人核准菜品');
    assert.ok(!index.search({ avoid: [dish] }).visible.includes(p));
  }
});

test('a shop marked closed keeps its archive but adds no shortcut to a new dish', () => {
  const data = cities[0];
  const bvid = 'BV1Qv4y1J7AQ';
  const p = data.places.find((p) => p.videos.some((v) => v.bvid === bvid));
  const fake = {
    place: p.name,
    address: p.address || '',
    bvid,
    stance: 'positive',
    dish: '试验菜',
    quote: '试验菜好吃',
  };
  const index = D.create({ ...data, confirmed: [fake] });
  assert.deepEqual(index.approvedDishes, []);
  assert.ok(index.search({ q: p.name }).visible.includes(p));
});
