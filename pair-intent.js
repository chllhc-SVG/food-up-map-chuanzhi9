// Deliberately narrow grammar. Do not drop an unrecognized city, allergy or route constraint.
(function (root) {
  'use strict';
  const clean = (s) =>
    String(s || '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s,，。；;！!]/g, '');
  function parse(input, { choices, places, region }) {
    let q = clean(input);
    if (!/先.+?再/.test(q)) return null;
    const fail = (error) => ({ error });
    const city = q.match(/^(?:我在|从|我从|在)(福州|武汉)市?(?=出发|我想|想|先)/);
    if (city) {
      if (city[1] !== region) return fail('请先切换到' + city[1] + '，再输入需求。');
      q = q.slice(city[0].length).replace(/^出发/, '');
    }
    const named = q.match(/^(?:我在|从|我从|在)(.+?)(?:出发)?(?=我想|想先|先)/);
    let start = null;
    if (named) {
      const matches = places.filter((p) => clean(p.name) === named[1]);
      if (matches.length !== 1) return fail('请使用本城起点下拉框中的完整店名，或删去起点后手选。');
      start = matches[0];
      q = q.slice(named[0].length);
    }
    q = q.replace(/^(?:我想|我想要|想要|想)/, '');
    let meters = null;
    const needsRoads = /(?:不想重复走路|不要走回头路|尽量不绕路)$/.test(q);
    q = q.replace(/(?:不想重复走路|不要走回头路|尽量不绕路)$/, '');
    const cap = q.match(
      /(?:两段|路程|全程|总共|总计|合计|加起来|总长|直线|一共|尽量)*(?:控制在|不超过|不要超过|最多|上限|限)?(\d+(?:\.\d{1,3})?)(公里|千米|km|米|m)(?:以内|之内|内)?$/,
    );
    if (cap) {
      meters = Number(cap[1]) * (/^(米|m)$/.test(cap[2]) ? 1 : 1000);
      if (meters < 1 || meters > 100000 || Math.abs(Math.round(meters) - meters) > 1e-8)
        return fail('请把直线合计上限写成 1 至 100000 的整数米。');
      meters = Math.round(meters);
      q = q.slice(0, -cap[0].length);
    }
    const parts = q.match(/^先(.+?)再(.+)$/);
    if (!parts) return fail('试试「先吃面，再吃甜品，1200 米内」。');
    const names = new Map(choices.map((c) => [clean(c), c]));
    const aliases = { 面条: '面', 面食: '面', 甜点: '甜品', 一份甜品: '甜品', 一碗面: '面', 咖啡店: '咖啡' };
    const item = (s) => {
      const text = s.replace(/^(?:去|来|买|吃|喝|点|找|尝|想吃|想喝|顺路|一份|一碗|一杯)+/, '');
      return names.get(s) || names.get(text) || names.get(aliases[text]);
    };
    const first = item(parts[1]),
      second = item(parts[2]);
    if (!first || !second)
      return fail('请用两个已收录品类或已核准菜名。其他条件请在「我的口味」中单独设置。');
    return { first, second, start, meters, needsRoads };
  }
  if (typeof module === 'object' && module.exports) module.exports = parse;
  else root.parsePairIntent = parse;
})(globalThis);
