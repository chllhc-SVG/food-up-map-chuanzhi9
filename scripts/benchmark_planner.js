// Node 18+. No browser or network. Use --json for per-origin totals in metres.
'use strict';
const discovery = require('../discovery.js');
const { plan } = require('../planner.js');

const args = process.argv.slice(2);
const [first = '面', second = '甜品', rawBudget = '1200'] = args.filter(a => a !== '--json');
const budget = Number(rawBudget);
if (!Number.isFinite(budget) || budget < 0 || !first.trim() || !second.trim()) {
  console.error('用法：node scripts/benchmark_planner.js 面 甜品 1200 [--json]');
  process.exit(1);
}

const summary = () => ({
  origins: 0, comparable: 0, noPair: 0, greedyIncomplete: 0,
  shorter: 0, savedAtLeast500: 0, greedyWithinBudget: 0, jointWithinBudget: 0,
});
const comparable = summary();
const report = { first, second, budget, cities: {}, combined: comparable };
for (const city of ['fuzhou', 'wuhan']) {
  const data = require('../data/' + city + '.json');
  const index = discovery.create(data);
  const points = index.search({recommendOnly: true}).visible.filter(p =>
    ['poi', 'address'].includes(p.precision) && Number.isFinite(p.lat) && Number.isFinite(p.lon));
  const stats = summary(), rows = [];
  report.cities[city] = {region: data.region, stats, rows};
  stats.origins = points.length;
  for (const origin of points) {
    const r = plan({index, first, second, origin, budget});
    const line = route => route && {
      first: route.first.name, second: route.second.name, legs: route.legs, total: route.total,
    };
    rows.push({
      origin: origin.name, code: r.code, combinations: r.total, feasible: r.feasible,
      greedy: line(r.greedy), joint: line(r.best), saving: r.saving,
    });
    if (!r.best) stats.noPair++;
    else if (!r.greedy) stats.greedyIncomplete++;
    else {
      stats.comparable++;
      if (r.saving > 0.001) stats.shorter++;
      if (r.saving >= 500) stats.savedAtLeast500++;
      if (r.greedy.total <= budget) stats.greedyWithinBudget++;
      if (r.ok) stats.jointWithinBudget++;
    }
  }
  for (const k of Object.keys(stats)) comparable[k] += stats[k];
}

if (args.includes('--json')) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log('两站选店对照　先' + first + '，再' + second + '　上限 ' + budget + ' 米');
  console.log('每个合格店铺点和地址参考点各作一次模拟起点，排除起点自身和重复店铺。');
  console.log('两段直线距离相加，不含返程。两种方法都完成两站时才比较距离。');
  console.log('城市　起点　可比较　合计更短　至少少500米　逐站最近达标　联合选店达标');
  const line = (city, s) => console.log(city, ...[
    s.origins, s.comparable, s.shorter, s.savedAtLeast500, s.greedyWithinBudget, s.jointWithinBudget,
  ].map((v, i) => String(v).padStart([5, 7, 9, 12, 13, 13][i])));
  for (const {region, stats} of Object.values(report.cities)) line(region, stats);
  line('合计', comparable);
  const sample = report.cities.fuzhou.rows.find(row => row.origin === 'La Mesca');
  if (sample?.greedy) {
    console.log('\n福州 · La Mesca 出发　' + sample.feasible + ' / ' + sample.combinations + ' 种组合符合上限');
    for (const [name, route] of [['逐站最近', sample.greedy], ['联合选店', sample.joint]]) {
      console.log(name, route.first, '→', route.second, '　直线合计约', Math.round(route.total), '米');
    }
  }
}
