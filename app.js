'use strict';

const $ = (id) => document.getElementById(id);
const cities = {
  fuzhou: { name: '福州', lat: 26.08, lon: 119.3 },
  wuhan: { name: '武汉', lat: 30.59, lon: 114.3 },
};
const defaultCity = document.querySelector('[data-city]').dataset.city;
const precision = { poi: '店铺点位', address: '地址参考', area: '片区参考', pending: '坐标待核' };
const palette = { poi: '#294f38', address: '#ae5429', area: '#75846c' };

const { videoCaution } = FoodDiscovery;
const isClosed = (p) => FoodDiscovery.isClosed(p, s.links);
const preferenceKey = 'food-atlas-preferences-v1';
const tastes = { prefer: new Set(), avoid: new Set() };
try {
  const stored = JSON.parse(localStorage.getItem(preferenceKey));
  for (const name of FoodDiscovery.keywords) {
    if (stored?.avoid?.includes(name)) tastes.avoid.add(name);
    else if (stored?.prefer?.includes(name)) tastes.prefer.add(name);
  }
} catch {
  /* An empty preference profile also works in private browsing. */
}
let saved;
try {
  saved = new Set(JSON.parse(localStorage.getItem('flavor-atlas-favorites-v1') || '[]'));
} catch {
  saved = new Set();
}
const s = {
  city: defaultCity,
  data: null,
  sel: null,
  fav: false,
  mapped: false,
  tag: '',
  pos: null,
  locHint: '',
  q: '',
  district: '',
  sort: 'personal',
  plimit: 12,
  vlimit: 12,
  visible: [],
  films: [],
  links: new Map(),
  view: null,
  cityLoad: 0,
  showStreet: false,
  streetToken: 0,
  emptyNote: '',
  mapUnit: null,
  manual: null,
  approx: false,
  locToken: 0,
};
let streetMap = null,
  markerLayer = null,
  leafletPromise;
const regionName = () => cities[s.city].name;
const hasPoint = (p) =>
  ['poi', 'address', 'area'].includes(p.precision) &&
  Number.isFinite(p.lat) &&
  Number.isFinite(p.lon) &&
  Math.abs(p.lat) <= 85 &&
  Math.abs(p.lon) <= 180;
