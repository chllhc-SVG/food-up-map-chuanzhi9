'use strict';

// A proposed route has its own origin and exclusions. The active trip is changed only on acceptance.
function setupStudio() {
  const start = $('plan-origin'),
    first = $('plan-first'),
    second = $('plan-second'),
    limit = $('plan-budget');
  const output = $('plan-result'),
    tools = $('plan-actions'),
    skipped = new Set();
  const modeKeys = ['find', 'plan', 'evidence'];
  let mode = 'find',
    locked = null,
    usePosition = null,
    pending = 0,
    newStart = true,
    priorOrigin,
    candidate = 0,
    activeRows = [];
  const review = FoodEvidence.mount($('evidence-root'), {
    onChange(rows) {
      reindex(rows);
      recompute();
    },
    onPlace(p) {
      show('find');
      choose(p, true);
    },
  });
  const frames = setupFrames(review);
  const labels = { positive: '推荐', mixed: '有褒有贬', neutral: '提及', negative: '有保留' };
  const dishes = () => [...new Set(activeRows.filter((r) => r.stance === 'positive').map((r) => r.dish))];
  const m = (n) => Math.round(n).toLocaleString('zh-CN') + ' 米';
  const action = (title, fn, id, cls = '') => {
    const x = btn(title, fn, cls);
    if (id) x.id = id;
    return x;
  };
  const openDish = (dish) => {
    show('find');
    resetFilters();
    s.q = dish;
    $('search').value = dish;
    s.sel = null;
    recompute();
    scrollToId('finder');
  };
  function reindex(rows) {
    activeRows = rows;
    s.discovery = FoodDiscovery.create({ ...s.data, region: regionName(), confirmed: rows });
    const deck = $('approved');
    deck.replaceChildren();
    if (dishes().length) {
      deck.append(tag('strong', '', '用已核准的菜品找店'));
      for (const item of dishes()) deck.append(btn(item + ' ↗', () => openDish(item)));
    }
    for (const [el, def] of [
      [first, '面'],
      [second, '甜品'],
    ]) {
      const old = el.value;
      el.replaceChildren();
      const featured = dishes();
      for (const dish of new Set([...featured, ...FoodDiscovery.keywords])) {
        el.add(new Option((featured.includes(dish) ? '已核准 · ' : '') + dish, dish));
      }
      el.value = [...el.options].some((o) => o.value === old) ? old : def;
    }
    if (mode === 'plan') refresh();
  }
  function sources(p, el) {
    const rows = activeRows.filter((r) => r.place === p.name && r.address === (p.address || ''));
    if (!rows.length) return;
    el.append(tag('p', 'detailsub', '我核准的原片证据'));
    for (const r of rows) {
      const info = tag('details', 'ev-in-detail'),
        head = tag('summary', '', r.dish + ' · ' + labels[r.stance]);
      const start = Number.isFinite(r.start) ? Math.floor(r.start) + ' 秒' : '原片';
      info.append(
        head,
        tag('p', '', r.quote),
        link((r.source === 'summary' ? '摘要 · ' : '') + start + ' ↗', r.url),
      );
      el.append(info);
    }
  }
  function reset() {
    pending++;
    newStart = true;
    priorOrigin = undefined;
    usePosition = null;
    skipped.clear();
    locked = null;
    candidate = 0;
    activeRows = [];
    for (const name of modeKeys) $(name + '-tab').disabled = true;
    $('plan-words').value = '';
    $('plan-words-status').textContent = '';
    start.replaceChildren();
    output.replaceChildren();
    tools.replaceChildren();
    $('plan-alert').textContent = '';
    $('plan-location').textContent = '';
    $('plan-locate').disabled = false;
    $('approved').replaceChildren();
    frames.reset();
    review.setCity('', null);
    show('find');
  }
  function load(data) {
    review.setCity(s.city, data);
    review.setExamples(reviewSeeds(data));
    reindex(review.records());
    first.value = '面';
    second.value = '甜品';
    limit.value = 1200;
    const rows = data.places
      .filter((p) => precise(p) && !isClosed(p))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    for (const p of rows) start.add(new Option(p.name + ' · ' + precision[p.precision], String(p._i)));
    for (const name of modeKeys) $(name + '-tab').disabled = false;
  }
  function initOrigin() {
    const from = trip.start();
    if (!newStart && priorOrigin === origin()) return;
    priorOrigin = origin();
    newStart = false;
    skipped.clear();
    locked = null;
    candidate = 0;
    const sample = s.data.places.find((p) => p.name === (s.city === 'fuzhou' ? 'La Mesca' : '新极膳'));
    start.querySelector('option[value="device"]')?.remove();
    if (from && !s.manual) {
      device(from);
    } else {
      const p = from || sample;
      if (p) start.value = String(p._i);
      $('plan-location').textContent = from
        ? '沿用找店时选择的起点。'
        : origin()
          ? '原起点距离过远或精度不足。当前为示例起点，请重新选择。'
          : '示例起点，可换成你所在的店铺或设备位置。';
    }
  }
  function device(pos) {
    usePosition = pos;
    if (!start.querySelector('option[value="device"]')) start.add(new Option('设备位置', 'device'), 0);
    start.value = 'device';
    $('plan-location').textContent =
      '已选本城位置，仅保留在本页。' + (pos.accuracy ? '定位精度约 ' + m(pos.accuracy) + '。' : '');
  }
  function locatePlan() {
    const k = ++pending;
    const status = $('plan-location'),
      button = $('plan-locate');
    if (!navigator.geolocation) {
      status.textContent = '浏览器无法定位，请手选起点。';
      return;
    }
    button.disabled = true;
    status.textContent = '正在获取设备位置…';
    const finish = (msg) => {
      button.disabled = false;
      status.textContent = msg;
    };
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (k !== pending) return;
        const p = { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy };
        if (!(km(p, cities[s.city]) <= 80))
          return finish('设备位置离本城较远。仍沿用上方起点，可手选其他地点。');
        finish('');
        device(p);
        changed(true);
      },
      () => {
        if (k === pending) finish('未获取设备位置，仍沿用上方起点。');
      },
      { timeout: 8500, maximumAge: 120000 },
    );
  }
  function show(which) {
    mode = which;
    $('plan-say').hidden = which !== 'plan';
    if (which !== 'plan') {
      $('plan-form').hidden = true;
      $('plan-say').setAttribute('aria-expanded', 'false');
    }
    for (const name of modeKeys) pressed($(name + '-tab'), name === which);
    $('finder').hidden = which !== 'find';
    $('plan-panel').hidden = which !== 'plan';
    $('evidence-panel').hidden = which !== 'evidence';
    $('atlas').hidden = which !== 'find';
    if (which === 'plan' && s.data) {
      initOrigin();
      refresh();
    }
    if (which === 'find' && streetMap) streetMap.invalidateSize();
    if (which !== 'evidence') frames.pause();
  }
  for (const which of modeKeys)
    $(which + '-tab').onclick = () => {
      show(which);
      if (which !== 'find' || matchMedia('(max-width:780px)').matches) scrollToId('modes');
    };
  document.querySelector('a[href="#atlas"]').addEventListener('click', () => show('find'));
  $('trip-nav').addEventListener('click', () => show('find'), true);
  window.addEventListener('food-atlas:show-place', () => show('find'), true);
  function changed(clearLock = false) {
    candidate = 0;
    if (clearLock) locked = null;
    refresh();
  }
  start.onchange = () => {
    pending++;
    $('plan-locate').disabled = false;
    $('plan-location').textContent = '已更换起点，按新起点重新计算。';
    changed(true);
  };
  $('plan-locate').onclick = locatePlan;
  first.onchange = () => changed(true);
  second.onchange = () => changed();
  limit.oninput = () => changed();
  $('plan-swap').onclick = () => {
    const a = first.value;
    first.value = second.value;
    second.value = a;
    changed(true);
  };
  for (const el of $('limits').children)
    el.onclick = () => {
      limit.value = el.dataset.limit;
      changed();
    };
  function stop(p, evidence, route, i, enabled) {
    const block = tag('div', 'p-stop');
    const info = tag('div', 'p-description');
    const title = tag('div', 'p-label'),
      about = tag('div', 'p-ref');
    title.append(tag('span', 'p-step', i === 0 ? '01' : '02'), tag('strong', '', p.name));
    const film = p.videos.find((v) => v.bvid === evidence.bvid) || p.videos[0];
    const evidenceText = evidence.source + ' · ' + evidence.match;
    about.append(tag('span', '', evidenceText));
    if (film)
      about.append(
        link(evidence.record?.start != null ? '看片段 ↗' : '查原片 ↗', evidence.record?.url || film.url),
      );
    info.append(title, about);
    const ops = tag('div', 'p-options');
    const swap = action(
      '换一家',
      () => {
        skipped.add(p);
        changed();
      },
      'plan-skip-' + (i + 1),
    );
    swap.setAttribute('aria-label', '换一家，跳过' + p.name);
    if (i === 0) {
      const lock = action(
        locked ? '已锁首站' : '锁定首站',
        () => {
          locked = locked ? null : p;
          changed();
        },
        'plan-lock',
      );
      pressed(lock, !!locked);
      ops.append(lock);
    }
    if (!locked || i === 1) ops.append(swap);
    block.append(info, tag('div', 'p-length', (i ? '再行' : '距起点') + ' ' + m(route.legs[i])), ops);
    if (!enabled) block.classList.add('preview-only');
    return block;
  }
  function compare(r, route) {
    const box = tag('div', 'p-bars');
    const max = Math.max(route.total, r.greedy?.total || 0, 1);
    function band(title, p, tone) {
      const row = tag('div', 'p-band');
      const track = tag('div', 'p-track'),
        fill = tag('div', tone);
      fill.style.width = (p.total / max) * 100 + '%';
      track.append(fill);
      row.append(tag('span', '', title), track, tag('b', '', m(p.total)));
      box.append(row);
    }
    if (r.greedy) band('逐站选近', r.greedy, 'p-basic');
    band(candidate ? '备选路线' : '两站一起选', route, 'p-together');
    if (r.greedy) {
      const delta = r.greedy.total - route.total,
        firstExtra = route.legs[0] - r.greedy.legs[0];
      const explain = tag('details', 'p-why');
      const intro =
        delta > 0.5
          ? (firstExtra > 0.5 ? '第一站远 ' + m(firstExtra) + '，' : '') + '全程少 ' + m(delta)
          : delta < -0.5
            ? '这条备选比逐站选近多 ' + m(-delta)
            : '两种选法的直线合计相同';
      explain.append(
        tag('summary', '', intro),
        tag(
          'p',
          '',
          '逐站选近会先去 ' +
            r.greedy.first.name +
            '（' +
            m(r.greedy.legs[0]) +
            '），再去 ' +
            r.greedy.second.name +
            '（' +
            m(r.greedy.legs[1]) +
            '）。两站一起选会比较每一对不同的店。',
        ),
      );
      box.append(explain);
    }
    return box;
  }
  function adopt(from, plan) {
    const done = () => {
      pending++;
      show('find');
      resetFilters();
      if (from === usePosition) {
        s.pos = from;
        $('locate').textContent = '◎ 更新位置';
        selectOrigin(null);
      } else {
        s.pos = null;
        $('locate').textContent = '◎ 使用我的位置';
        selectOrigin(from);
      }
      priorOrigin = origin();
      s.sel = plan.first;
      if (!trip.usePair(plan.first, plan.second)) return;
      recompute();
      scrollToId('atlas');
    };
    const existing = trip.points();
    if (
      existing.length &&
      (existing.length !== 2 || existing[0] !== plan.first || existing[1] !== plan.second)
    ) {
      $('plan-alert').textContent = '已有 ' + existing.length + ' 站。是否用本方案替换当前城市的行程？';
      tools.replaceChildren(
        action('保留原行程', refresh, 'plan-cancel'),
        action('确认替换', done, 'plan-confirm', 'p-go'),
      );
    } else done();
  }
  function refresh() {
    if (mode !== 'plan' || !s.discovery) return;
    output.replaceChildren();
    tools.replaceChildren();
    $('plan-alert').textContent = '';
    const from = start.value === 'device' ? usePosition : s.data.places[Number(start.value)];
    const budget = limit.valueAsNumber;
    for (const el of $('limits').children) pressed(el, Number(el.dataset.limit) === budget);
    $('plan-exclude').textContent = tastes.avoid.size
      ? '已排除资料中提到的 ' + [...tastes.avoid].join('、') + '。'
      : '可在「附近找店」的「我的口味」排除暂时不吃的品类。';
    if (!limit.value || !limit.validity.valid) {
      output.append(tag('p', 'p-warning', '请选择 1 至 100000 米的整数上限。'));
      return;
    }
    const r = FoodPlanner.plan({
      origin: from,
      index: s.discovery,
      first: first.value,
      second: second.value,
      budget,
      avoid: tastes.avoid,
      banned: skipped,
      locked,
    });
    if (candidate >= r.plans.length) candidate = 0;
    const route = r.plans[candidate] || r.best;
    const header = tag('div', 'p-result-head');
    header.append(
      tag('h3', '', !r.ok ? '当前条件下没有可行组合' : candidate ? '备选方案 ' + candidate : '最短直线组合'),
    );
    if (r.total) header.append(tag('span', 'p-count', r.feasible + ' / ' + r.total + ' 组符合'));
    output.append(header);
    if (!r.ok) {
      const alert = tag('div', 'p-warning', r.message);
      if (r.extra && r.minimum <= 100000)
        alert.append(
          action(
            '调整至 ' + r.minimum + ' 米',
            () => {
              limit.value = r.minimum;
              changed();
            },
            'plan-relax',
          ),
        );
      output.append(alert);
    }
    if (skipped.size || locked) {
      const tags = tag('div', 'p-chips');
      if (locked && !route)
        tags.append(
          btn('解锁首站 ×', () => {
            locked = null;
            changed();
          }),
        );
      for (const p of skipped)
        tags.append(
          btn('恢复 ' + p.name + ' ×', () => {
            skipped.delete(p);
            changed();
          }),
        );
      output.append(tags);
    }
    if (!route) {
      if (r.code === 'avoid')
        tools.append(
          btn('检查口味设置', () => {
            show('find');
            setTaste(true);
            scrollToId('taste');
          }),
        );
      tools.append(btn('回到地图', () => show('find')));
      return;
    }
    if (!r.ok) output.append(tag('p', 'p-preview', '超出上限 · 以下仅供比较'));
    output.append(
      stop(route.first, route.evidence[0], route, 0, r.ok),
      stop(route.second, route.evidence[1], route, 1, r.ok),
      compare(r, route),
    );
    if (r.ok) {
      if (r.plans.length > 1)
        tools.append(
          action(
            candidate === r.plans.length - 1 ? '回到最短组合' : '下一组备选',
            () => {
              candidate = (candidate + 1) % r.plans.length;
              refresh();
            },
            'plan-other',
          ),
        );
      tools.append(action('采用方案并看地图 →', () => adopt(from, route), 'plan-use', 'p-go'));
    }
    const detail = tag('details', 'p-audit');
    detail.append(tag('summary', '', '查看候选筛选过程'));
    for (const [i, t] of r.stages.entries())
      detail.append(
        tag(
          'p',
          '',
          (i ? '第二站' : '第一站') +
            ' · ' +
            t.tag +
            '　有依据 ' +
            t.matched +
            ' → 排除风险 ' +
            t.eligible +
            ' → 可定位 ' +
            t.precise +
            ' → 排除忌口后 ' +
            t.allowed +
            ' → 可用 ' +
            t.available,
        ),
      );
    output.append(detail);
  }
  const entry = $('plan-form'),
    wordStatus = $('plan-words-status');
  function intent(q) {
    return parsePairIntent(q, {
      choices: [...first.options].map((o) => o.value),
      region: regionName(),
      places: s.data.places.filter((p) => precise(p) && !isClosed(p)),
    });
  }
  function suggest(q, plan) {
    if (!plan) return;
    if (plan.error) {
      $('intent').replaceChildren(tag('p', 'intent-notice', plan.error));
      return;
    }
    const summary = [plan.start?.name, plan.first, plan.second].filter(Boolean).join(' → ');
    $('intent').replaceChildren(
      tag('span', 'parsed', summary + (plan.meters ? ' · 合计不超过 ' + m(plan.meters) : '')),
      action('按这句话挑两家店 →', () => trySentence(q), 'plan-now', 'undo-filter'),
      tag('p', 'intent-notice', '回车进入两站规划。沿用排除口味，单店筛选条件不参与规划。'),
    );
  }
  function trySentence(q) {
    if (!/先.+再/.test(q)) return false;
    const pair = intent(q);
    if (!pair || pair.error) return false;
    const fromFinder = mode !== 'plan';
    if (fromFinder) show('plan');
    if (pair.start) {
      pending++;
      $('plan-locate').disabled = false;
      start.value = String(pair.start._i);
      $('plan-location').textContent = '已从输入中选取本城出发点。';
    }
    first.value = pair.first;
    second.value = pair.second;
    if (pair.meters !== null) limit.value = pair.meters;
    skipped.clear();
    changed(true);
    if (pair.needsRoads)
      $('plan-alert').textContent = '只能比较直线总长，不保证实际道路不折返。请用外部地图复核。';
    if (fromFinder) {
      resetFilters();
      recompute();
      scrollToId('modes');
    }
    return true;
  }
  $('plan-say').onclick = () => {
    entry.hidden = !entry.hidden;
    $('plan-say').setAttribute('aria-expanded', String(!entry.hidden));
    if (!entry.hidden) {
      wordStatus.textContent =
        '可指定起点，如「从 La Mesca 出发，先吃面，再吃甜品，1200 米内」。未指定的起点和距离沿用下方设置。新方案会解除锁定和临时跳过。';
      $('plan-words').focus();
    }
  };
  entry.onsubmit = (e) => {
    e.preventDefault();
    const q = $('plan-words').value;
    if (!trySentence(q))
      wordStatus.textContent = intent(q)?.error || '请按「先吃面，再吃甜品，1200 米内」的顺序输入。';
    else
      wordStatus.textContent =
        '已选 ' + first.value + ' → ' + second.value + '。请检查起点和距离后再采用方案。';
  };
  return {
    reset,
    load,
    sources,
    refresh,
    show,
    trySentence,
    suggest,
    parse: (q) => (/先.+再/.test(q) ? intent(q) : null),
  };
}
