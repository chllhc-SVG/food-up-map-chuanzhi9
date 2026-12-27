// Two ordered stops. Distances are straight-line metres, including the first leg,
// without a return leg. Inputs are never modified. The caller owns every exclusion.
(function (root) {
  'use strict';

  const rad = degrees => (degrees * Math.PI) / 180;
  function meters(a, b) {
    const dy = rad(b.lat - a.lat);
    const dx = rad(b.lon - a.lon);
    const h = Math.sin(dy / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dx / 2) ** 2;
    return 12742017.6 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
  }

  const valid = p => Number.isFinite(p?.lat) && Math.abs(p.lat) <= 85 &&
    Number.isFinite(p?.lon) && Math.abs(p.lon) <= 180;
  const precise = p => valid(p) && (p.precision === 'poi' || p.precision === 'address');
  // Keep different branches distinct, even if they share a name or a mall coordinate.
  function identity(p) {
    if (!p.name) return p;
    return [p.name, p.address ?? ''].map(x => String(x).normalize('NFKC').toLowerCase().replace(/\s/g, ''))
      .join('\u0000');
  }

  // Run both stages through the same evidence index as the shop list. Re-query
  // with the user's exclusions only when needed so we can explain empty results.
  function candidates(index, requested, origin, avoid, banned, locked) {
    const all = index.search({tag: requested});
    const tag = all.intent?.tag || requested;
    const allowed = avoid.length ? index.search({tag: requested, avoid}) : all;
    const accepted = new Set(allowed.visible);
    const used = new Set();
    const rows = [];
    const counts = {tag, matched: 0, eligible: 0, precise: 0, allowed: 0, available: 0};
    for (const p of all.visible) {
      const rank = all.ranks.get(p);
      const evidence = rank?.evidence?.find(e => e.tag === tag);
      if (!evidence) continue;
      counts.matched++;
      if (!rank.eligible || rank.closed) continue;
      counts.eligible++;
      if (!precise(p)) continue;
      counts.precise++;
      if (!accepted.has(p)) continue;
      counts.allowed++;
      const key = identity(p);
      if (key === origin || banned.has(key) || used.has(key) || (locked && p !== locked)) continue;
      used.add(key);
      rows.push({p, key, evidence});
    }
    counts.available = rows.length;
    return {rows, counts};
  }

  function explain(c, position, locked) {
    const stage = position + '「' + c.tag + '」';
    if (!c.matched) return ['evidence', stage + '暂时没有可归到具体店铺的证据，可换个品类或先核对原片。'];
    if (!c.eligible) return ['risk', stage + '仅有停业、迁址或评价存疑的记录，请换个品类。'];
    if (!c.precise) return ['precision', stage + '有 ' + c.eligible +
      ' 个候选，但都缺少店铺点位或地址参考点。扩大距离上限也无法定位。'];
    if (!c.allowed) return ['avoid', stage + '可定位的店都命中了排除口味。可换个品类或检查口味设置。'];
    if (locked) return ['locked', '锁定的首站已不符合当前条件。请先解除锁定或恢复该店。'];
    return ['excluded', stage + '可用的店都是出发点或已经被跳过。可恢复店铺或更换出发点。'];
  }

  function plan({index, origin, first, second, budget = Infinity, avoid = [], banned = [], locked = null} = {}) {
    const result = {
      ok: false, code: '', message: '', stages: [], total: 0, feasible: 0, plans: [],
      best: null, greedy: null, saving: null, minimum: null, extra: null,
    };
    function finish(code, message) {
      return {...result, ok: code === 'ok', code, message};
    }
    if (!valid(origin) || (origin.precision != null && !precise(origin))) {
      return finish('origin', '请选择本城店铺点位、地址参考点或使用本城定位。');
    }
    if (typeof index?.search !== 'function' || ![first, second].every(t => typeof t === 'string' && t.trim())) {
      return finish('invalid', '请选好第一站和第二站的品类。');
    }
    const limit = typeof budget === 'string' && budget.trim() ? Number(budget) : budget;
    if (!(limit === Infinity || (Number.isFinite(limit) && limit >= 0))) {
      return finish('invalid', '请填写有效的直线距离上限，单位为米。');
    }
    const blocked = new Set(Array.from(banned ?? [], identity));
    const skip = typeof avoid === 'string' ? [avoid] : Array.from(avoid ?? []);
    const key = identity(origin);
    const a = candidates(index, first.trim(), key, skip, blocked, locked);
    const b = candidates(index, second.trim(), key, skip, blocked, null);
    result.stages = [a.counts, b.counts];
    if (!a.rows.length) return finish(...explain(a.counts, '第一站', locked));
    if (!b.rows.length) return finish(...explain(b.counts, '第二站', null));

    // The baseline makes its first decision without looking ahead. If that
    // consumes the sole eligible second stop, it cannot complete both tasks.
    let nearest = Infinity;
    for (const x of a.rows) {
      const leg1 = meters(origin, x.p);
      const nearer = leg1 < nearest;
      if (nearer) {
        nearest = leg1;
        result.greedy = null;
      }
      for (const y of b.rows) {
        if (x.key === y.key) continue;
        const leg2 = meters(x.p, y.p);
        const route = {first: x.p, second: y.p, legs: [leg1, leg2], total: leg1 + leg2,
          evidence: [x.evidence, y.evidence]};
        result.total++;
        if (nearer && (!result.greedy || leg2 < result.greedy.legs[1])) result.greedy = route;
        if (!result.best || route.total < result.best.total) result.best = route;
        if (route.total <= limit) result.plans.push(route);
      }
    }
    if (!result.best) {
      return finish('distinct', '两站只剩同一家店。请更换品类、恢复已跳过的店或解除首站锁定。');
    }
    // Never round either leg before comparing. An infeasible best is a preview
    // of the minimum relaxation, not a route to be accepted automatically.
    result.plans.sort((p, q) => p.total - q.total);
    result.feasible = result.plans.length;
    if (result.greedy) result.saving = result.greedy.total - result.best.total;
    result.minimum = Math.ceil(result.best.total);
    result.extra = Math.ceil(Math.max(0, result.best.total - limit));
    if (!result.feasible) return finish('budget', '最短组合也需要约 ' + result.minimum +
      ' 米，距离上限至少还需增加 ' + result.extra + ' 米。');
    return finish('ok', result.total + ' 种组合中，' + result.feasible + ' 种符合距离上限。');
  }

  const api = Object.freeze({plan, meters});
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FoodPlanner = api;
})(globalThis);