const precise = (p) => hasPoint(p) && p.precision !== 'area';
const key = (p) => s.city + '|' + p.name + '|' + p.address;
const safeUrl = (v) => {
  try {
    let u = new URL(v);
    return ['https:', 'http:'].includes(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
};
function tag(name, cls, val) {
  const el = document.createElement(name);
  if (cls) el.className = cls;
  if (val !== undefined) el.textContent = String(val);
  return el;
}
function link(title, url) {
  const href = safeUrl(url);
  if (!href) return tag('span', '', title);
  const a = tag('a', '', title);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}
function btn(text, fn, cls) {
  const b = tag('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}
function pressed(b, yes) {
  b.setAttribute('aria-pressed', String(yes));
}
function message(container, text) {
  container.replaceChildren(tag('p', 'empty', text));
}
function scrollToId(id) {
  $(id).scrollIntoView({ block: 'start', behavior: 'instant' });
}
function radians(d) {
  return (d * Math.PI) / 180;
}
function km(a, b) {
  const y = radians(b.lat - a.lat),
    x = radians(b.lon - a.lon),
    h = Math.sin(y / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(x / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}
function origin() {
  return s.manual || s.pos;
}
function originName() {
  return s.manual ? s.manual.name : '设备位置';
}
function distance(p) {
  const from = origin();
  return from && hasPoint(p) && (precise(p) || s.approx) ? km(from, p) : Infinity;
}
function distanceTier(p) {
  return !Number.isFinite(distance(p)) ? 2 : p.precision === 'area' ? 1 : 0;
}
function distText(p) {
  const v = distance(p);
  if (!Number.isFinite(v)) return '';
  const ref = !!(s.manual?.precision === 'area' || p.precision === 'area');
  const label = ref ? '片区参考直线约 ' : p.precision === 'address' ? '地址参考直线约 ' : '直线约 ';
  return label + (v < 1 ? Math.round((v * 1000) / 10) * 10 + ' 米' : v.toFixed(v < 20 ? 1 : 0) + ' 公里');
}
function geoText() {
  if (s.manual) {
    const approx =
      s.manual.precision === 'area' ? ' 该起点为片区参考，距离可能偏离门店入口，误差范围未实测。' : '';
    return [s.locHint, '当前按手选起点「' + s.manual.name + '」估算直线距离。', approx]
      .filter(Boolean)
      .join(' ');
  }
  if (!s.pos) return s.locHint || '可使用设备位置，也可选择本城店铺或地标作出发点。';
  const cityKm = km(s.pos, cities[s.city]);
  let base =
    cityKm > 80
      ? '设备位置距' + regionName() + '市中心参考点约 ' + Math.round(cityKm) + ' 公里。可改选本城出发点。'
      : '已使用设备位置作出发点。';
  return [
    s.locHint,
    base +
      (s.pos.accuracy ? ' 设备报告精度约 ' + Math.round(s.pos.accuracy) + ' 米。' : '') +
      ' 距离仅为直线估算。',
  ]
    .filter(Boolean)
    .join(' ');
}
function sortAfterOriginChange() {
  const next = origin() ? 'near' : 'personal';
  s.locHint =
    next === 'near' && s.sort !== next ? '已切换为「距出发点最近」。可在排序菜单选回「为我推荐」。' : '';
  s.sort = next;
  $('sort').value = next;
}
function selectOrigin(p) {
  s.locToken++;
  $('locate').disabled = false;
  s.manual = p;
  $('origin').value = p ? String(p._i) : '';
  sortAfterOriginChange();
  if (p && !s.data.places.some(precise)) {
    s.approx = true;
    $('approx').checked = true;
  }
  s.sel = null;
  recompute();
}
function resetStreet() {
  s.streetToken++;
  s.showStreet = false;
  s.emptyNote = '';
  if (streetMap) {
    streetMap.remove();
    streetMap = null;
    markerLayer = null;
  }
  $('street').hidden = true;
  $('plot').hidden = false;
  pressed($('online'), false);
  $('online').textContent = '街道底图';
}
function resetFilters() {
  s.q = '';
  s.district = '';
  s.tag = '';
  s.fav = false;
  s.mapped = false;
  s.eligible = false;
  $('radius').value = '';
  s.plimit = 12;
  s.vlimit = 12;
  $('search').value = '';
  $('district').value = '';
}
// Portable exports contain the exact release snapshots. The served version reads the same files on demand.
async function readMapData(name) {
  const inline = $('map-data-' + name);
  if (inline) return JSON.parse(inline.textContent);
  const response = await fetch('./data/' + name + '.json');
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}
async function changeCity(id) {
  if (!Object.hasOwn(cities, id)) return;
  studio.reset();
  trip.reset();
  $('notice').textContent = '';
  $('intent').replaceChildren();
  s.locToken++;
  s.locHint = '';
  $('locate').disabled = false;
  const n = ++s.cityLoad;
  resetStreet();
  s.city = id;
  s.roads = [];
  s.manual = null;
  s.approx = false;
  $('approx').checked = false;
  $('origin').replaceChildren(new Option('选择本城店铺或地标…', ''));
  s.data = null;
  s.discovery = null;
  s.needsOrigin = false;
  s.sel = null;
  s.view = null;
  s.visible = [];
  s.films = [];
  resetFilters();
  s.sort = 'personal';
  $('sort').value = s.sort;
  document.querySelectorAll('[data-city]').forEach((b) => pressed(b, b.dataset.city === id));
  $('channel').textContent = '正在打开' + regionName() + '档案…';
  $('district').replaceChildren(new Option('全部区域', ''));
  $('tags').replaceChildren();
  $('placecount').textContent = '';
  $('videocount').textContent = '';
  $('mapname').textContent = regionName() + '点位图';
  $('detail').replaceChildren();
  $('places').replaceChildren();
  $('videos').replaceChildren();
  $('coverage').textContent = '';
  $('location').textContent = geoText();
  $('moreplaces').hidden = true;
  $('morevideos').hidden = true;
  drawPlot();
  try {
    const d = await readMapData(id);
    if (n !== s.cityLoad) return;
    if (!Array.isArray(d.places) || !Array.isArray(d.catalog)) throw new Error('目录格式不正确');
    s.data = d;
    loadRoads(id, n);
    const catalogById = new Map(d.catalog.map((video) => [video.bvid, video]));
    s.links = new Map();
    d.places.forEach((p, i) => {
      p._i = i;
      p.videos = (p.videos || []).map((video) => catalogById.get(video.bvid) || video);
      for (const v of p.videos) {
        if (!s.links.has(v.bvid)) s.links.set(v.bvid, new Set());
        s.links.get(v.bvid).add(p);
      }
    });
    studio.load(d);
    for (const p of d.places
      .filter(hasPoint)
      .sort((a, b) => Number(!precise(a)) - Number(!precise(b)) || a.name.localeCompare(b.name, 'zh-CN')))
      $('origin').add(new Option(p.name + ' · ' + (precision[p.precision] || '参考点'), String(p._i)));
    const creator = d.up?.name || '作者';
    $('channel').replaceChildren(tag('span', '', '探店 UP 主'), link(creator + ' ↗', d.up?.url));
    for (const item of [...new Set(d.places.map((p) => p.district).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, 'zh-CN'),
    ))
      $('district').add(new Option(item, item));
    const cv = d.coverage || {},
      day = cv.snapshotDate || cv.asOf;
    const pubCount = Number(cv.reportedTotal),
      limited = cv.catalogComplete === false;
    const coverageLabel = limited
      ? '已核 ' +
        d.catalog.length +
        ' 条视频' +
        (Number.isFinite(pubCount) && pubCount > 0 ? ' / 账号投稿 ' + pubCount + ' 条' : '')
      : '视频快照 ' + (day || '');
    $('channel').append(tag('span', 'coverage-badge', coverageLabel));
    $('coverage').textContent = [
      day ? '本城资料快照：' + day + '。' : '',
      cv.coordinateNote,
      cv.statusNote,
      cv.note,
    ]
      .filter((x) => typeof x === 'string')
      .join(' ');
    recompute();
  } catch (err) {
    if (n !== s.cityLoad) return;
    $('channel').textContent = regionName() + '目录暂未载入';
    message($('places'), '读取城市快照失败。请通过项目的本地启动入口打开，并重试切换城市。');
    message($('videos'), '该城市的视频快照未加载。');
  }
}
function updateProfile() {
  try {
    localStorage.setItem(
      preferenceKey,
      JSON.stringify({ prefer: [...tastes.prefer], avoid: [...tastes.avoid] }),
    );
  } catch {
    $('notice').textContent = '浏览器无法保存口味，本次浏览仍可使用。';
  }
  renderProfile();
  studio.refresh();
  s.sel = null;
  s.plimit = s.vlimit = 12;
  recompute();
}
function renderProfile() {
  const box = $('preferences');
  box.replaceChildren();
  for (const [mode, label] of [
    ['prefer', '我喜欢'],
    ['avoid', '暂时不吃'],
  ]) {
    const row = tag('div', 'taste-group');
    row.append(tag('strong', '', label));
    const pills = tag('div', 'taste-pills');
    for (const name of FoodDiscovery.keywords) {
      const button = btn(name, () => {
        const state = tastes[mode];
        if (state.has(name)) state.delete(name);
        else {
          state.add(name);
          tastes[mode === 'prefer' ? 'avoid' : 'prefer'].delete(name);
        }
        updateProfile();
        $(button.id)?.focus({ preventScroll: true });
      });
      button.id = mode + '-' + name;
      button.setAttribute('aria-label', label + name);
      pressed(button, tastes[mode].has(name));
      pills.append(button);
    }
    row.append(pills);
    box.append(row);
  }
}
function renderTags(intent) {
  const frag = document.createDocumentFragment();
  for (const { name, count } of s.discovery.tags.slice(0, 9)) {
    const b = btn(name, () => {
      s.tag = s.tag === name ? '' : name;
      s.sel = null;
      s.plimit = s.vlimit = 12;
      recompute();
      $(b.id)?.focus({ preventScroll: true });
    });
    b.id = 'filter-' + name;
    b.title = '本城有 ' + count + ' 家候选';
    pressed(b, s.tag === name);
    frag.append(b);
  }
  $('tags').replaceChildren(frag);
  const n = tastes.prefer.size + tastes.avoid.size;
  $('taste-toggle').textContent = '我的口味' + (n ? ' · ' + n : '');
  $('intent').replaceChildren();
  if (intent.labels.length > 0) {
    for (const label of intent.labels) $('intent').append(tag('span', 'parsed', label));
  }
  for (const notice of intent.notices) $('intent').append(tag('p', 'intent-notice', notice));
  $('clear-origin').hidden = !origin();
  $('reset').hidden = !(s.q || s.tag || s.district || s.fav || s.mapped || s.eligible || $('radius').value);
  if (!$('reset').hidden && !s.visible.length) {
    $('intent').append(btn('清除筛选并重试', clearFilters, 'undo-filter'));
  }
  if (!s.visible.length && n)
    $('intent').append(
      btn(
        '检查口味设置',
        () => {
          setTaste(true);
          scrollToId('taste');
        },
        'undo-filter',
      ),
    );
}
function recompute(resetView = true) {
  s.group = null;
  if (!s.data || !s.discovery) return;
  const pair = studio.parse(s.q);
  const { visible, films, ranks, intent } = s.discovery.search({
    q: pair && !pair.error ? '' : s.q,
    tag: s.tag,
    prefer: tastes.prefer,
    avoid: tastes.avoid,
    district: s.district,
    radiusKm: $('radius').value,
    distance,
    origin: origin(),
    include: (p) => (!s.fav || saved.has(key(p))) && (!s.mapped || hasPoint(p)),
    restricted: s.fav || s.mapped,
    recommendOnly: s.eligible,
  });
  s.visible = visible;
  s.films = films;
  s.needsOrigin = intent.radiusKm !== null && !origin();
  for (const p of visible) p._rank = ranks.get(p);
  if (s.sort === 'personal') visible.sort((a, b) => b._rank.score - a._rank.score || a._i - b._i);
  if (s.sort === 'near')
    visible.sort((a, b) => distanceTier(a) - distanceTier(b) || distance(a) - distance(b) || a._i - b._i);
  if (s.sort === 'videos')
    visible.sort(
      (a, b) =>
        new Set(b.videos.map((v) => v.bvid)).size - new Set(a.videos.map((v) => v.bvid)).size || a._i - b._i,
    );
  if (!visible.includes(s.sel)) s.sel = visible[0] || null;
  if (resetView) s.view = null;
  const geo = visible.filter(hasPoint).length;
  $('placecount').textContent = visible.length + ' 家店铺 · ' + geo + ' 处有坐标';
  $('videocount').textContent = films.length + ' 条视频';
  $('location').textContent = geoText();
  pressed($('onlyfav'), s.fav);
  pressed($('onlymap'), s.mapped);
  pressed($('eligible'), s.eligible);
  renderTags(intent);
  studio.suggest(s.q, pair);
  trip.render();
  renderCards();
  renderDetail();
  renderFilms();
  drawMap(resetView);
}
function refreshTripMap() {
  s.view = null;
  renderDetail();
  drawMap(true);
}
function choose(p, scroll = false, group = null) {
  if (!p) return;
  if (scroll && $('atlas').hidden) studio.show('find');
  if (!s.visible.includes(p)) {
    resetFilters();
    recompute();
    if (!s.visible.includes(p)) {
      $('notice').textContent = p.name + ' 在你的排除口味中。调整「暂时不吃」后可查看店铺。';
      setTaste(true);
      scrollToId('notice');
      return;
    }
  }
  s.sel = p;
  s.group = group;
  renderCards();
  renderDetail();
  if (hasPoint(p) && s.mapUnit && !inside(p, s.mapUnit)) s.view = centerOn(p, s.mapUnit, 0.9);
  drawMap(false);
  if (streetMap && hasPoint(p)) streetMap.panTo([p.lat, p.lon]);
  if (scroll) scrollToId(matchMedia('(max-width:780px)').matches ? 'detail' : 'atlas');
}
function renderCards() {
  const el = $('places');
  el.replaceChildren();
  for (const [i, p] of s.visible.slice(0, s.plimit).entries()) {
    const b = btn('', () => choose(p, true), 'place');
    pressed(b, p === s.sel);
    b.append(tag('span', 'num', String(i + 1).padStart(2, '0')));
    let t = tag('span');
    t.append(
      tag('span', 'place-name', p.name),
      tag(
        'span',
        'meta',
        [p.district || regionName(), precision[p.precision] || '坐标待核', distText(p)]
          .filter(Boolean)
          .join(' · '),
      ),
    );
    t.append(tag('span', 'reason', p._rank.why.join(' · ')));
    b.append(t);
    el.append(b);
  }
  if (!s.visible.length)
    message(
      el,
      s.data.places.length
        ? '当前条件下没有店铺。可以更换关键词、取消筛选，或浏览下方视频。'
        : '本城还没有完成地址核验的店铺，可先从下方视频目录浏览。',
    );
  $('moreplaces').hidden = s.plimit >= s.visible.length;
}
function mapLink(p) {
  if (!p.address || !precise(p) || isClosed(p)) return null;
  const url = new URL('https://uri.amap.com/search');
  url.searchParams.set('keyword', p.name + ' ' + p.address);
  url.searchParams.set('city', regionName());
  url.searchParams.set('callnative', '1');
  const a = link('高德搜店 ↗', url.href);
  a.className = 'map-link';
  a.title = '将该城市、店名与地址交给高德地图搜索，请核对分店';
  return a;
}
function toggleFavorite(p) {
  const k = key(p);
  if (saved.has(k)) saved.delete(k);
  else saved.add(k);
  try {
    localStorage.setItem('flavor-atlas-favorites-v1', JSON.stringify([...saved]));
  } catch {
    $('notice').textContent = '浏览器无法写入收藏，本次浏览仍可使用。';
  }
  recompute(false);
}
function scoreInfo(p) {
  const r = p._rank;
  const fold = tag('details', 'score-info');
  fold.append(tag('summary', '', r.eligible ? '为什么推荐 · 匹配分 ' + r.score : '查看风险与排序依据'));
  const parts = tag('div', 'score-parts');
  for (const [field, label] of [
    ['taste', '口味'],
    ['geo', '距离'],
    ['point', '点位'],
    ['source', '原片'],
    ['caution', '风险'],
  ]) {
    const value = r.parts[field];
    if (value || field !== 'caution')
      parts.append(tag('span', '', label + ' ' + (value > 0 ? '+' : '') + value));
  }
  fold.append(parts);
  const sources = new Map();
  for (const evidence of r.evidence) {
    const id = evidence.record?.id || evidence.bvid || evidence.source;
    if (!sources.has(id)) sources.set(id, { ...evidence, tags: [] });
    sources.get(id).tags.push(evidence.tag);
  }
  for (const evidence of sources.values()) {
    const row = tag('p');
    row.append(
      document.createTextNode(
        evidence.source + '「' + evidence.text + '」匹配 ' + evidence.tags.join('、') + ' ',
      ),
    );
    if (evidence.bvid) row.append(link('原片 ↗', evidence.record?.url || 'https://www.bilibili.com/video/' + evidence.bvid + '/'));
    fold.append(row);
  }
  fold.append(tag('p', '', '分数只用于本页的「为我推荐」排序。'));
  return fold;
}
function renderDetail() {
  const el = $('detail'),
    p = s.sel;
  el.replaceChildren();
  if (!p) {
    el.append(tag('h3', '', '暂时没有匹配的店'));
    if (s.films.length) {
      el.append(
        tag('p', '', '还有 ' + s.films.length + ' 条相关视频，可先核对原片。'),
        btn('去看原片目录', () => scrollToId('catalog')),
      );
    } else el.append(tag('p', '', '换个关键词，或放宽距离、地区和口味条件。'));
    el.append(btn('清除本次筛选', clearFilters));
    return;
  }
  const type = tag(
    'div',
    'detail-type',
    [p.district || regionName(), precision[p.precision] || '坐标待核'].join('  /  '),
  );
  const fav = btn(saved.has(key(p)) ? '★ 已收藏' : '☆ 收藏这家店', () => toggleFavorite(p), 'favorite');
  pressed(fav, saved.has(key(p)));
  type.append(fav);
  el.append(type);
  el.append(tag('h3', '', p.name), tag('p', 'address', p.address || '地址待核，请查看原视频与作者说明。'));
  if (p._rank?.warning) el.append(tag('p', 'warning', p._rank.warning));
  if (distText(p)) el.append(tag('p', 'distance', '距' + originName() + ' · ' + distText(p)));
  else if (p.precision === 'area') el.append(tag('p', 'warning', '片区示意，位置可能偏离实际入口。'));
  if (s.group?.length > 1) {
    const same = tag('label', 'detailsub', '此图点内的店铺 '),
      choices = tag('select', 'group-choice');
    for (const item of s.group) choices.add(new Option(item.name, String(item._i), false, item === p));
    choices.addEventListener('change', () => choose(s.data.places[Number(choices.value)], false, s.group));
    same.append(choices);
    el.append(same);
  }
  const actions = tag('div', 'detail-actions');
  const add = trip.action(p);
  if (add) actions.append(add);
  if (hasPoint(p)) actions.append(btn(s.manual === p ? '当前手选起点' : '设为出发点', () => selectOrigin(p)));
  const destination = mapLink(p);
  if (destination) actions.append(destination);
  if (p.address) {
    const copy = btn('复制地址', async () => {
      try {
        await navigator.clipboard.writeText(regionName() + ' ' + p.name + ' ' + p.address);
        copy.textContent = '已复制';
      } catch {
        const range = document.createRange();
        range.selectNodeContents(el.querySelector('.address'));
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        copy.textContent = '已选中，请手动复制';
      }
    });
    actions.append(copy);
  }
  if (actions.children.length) el.append(actions);
  studio.sources(p, el);
  if (p.videos.length) {
    el.append(tag('p', 'detailsub', '关联原视频 · ' + p.videos.length));
    for (const v of p.videos) {
      const source = link(v.title + ' ↗', v.url);
      source.className = 'watch';
      el.append(source);
      const advisory = videoCaution(v);
      if (advisory) el.append(tag('span', 'warning', advisory));
      if (v.reviewNote && !p.note?.includes(v.reviewNote)) el.append(tag('p', '', v.reviewNote));
    }
  }
  if (p._rank && s.visible.includes(p)) el.append(scoreInfo(p));
  const proof = tag('details', 'proof');
  proof.append(tag('summary', '', '地址与收录依据'));
  if (p.note) proof.append(tag('p', '', p.note));
  if (hasPoint(p))
    proof.append(tag('p', '', p.lat.toFixed(5) + '° N · ' + p.lon.toFixed(5) + '° E  ·  WGS84'));
  for (const [k, label] of [
    ['addressSource', '门牌来源 ↗'],
    ['coordinateSource', '参考坐标 ↗'],
    ['coordinateCrosscheck', '交叉核对 ↗'],
  ]) {
    if (safeUrl(p[k])) proof.append(link(label, p[k]));
  }
  if (p.source) proof.append(safeUrl(p.source) ? link('收录依据 ↗', p.source) : tag('p', '', p.source));
  if (proof.children.length > 1) el.append(proof);
  el.scrollTop = 0;
}
function renderFilms() {
  const el = $('videos');
  el.replaceChildren();
  for (const v of s.films.slice(0, s.vlimit)) {
    const card = tag('article', 'film'),
      h = tag('h3');
    h.append(link(v.title + ' ↗', v.url));
    const date = String(v.published ?? '').slice(0, 10);
    card.append(tag('span', 'meta', [date, v.bvid].filter(Boolean).join(' / ')), h);
    const advisory = videoCaution(v);
    if (advisory) card.append(tag('span', 'meta', advisory));
    if (v.reviewNote) card.append(tag('p', 'film-note', v.reviewNote));
    const related = [...(s.links.get(v.bvid) || [])];
    const row = tag('div', 'related');
    for (const p of related) row.append(btn(p.name + ' ↗', () => choose(p, true)));
    if (!related.length) {
      const names = (v.namedPlaces || []).join('、');
      row.append(tag('span', 'meta', (names ? '原片提及 ' + names : '作者投稿') + ' · 未纳入本城店铺'));
    }
    card.append(row);
    el.append(card);
  }
  if (!s.films.length) message(el, '当前条件下没有匹配的视频。');
  $('morevideos').hidden = s.vlimit >= s.films.length;
}
function locate() {
  if (!navigator.geolocation) {
    s.locHint = '当前浏览器不支持定位，可按城市或区域浏览。';
    $('location').textContent = s.locHint;
    return;
  }
  const token = ++s.locToken;
  $('locate').disabled = true;
  $('location').textContent = '正在请求设备位置…';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      if (token !== s.locToken) return;
      s.manual = null;
      $('origin').value = '';
      s.pos = { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy };
      s.locHint = '';
      $('locate').disabled = false;
      $('locate').textContent = '◎ 更新位置';
      sortAfterOriginChange();
      s.sel = null;
      recompute();
    },
    (error) => {
      if (token !== s.locToken) return;
      $('locate').disabled = false;
      s.locHint =
        error.code === 1
          ? '未获得定位权限，可手选本城出发点。'
          : error.code === 3
            ? '定位超时，请重试或按区域浏览。'
            : '未取得当前位置，可继续按区域浏览。';
      $('location').textContent = geoText();
      if (!origin() && s.sort === 'near') {
        s.sort = 'personal';
        $('sort').value = 'personal';
        recompute();
      }
    },
    { enableHighAccuracy: false, timeout: 9500, maximumAge: 120000 },
  );
}
document.querySelectorAll('[data-city]').forEach(
  (b) =>
    (b.onclick = () => {
      const id = b.dataset.city,
        url = new URL(location.href);
      if (url.protocol === 'file:') url.hash = 'city=' + id;
      else url.searchParams.set('city', id);
      try {
        history.replaceState(null, '', url);
      } catch {
        /* Some local file viewers forbid editing the address bar. */
      }
      changeCity(id);
    }),
);
function updateSearch(e) {
  if (e.isComposing || s.q === e.target.value) return;
  s.q = e.target.value;
  s.sel = null;
  s.plimit = s.vlimit = 12;
  recompute();
}
$('search').oninput = updateSearch;
$('search').addEventListener('compositionend', updateSearch);
$('search').onkeydown = (e) => {
  // Enter also confirms a Chinese input-method candidate. Leave that keystroke to the IME.
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || !s.data) return;
  e.preventDefault();
  updateSearch(e);
  if (studio.trySentence(s.q)) return;
  if (s.needsOrigin) {
    $('origin').focus();
    return;
  }
  const target = !s.visible.length && s.films.length ? 'catalog' : 'detail';
  $(target).focus({ preventScroll: true });
  scrollToId(target === 'detail' && !matchMedia('(max-width:780px)').matches ? 'atlas' : target);
};
$('district').onchange = (e) => {
  s.district = e.target.value;
  s.sel = null;
  s.plimit = s.vlimit = 12;
  recompute();
};
$('sort').onchange = (e) => {
  if (e.target.value === 'near' && !origin()) {
    e.target.value = s.sort;
    locate();
    return;
  }
  s.sort = e.target.value;
  s.locHint = '';
  s.sel = null;
  recompute();
};
$('onlymap').onclick = () => {
  s.mapped = !s.mapped;
  recompute();
};
$('onlyfav').onclick = () => {
  s.fav = !s.fav;
  recompute();
};
$('moreplaces').onclick = () => {
  s.plimit += 24;
  renderCards();
};
$('morevideos').onclick = () => {
  s.vlimit += 24;
  renderFilms();
};
$('locate').onclick = locate;
$('online').onclick = toggleStreet;
$('zoomin').onclick = () => zoom(0.5);
$('zoomout').onclick = () => zoom(2);
$('resetview').onclick = () => {
  const points = [...s.visible.filter(hasPoint), ...routeStops()];
  if (trip.start()) points.push(trip.start());
  s.view = bounds(points);
  if (streetMap && points.length) {
    streetMap.fitBounds(
      points.map((p) => [p.lat, p.lon]),
      { padding: [24, 24], maxZoom: 17 },
    );
  } else drawMap(true);
};
window.addEventListener('food-atlas:show-place', (event) => {
  const d = event.detail;
  if (!d || !s.data || ![s.city, regionName()].includes(d.city)) return;
  const p = s.data.places.find((row) => row.name === d.name && row.address === d.address);
  if (!p) return;
  resetFilters();
  s.sel = p;
  recompute();
  choose(p, true);
});
$('origin').onchange = (e) =>
  selectOrigin(e.target.value === '' ? null : s.data?.places[Number(e.target.value)]);
$('approx').onchange = (e) => {
  s.approx = e.target.checked;
  recompute();
};
function clearFilters() {
  resetFilters();
  s.sel = null;
  recompute();
}
function setTaste(show) {
  $('taste').hidden = !show;
  $('taste-toggle').setAttribute('aria-expanded', String(show));
}
$('reset').onclick = clearFilters;
$('taste-toggle').onclick = () => setTaste($('taste').hidden);
$('clear-taste').onclick = () => {
  tastes.prefer.clear();
  tastes.avoid.clear();
  updateProfile();
};
$('radius').onchange = () => {
  s.sel = null;
  recompute();
};
$('eligible').onclick = () => {
  s.eligible = !s.eligible;
  recompute();
};
$('clear-origin').onclick = () => {
  s.pos = null;
  s.manual = null;
  $('locate').textContent = '◎ 使用我的位置';
  $('radius').value = '';
  selectOrigin(null);
};
$('route-view').onclick = () => {
  s.view = null;
  drawMap(true);
};
const studio = setupStudio();
renderProfile();

const requestedCity = new URLSearchParams(
  location.protocol === 'file:' ? location.hash.slice(1) : location.search,
).get('city');
changeCity(Object.hasOwn(cities, requestedCity) ? requestedCity : defaultCity);
