'use strict';

// Shared with the map through points(), start() and isOpen(). Only place keys are stored.
const trip = (() => {
  const limit = 8;
  const memory = new Map();
  const nav = document.getElementById('trip-nav');
  const panel = document.getElementById('trip');
  let dataset, available, stops = [], before;
  let open = false, fixed = false, temporary = false;

  const storageKey = () => 'flavor-atlas-trip-v1-' + s.city;
  const eligible = p => precise(p) && !isClosed(p);

  function load() {
    if (!s.data || dataset === s.data) return;
    dataset = s.data;
    available = new Map(dataset.places.filter(eligible).map(p => [key(p), p]));
    let ids = memory.get(s.city) || [];
    try {
      if (!memory.has(s.city)) {
        const stored = JSON.parse(localStorage.getItem(storageKey()) || '[]');
        if (Array.isArray(stored)) ids = stored;
      } else temporary = true;
    } catch {
      temporary = true;
    }
    // Old snapshots may contain places that are no longer verifiable.
    stops = [...new Set(ids)].map(id => available.get(id)).filter(Boolean).slice(0, limit);
  }

  function save() {
    const ids = stops.map(key);
    try {
      if (ids.length) localStorage.setItem(storageKey(), JSON.stringify(ids));
      else localStorage.removeItem(storageKey());
      memory.delete(s.city);
      temporary = false;
    } catch {
      memory.set(s.city, ids);
      temporary = true;
    }
  }

  function reset() {
    dataset = available = before = null;
    stops = [];
    open = fixed = temporary = false;
    panel.replaceChildren();
    nav.disabled = true;
    nav.textContent = '我的行程';
    nav.setAttribute('aria-expanded', 'false');
  }

  function start() {
    const from = origin();
    if (!from) return null;
    if (s.manual) return eligible(from) ? from : null;
    return Number.isFinite(from.lat) && Number.isFinite(from.lon) &&
      Math.abs(from.lat) <= 90 && Math.abs(from.lon) <= 180 &&
      km(from, cities[s.city]) <= 80 ? from : null;
  }

  function measure(order, from) {
    const legs = order.map((p, i) => {
      const previous = i ? order[i - 1] : from;
      return previous ? km(previous, p) : null;
    });
    return {legs, total: legs.reduce((sum, leg) => sum + (leg ?? 0), 0)};
  }

  // Exact open path, at most 8! orders. A partial route cannot get shorter by
  // extending it. Start with the current order, so a tie never shuffles stops.
  function shortest(order, from, pinFirst) {
    const distances = order.map(a => order.map(b => km(a, b)));
    const entry = order.map(p => from ? km(from, p) : 0);
    let best = order, cost = measure(order, from).total;
    const path = [];
    function visit(mask, last, length) {
      if (length >= cost - 1e-9) return;
      if (path.length === order.length) {
        cost = length;
        best = path.map(i => order[i]);
        return;
      }
      for (let i = 0; i < order.length; i++) {
        if ((mask & (1 << i)) || (last < 0 && pinFirst && i !== 0)) continue;
        path.push(i);
        visit(mask | (1 << i), i, length + (last < 0 ? entry[i] : distances[last][i]));
        path.pop();
      }
    }
    visit(0, -1, 0);
    return best;
  }

  function lengthText(n) {
    if (n > 0 && n < .001) return '不足 1 米';
    return n < 1 ? Math.round(n * 1000) + ' 米' : +n.toFixed(2) + ' 公里';
  }

  function announce(text) {
    if ($('trip-status')) $('trip-status').textContent = text;
  }

  function update(text, focusId) {
    render();
    refreshTripMap();
    announce(text);
    if (focusId) ($(focusId) || $('trip-toggle')).focus({preventScroll: true});
  }

  function change(next, text, focusId) {
    before = null;
    fixed = fixed && next[0] === stops[0];
    stops = next;
    open = true;
    save();
    update(text, focusId);
  }

  function reorder(next, pin, text, focusId) {
    if (!before) before = {order: stops, fixed};
    stops = next;
    fixed = pin;
    if (before.order.every((p, i) => p === stops[i]) && before.fixed === fixed) before = null;
    save();
    update(text, focusId);
  }

  function move(i, j) {
    const next = stops.slice();
    const [point] = next.splice(i, 1);
    next.splice(j, 0, point);
    reorder(next, fixed, point.name + '已调至第 ' + (j + 1) + ' 站', 'trip-place-' + j);
  }

  function optimize() {
    const from = start();
    const next = shortest(stops, from, !from || fixed);
    if (next === stops) return announce('当前顺序已是所选起点下的最短直线行程。');
    reorder(next, fixed, '已按最短直线总长调整顺序。', 'trip-optimize');
  }

  function toggle(show, jump = false) {
    if (!s.data) return;
    open = show;
    update('', 'trip-toggle');
    if (jump) scrollToId('trip');
  }

  // Detail view can render before the panel on initial load.
  function action(p) {
    if (!eligible(p)) return null;
    load();
    const i = stops.indexOf(p);
    const full = i < 0 && stops.length === limit;
    const title = i >= 0 ? '第 ' + (i + 1) + ' 站 · 移出行程' :
      full ? '行程已满 · 查看' : '＋ 加入行程';
    const button = btn(title, () => {
      if (stops.includes(p)) change(stops.filter(q => q !== p), '已移出' + p.name);
      else if (stops.length === limit) toggle(true, true);
      else change([...stops, p], '已加入' + p.name);
    }, 'trip-action');
    pressed(button, i >= 0);
    return button;
  }

  const note = '直线估算，不含返程。过江、绕行及营业情况请在出发前核实。';

  function itinerary(from, route) {
    const lines = [regionName() + '探店行程 · ' + stops.length + ' 站',
      '出发点：' + (from ? originName() : '首站'),
      '直线合计约 ' + lengthText(route.total), ''];
    stops.forEach((p, i) => {
      const leg = route.legs[i];
      lines.push((i + 1) + '. ' + p.name + (leg === null ? '' : ' · 直线约 ' + lengthText(leg)),
        (p.address || p.district || regionName()) + '（' + precision[p.precision] + '）', '');
    });
    return [...lines, note].join('\n');
  }

  function download(text) {
    const anchor = tag('a');
    anchor.download = regionName() + '探店行程.txt';
    anchor.href = URL.createObjectURL(new Blob(['\uFEFF', text], {type: 'text/plain;charset=utf-8'}));
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
  }

  function addControls(from) {
    const row = tag('div', 'trip-add');
    if (stops.length >= limit) {
      row.append(tag('p', 'trip-caption', '已满 8 站，可移除一站后再添加。'));
      return row;
    }
    const last = stops.at(-1) || from;
    const choices = [...available.values()].filter(p => !stops.includes(p));
    const picker = tag('select', 'trip-picker');
    picker.id = 'trip-add';
    picker.setAttribute('aria-label', '选择店铺加入行程');
    const hint = stops.length ? '再加一站 · 距末站由近到远' : from ? '选择首站 · 距起点由近到远' : '选择一家店开始行程';
    picker.add(new Option(choices.length ? '＋ ' + hint : '本城暂无可加入的店铺', ''));
    picker.disabled = !choices.length;
    if (last) choices.sort((a, b) => km(last, a) - km(last, b));
    for (const p of choices) {
      picker.add(new Option([p.name, p.district, last && lengthText(km(last, p))].filter(Boolean).join(' · '), key(p)));
    }
    picker.onchange = () => {
      const p = available.get(picker.value);
      if (p) change([...stops, p], '已加入' + p.name, 'trip-add');
    };
    const all = [...saved].map(id => available.get(id)).filter(p => p && !stops.includes(p));
    const batch = all.slice(0, limit - stops.length);
    const importBtn = btn('从收藏加入' + (batch.length ? ' ' + batch.length + ' 家' : ''), () => {
      change([...stops, ...batch], '已按收藏顺序加入 ' + batch.length + ' 家店。' +
        (batch.length < all.length ? '行程已满，其他收藏未加入。' : ''), 'trip-add');
    });
    importBtn.disabled = !batch.length;
    importBtn.title = batch.length ? '按收藏先后加入本城可用店铺' : '收藏中暂无可加入的本城店铺';
    row.append(picker, importBtn);
    return row;
  }

  function routeControls(from, route) {
    const controls = tag('div', 'trip-tools');
    let originLabel = '从首站出发';
    if (from) originLabel = '从' + originName() + '出发';
    else if (s.manual) originLabel = '所选起点不可用，改从首站出发';
    else if (s.pos) originLabel = '定位偏远或无效，改从首站出发';
    const originBtn = btn(originLabel + ' ↗', () => {
      scrollToId('origin');
      $('origin').focus({preventScroll: true});
    }, 'trip-origin');
    originBtn.title = '更换出发点';
    const first = tag('select');
    first.id = 'trip-first';
    if (from) first.add(new Option('自动选择', ''));
    stops.forEach((p, i) => first.add(new Option(p.name, i)));
    first.value = from && !fixed ? '' : '0';
    first.onchange = () => {
      const pin = first.value !== '';
      const p = stops[Number(first.value)];
      const next = [p, ...stops.filter(q => q !== p)];
      reorder(next, pin, pin ? '已将' + p.name + '设为首站。' : '优化时自动选择首站。', 'trip-first');
    };
    const label = tag('label', 'trip-first', '首站');
    label.append(first);
    const optimizeBtn = btn('顺路优化', optimize, 'trip-primary');
    optimizeBtn.id = 'trip-optimize';
    optimizeBtn.disabled = stops.length < 2;
    controls.append(originBtn, label, optimizeBtn);
    if (before) {
      const difference = measure(before.order, from).total - route.total;
      const delta = Math.abs(difference) < 1e-9 ? '与原顺序等长' :
        '比原顺序' + (difference > 0 ? '少约 ' : '多约 ') + lengthText(Math.abs(difference));
      controls.append(tag('strong', 'trip-delta', delta), btn('还原顺序', () => {
        stops = before.order;
        fixed = before.fixed;
        before = null;
        save();
        update('已还原顺序。', 'trip-optimize');
      }, 'trip-plain'));
    }
    return controls;
  }

  function stopRow(p, i, leg) {
    const item = tag('li', 'trip-stop');
    const num = tag('span', 'trip-num', i + 1);
    const place = btn('', () => choose(p, true), 'trip-place');
    place.id = 'trip-place-' + i;
    place.title = '查看店铺和原视频';
    place.append(tag('strong', '', p.name), tag('span', 'trip-address',
      [p.precision === 'address' && '地址参考', p.address || p.district].filter(Boolean).join(' · ')));
    const distance = leg === null ? '首站' : (i ? '距上站 ' : '距起点 ') + lengthText(leg);
    const actions = tag('div', 'trip-actions');
    const map = mapLink(p);
    if (map) {
      map.textContent = '地图 ↗';
      map.setAttribute('aria-label', '在地图中查找' + p.name);
      actions.append(map);
    }
    const up = btn('↑', () => move(i, i - 1));
    const down = btn('↓', () => move(i, i + 1));
    up.disabled = i === 0;
    down.disabled = i === stops.length - 1;
    const remove = btn('移除', () => change(stops.filter(q => q !== p), '已移出' + p.name,
      stops.length > 1 ? 'trip-place-' + Math.min(i, stops.length - 2) : 'trip-add'), 'trip-remove');
    for (const [button, label] of [[up, '上移'], [down, '下移'], [remove, '移除']]) {
      button.title = label + p.name;
      button.setAttribute('aria-label', button.title);
      actions.append(button);
    }
    item.append(num, place, tag('span', 'trip-leg', distance), actions);
    return item;
  }

  function footer(from, route) {
    const bar = tag('div', 'trip-footer');
    const showMap = btn('看行程地图 ↑', () => {
      refreshTripMap();
      scrollToId('atlas');
    });
    const copy = btn('复制行程', async () => {
      const current = stops;
      try {
        await navigator.clipboard.writeText(itinerary(from, route));
        if (current === stops) announce('已复制探店顺序和店址。');
      } catch {
        if (current === stops) announce('未能写入剪贴板，可下载行程。');
      }
    });
    const clear = tag('div', 'trip-clear');
    const clearBtn = btn('清空行程', () => {
      const confirmBtn = btn('确认清空', () => change([], '已清空本城行程。', 'trip-add'), 'trip-remove');
      clear.replaceChildren(btn('取消', () => {
        clear.replaceChildren(clearBtn);
        clearBtn.focus();
      }), confirmBtn);
      clear.firstChild.focus();
    }, 'trip-plain');
    clear.append(clearBtn);
    bar.append(showMap, copy, btn('下载行程', () => download(itinerary(from, route))), clear);
    return bar;
  }

  function render() {
    if (!s.data) return;
    load();
    const from = start(), route = measure(stops, from);
    const count = stops.length;
    nav.disabled = false;
    nav.textContent = '我的行程' + (count ? ' · ' + count : '');
    nav.setAttribute('aria-expanded', String(open));
    const head = btn('', () => toggle(!open), 'trip-toggle');
    head.id = 'trip-toggle';
    head.setAttribute('aria-controls', 'trip-body');
    head.setAttribute('aria-expanded', String(open));
    const summary = count ? '直线合计约 ' + lengthText(route.total) : '选几家店，排好探店顺序';
    head.append(tag('strong', 'trip-title', '我的行程'), tag('span', 'trip-count', count + ' / ' + limit + ' 站'),
      tag('span', 'trip-summary', summary), tag('span', 'trip-expand', open ? '收起 ↑' : '展开 ↓'));
    const body = tag('div', 'trip-body');
    body.id = 'trip-body';
    body.hidden = !open;
    if (open) {
      body.append(addControls(from));
      if (count) {
        const list = tag('ol', 'trip-list');
        stops.forEach((p, i) => list.append(stopRow(p, i, route.legs[i])));
        body.append(routeControls(from, route), list, footer(from, route));
      }
      const status = tag('p', 'trip-status');
      status.id = 'trip-status';
      status.setAttribute('role', 'status');
      const hint = count ? note : '在店铺详情中点「加入行程」，也可以直接选店或从收藏加入。仅限本城店铺点和地址点，跳过有停业记录的店。';
      body.append(status, tag('p', 'trip-caption', hint + (temporary ? ' 浏览器存储不可用，行程仅本页有效。' : '')));
    }
    panel.replaceChildren(head, body);
  }

  nav.setAttribute('aria-controls', 'trip');
  nav.onclick = () => toggle(true, true);
  panel.setAttribute('aria-label', '本城探店行程');
  function usePair(a,b) {
    load();
    if (!a || !b || a===b || ![a,b].every(p=>available.get(key(p))===p)) return false;
    before = null;
    stops = [a,b];
    open = true;
    fixed = true;
    save();
    update('两站已加入，首站锁定。可复制或下载行程。');
    return true;
  }
  return {reset, render, action, start, usePair, points: () => stops.slice(), isOpen: () => open};
})();
