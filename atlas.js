'use strict';
// The optional linework cannot block search or let a slow response redraw the other city.
async function loadRoads(city, generation) {
  try {
    const response = await fetch('./data/roads-' + city + '.json');
    if (!response.ok) return;
    const groups = await response.json();
    if (generation !== s.cityLoad || !Array.isArray(groups)) return;
    s.roads = groups.flatMap(({ name, level, lines }) =>
      lines.map((coords) => {
        let west = 180,
          east = -180,
          north = -90,
          south = 90;
        for (const [lon, lat] of coords) {
          west = Math.min(west, lon);
          east = Math.max(east, lon);
          north = Math.max(north, lat);
          south = Math.min(south, lat);
        }
        return { name, level, coords, west, east, north, south };
      }),
    );
    if (!s.showStreet && s.data) drawPlot();
  } catch {
    if (generation === s.cityLoad) s.roads = [];
  }
}
function drawRoads(plot, b, x, y, points) {
  if (!s.roads?.length) return;
  const paths = { 1: [], 2: [] },
    labels = [];
  const wide = b.east - b.west > 0.32;
  const detail = b.east - b.west < 0.08;
  const group = svg('g', {
    'pointer-events': 'none',
    'aria-label': '主城区主干道示意',
    class: 'road-layer',
    fill: 'none',
  });
  for (const road of s.roads) {
    if (road.west > b.east || road.east < b.west || road.north < b.south || road.south > b.north) continue;
    if (wide && road.level === 2) continue;
    const coords = road.coords.map(([lon, lat]) => [x(lon), y(lat)]);
    paths[road.level].push(
      coords.map(([px, py], i) => (i ? 'L' : 'M') + px.toFixed(1) + ' ' + py.toFixed(1)).join(''),
    );
    const name = road.name;
    if (!name || name.length > 9 || labels.length >= (wide ? 3 : 6) || labels.some((l) => l.name === name))
      continue;
    const candidates = coords.filter(([px, py]) => px > 65 && px < 575 && py > 46 && py < 258);
    for (const [px, py] of candidates) {
      if (labels.some((l) => Math.abs(l.x - px) < 116 && Math.abs(l.y - py) < 48)) continue;
      if (points.some((p) => Math.abs(x(p.lon) - px) < 47 && Math.abs(y(p.lat) - py) < 32)) continue;
      labels.push({ name, x: px, y: py });
      break;
    }
  }
  for (const level of [2, 1]) {
    if (!paths[level].length) continue;
    const d = paths[level].join('');
    const width = (detail ? 4 : wide ? 1.25 : 2.2) * (level === 1 ? 1 : 0.67);
    group.append(
      svg('path', { d, stroke: '#d4ddcc', 'stroke-width': width + 0.8 }),
      svg('path', { d, stroke: level === 1 ? '#fffdf5' : '#f8fbf6', 'stroke-width': width }),
    );
  }
  for (const label of labels)
    group.append(
      svg(
        'text',
        {
          x: label.x,
          y: label.y,
          'font-size': 10,
          fill: '#6a7461',
          stroke: '#f0f4e8',
          'stroke-width': 3,
          'paint-order': 'stroke',
          'text-anchor': 'middle',
        },
        label.name,
      ),
    );
  plot.append(group);
}
function bounds(points) {
  if (!points.length) {
    let c = cities[s.city];
    return { west: c.lon - 0.12, east: c.lon + 0.12, south: c.lat - 0.08, north: c.lat + 0.08 };
  }
  let west = 180,
    east = -180,
    south = 90,
    north = -90;
  for (const p of points) {
    west = Math.min(west, p.lon);
    east = Math.max(east, p.lon);
    south = Math.min(south, p.lat);
    north = Math.max(north, p.lat);
  }
  const midx = (east + west) / 2,
    midy = (north + south) / 2,
    dy = Math.max(0.003, (north - south) * 1.28),
    dx = Math.max(0.006, (east - west) * 1.28, (dy * (594 / 285)) / Math.cos(radians(midy))),
    height = Math.max(dy, (dx * Math.cos(radians(midy))) / (594 / 285));
  return { west: midx - dx / 2, east: midx + dx / 2, south: midy - height / 2, north: midy + height / 2 };
}
function inside(p, b) {
  return p.lon >= b.west && p.lon <= b.east && p.lat >= b.south && p.lat <= b.north;
}
function centerOn(p, b, factor) {
  const w = Math.max(0.0015, Math.min(40, (b.east - b.west) * factor)) / 2,
    h = Math.max(0.001, Math.min(25, (b.north - b.south) * factor)) / 2;
  return { west: p.lon - w, east: p.lon + w, south: p.lat - h, north: p.lat + h };
}
function svg(name, attrs, text) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}
function addHydrography(plot, b, x, y, points) {
  const layers = window.FOOD_ATLAS_RIVERS?.[s.city] || [];
  if (s.city === 'wuhan' && b.east - b.west < 0.12) return false;
  const clip = svg('clipPath', { id: 'water-clip' });
  clip.append(svg('rect', { x: 12, y: 9, width: 616, height: 304 }));
  const defs = svg('defs', {});
  defs.append(clip);
  plot.append(defs);
  const group = svg('g', {
      'clip-path': 'url(#water-clip)',
      'pointer-events': 'none',
      'aria-label': '公开来源的河流中心线',
    }),
    labels = [];
  for (const layer of layers) {
    const coords = layer.lines.map((line) => line.map(([lon, lat]) => [x(lon), y(lat)]));
    const path = coords
      .map((line) =>
        line.map(([px, py], i) => (i ? 'L' : 'M') + px.toFixed(1) + ' ' + py.toFixed(1)).join(' '),
      )
      .join(' ');
    const w = layer.weight === 1 ? 5.5 : layer.weight === 2 ? 3.5 : 1.8;
    group.append(
      svg('path', {
        class: 'river-line',
        d: path,
        stroke: '#a7c8c6',
        'stroke-width': w + 1.8,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        fill: 'none',
      }),
      svg('path', {
        d: path,
        stroke: layer.weight === 3 ? '#95b9b7' : '#85b3b3',
        'stroke-width': w,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        fill: 'none',
      }),
    );
    const candidates = [];
    const labelWidth = layer.name.length * 10;
    for (const line of coords) {
      for (let i = 1; i < line.length; i++) {
        const [a1, a2] = line[i - 1],
          [b1, b2] = line[i];
        for (const t of [0, 0.25, 0.5, 0.75]) {
          const px = a1 + (b1 - a1) * t,
            py = a2 + (b2 - a2) * t - 6;
          if (px < 30 + labelWidth / 2 || px > 606 - labelWidth / 2 || py < 30 || py > 265) continue;
          if (
            labels.some((v) => Math.abs(v[0] - px) < (v[2] + labelWidth) / 2 + 10 && Math.abs(v[1] - py) < 16)
          )
            continue;
          let gap = 40;
          for (const place of points) {
            const xx = x(place.lon),
              yy = y(place.lat);
            gap = Math.min(gap, Math.hypot((xx - px) * 0.6, yy - py));
          }
          candidates.push([gap - 0.028 * Math.abs(px - 315) - 0.018 * Math.abs(py - 150), px, py]);
        }
      }
    }
    if (candidates.length) {
      const [, px, py] = candidates.sort((a, b) => b[0] - a[0])[0];
      labels.push([px, py, labelWidth, layer.name]);
    }
  }
  for (const [px, py, , name] of labels)
    group.append(
      svg(
        'text',
        {
          class: 'river-label',
          x: px,
          y: py,
          'text-anchor': 'middle',
          'font-size': 12,
          'font-weight': 650,
          fill: '#33696a',
          stroke: '#e7eddd',
          'stroke-width': 3,
          'paint-order': 'stroke',
        },
        name,
      ),
    );
  plot.append(group);
  return layers.length > 0;
}
function hydroCredit(hasLayer) {
  const label = routeStops().length ? '编号 · 直线顺序  /  ' : origin() ? '蓝圈 · 起点  /  ' : '';
  const n = $('mapnote');
  n.replaceChildren(document.createTextNode(label + '离线图 · '));
  if (s.city === 'wuhan') {
    if (!hasLayer) n.append(document.createTextNode('高倍视野隐藏概化河线 · '));
    n.append(
      link(
        'Natural Earth',
        'https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-rivers-lake-centerlines/',
      ),
    );
    n.append(document.createTextNode(' · '));
  }
  n.append(
    link('© OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'),
    document.createTextNode(' · '),
    link('ODbL', 'https://opendatacommons.org/licenses/odbl/1-0/'),
  );
}
function initialFrame(points) {
  const city = cities[s.city];
  const radius = s.city === 'fuzhou' ? 8 : 14;
  const core = points.filter((p) => km(city, p) <= radius);
  // Keep occasional suburban outliers accessible through 全览, without compressing the city centre.
  if (core.length < 2 || core.length < points.length * 0.75) return points;
  if (s.sel && hasPoint(s.sel) && !core.includes(s.sel)) core.push(s.sel);
  return core;
}
function drawPlot() {
  const plot = $('plot'),
    stops = routeStops(),
    points = s.visible.filter(hasPoint);
  plot.replaceChildren();
  $('route-view').hidden = stops.length < 1;
  const start = trip.start();
  let included = stops.length ? [...stops] : [...points];
  if (
    stops.length &&
    precise(s.sel || {}) &&
    s.visible.length !== s.data.places.length &&
    !stops.includes(s.sel)
  )
    included.push(s.sel);
  if (!stops.length && s.data && points.length && s.visible.length === s.data.places.length) {
    included = initialFrame(points);
  }
  if (start && included.length) included.push(start);
  const b = s.view || bounds(included);
  const onMap = points.filter((p) => inside(p, b)).length;
  $('mapname').textContent =
    regionName() +
    (stops.length ? '行程图' : '点位图') +
    (onMap < points.length ? ' · 视野内 ' + onMap + ' 处' : '');
  s.mapUnit = b;
  const x = (v) => 22 + ((v - b.west) / (b.east - b.west)) * 594,
    y = (v) => 310 - ((v - b.south) / (b.north - b.south)) * 285;
  for (let i = 0; i < 7; i++) {
    const cx = 22 + i * 99;
    plot.append(
      svg('line', { x1: cx, y1: 15, x2: cx, y2: 315, stroke: '#c6d2bd', 'stroke-dasharray': '2 4' }),
    );
    if (i % 2 === 0)
      plot.append(
        svg(
          'text',
          { x: cx === 616 ? 570 : cx, y: 328, fill: '#5f6b5e', 'font-size': 10 },
          (b.west + ((b.east - b.west) * i) / 6).toFixed(3) + '° E',
        ),
      );
  }
  for (let i = 0; i < 5; i++) {
    const cy = 25 + i * 71;
    plot.append(
      svg('line', { x1: 18, y1: cy, x2: 616, y2: cy, stroke: '#c6d2bd', 'stroke-dasharray': '2 4' }),
    );
  }
  drawRoads(plot, b, x, y, [...points, ...stops]);
  const hydro = addHydrography(plot, b, x, y, points);
  plot.append(svg('text', { x: 607, y: 19, fill: '#526b54', 'text-anchor': 'end', 'font-size': 11 }, '↑ 北'));
  const midLat = (b.south + b.north) / 2,
    kmPerPixel = ((b.east - b.west) * 111.32 * Math.cos(radians(midLat))) / 594;
  const scale = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500]
    .filter((d) => d / kmPerPixel <= 85)
    .at(-1);
  if (scale) {
    const end = 35 + scale / kmPerPixel;
    plot.append(
      svg('path', { d: 'M35 282v5H' + end + 'v-5', fill: 'none', stroke: '#526b54', 'stroke-width': 1.5 }),
      svg(
        'text',
        { x: 35, y: 278, fill: '#526b54', 'font-size': 10 },
        scale < 1 ? scale * 1000 + ' 米' : scale + ' 公里',
      ),
    );
  }
  const districts = new Map();
  for (const p of points) {
    if (!p.district || !inside(p, b)) continue;
    const group = districts.get(p.district) || [];
    group.push(p);
    districts.set(p.district, group);
  }
  const used = [];
  for (const [name, pts] of [...districts].sort((a, b) => b[1].length - a[1].length)) {
    const avg = {
        lon: pts.reduce((n, p) => n + p.lon, 0) / pts.length,
        lat: pts.reduce((n, p) => n + p.lat, 0) / pts.length,
      },
      xx = x(avg.lon) + 9,
      yy = y(avg.lat) - 12;
    if (
      used.some(([px, py]) => Math.abs(xx - px) < 52 && Math.abs(yy - py) < 19) ||
      xx > 585 ||
      yy < 18 ||
      used.length >= 8
    )
      continue;
    used.push([xx, yy]);
    const label = svg(
      'text',
      {
        x: xx,
        y: yy,
        fill: '#435d42',
        stroke: '#e8ecd9',
        'stroke-width': 3,
        'paint-order': 'stroke',
        'font-size': 11,
      },
      name,
    );
    label.append(svg('title', {}, '按本区已收录点位计算的标签位置'));
    plot.append(label);
  }
  if (stops.length) {
    const line = [trip.start(), ...stops]
      .filter(Boolean)
      .map((p) => x(p.lon) + ',' + y(p.lat))
      .join(' ');
    for (const [stroke, width] of [
      ['#fffdf5', 6],
      ['#c74f28', 3],
    ]) {
      plot.append(
        svg('polyline', {
          class: 'route-line',
          stroke,
          points: line,
          'stroke-width': width,
          fill: 'none',
          'stroke-linejoin': 'round',
          'stroke-dasharray': width === 3 ? '7 4' : 'none',
          'pointer-events': 'none',
        }),
      );
    }
  }
  const bins = new Map();
  for (const p of points) {
    if (stops.includes(p) || !inside(p, b)) continue;
    const px = x(p.lon),
      py = y(p.lat),
      k = Math.floor(px / 19) + ',' + Math.floor(py / 19);
    if (!bins.has(k)) bins.set(k, []);
    bins.get(k).push(p);
  }
  function mark(arr, p, active) {
    const xx = x(p.lon),
      yy = y(p.lat),
      cluster = arr.length > 1;
    const g = svg('g', {
      class: 'marker',
      tabindex: 0,
      role: 'button',
      'aria-label': cluster ? arr.length + ' 家店铺，放大查看' : p.name,
      transform: 'translate(' + xx + ',' + yy + ')',
    });
    g.append(
      svg(
        'title',
        {},
        cluster
          ? arr
              .map((i) => i.name)
              .slice(0, 5)
              .join('、')
          : p.name,
      ),
    );
    g.append(
      svg('circle', {
        r: active ? 11 : cluster ? 9.5 : 6.5,
        fill: active ? '#a83b20' : cluster ? '#344f3c' : palette[p.precision],
        stroke: active ? '#fff5c8' : '#f7f6e6',
        'stroke-width': active ? 2.5 : 1.5,
      }),
    );
    if (cluster)
      g.append(svg('text', { 'text-anchor': 'middle', y: 3.5, fill: 'white', 'font-size': 10 }, arr.length));
    else if (active) g.append(svg('circle', { r: 2.5, fill: 'white' }));
    const hit = () => {
      if (cluster) {
        s.view = centerOn(p, b, 0.48);
        choose(p, false, arr);
      } else choose(p);
    };
    g.addEventListener('click', hit);
    g.addEventListener('keydown', (e) => {
      if (['Enter', ' '].includes(e.key)) {
        e.preventDefault();
        hit();
      }
    });
    plot.append(g);
  }
  let activeBin = null;
  for (const arr of bins.values()) {
    if (arr.includes(s.sel)) activeBin = arr;
    else mark(arr, arr[0], false);
  }
  if (activeBin) mark(activeBin, s.sel, true);
  const ref = stops.length ? trip.start() : origin();
  if (ref && inside(ref, b)) {
    const c = svg('circle', {
      cx: x(ref.lon),
      cy: y(ref.lat),
      r: 12,
      fill: 'none',
      stroke: '#286e98',
      'stroke-width': 2,
      'pointer-events': 'none',
    });
    c.append(svg('title', {}, '出发点：' + originName()));
    plot.append(c);
  }
  drawStopLabels(plot, stops, b, x, y);
  if (!stops.length && s.sel && hasPoint(s.sel) && inside(s.sel, b))
    drawName(plot, s.sel, x(s.sel.lon), y(s.sel.lat), []);
  $('mapempty').hidden = !!(points.length || stops.length) && !s.emptyNote;
  $('mapempty').textContent = s.emptyNote || '当前筛选没有可绘制的坐标。';
  hydroCredit(hydro);
}
function routeStops() {
  return trip.isOpen() ? trip.points() : [];
}
function drawName(plot, p, x, y, occupied) {
  const name = p.name.length > 15 ? p.name.slice(0, 14) + '…' : p.name;
  const width = Array.from(name).reduce((w, c) => w + (/[^\x00-\xff]/.test(c) ? 12 : 7), 18);
  const left = Math.max(7, Math.min(633 - width, x - width / 2));
  for (const offset of [-45, 17, -72, 44]) {
    const top = y + offset;
    if (
      top < 4 ||
      top > 295 ||
      occupied.some(
        (box) => box.left < left + width && box.right > left && box.top < top + 24 && box.bottom > top,
      )
    )
      continue;
    const g = svg('g', { 'pointer-events': 'none' });
    g.append(svg('rect', { x: left, y: top, width, height: 24, rx: 6, fill: '#fffdf4', stroke: '#d6ccb5' }));
    g.append(
      svg(
        'text',
        {
          x: left + width / 2,
          y: top + 16,
          'font-size': 12,
          'font-weight': 700,
          fill: '#244237',
          'text-anchor': 'middle',
        },
        name,
      ),
    );
    plot.append(g);
    occupied.push({ left, right: left + width, top, bottom: top + 24 });
    return;
  }
}
function drawStopLabels(plot, stops, b, x, y) {
  const pins = [];
  for (const [n, p] of stops.entries()) {
    if (!inside(p, b)) continue;
    const px = x(p.lon),
      py = y(p.lat);
    let left = px,
      top = py;
    // Separate almost coincident stops without moving the geographical line endpoints.
    for (let i = 0; i < 24 && pins.some((q) => Math.hypot(q.left - left, q.top - top) < 26); i++) {
      const angle = (i * Math.PI) / 4,
        r = 29 * (1 + Math.floor(i / 8));
      left = Math.max(16, Math.min(622, px + r * Math.cos(angle)));
      top = Math.max(16, Math.min(305, py + r * Math.sin(angle)));
    }
    pins.push({ p, left, top, n, px, py });
  }
  const occupied = pins.map(({ left, top }) => ({
    left: left - 14,
    right: left + 14,
    top: top - 14,
    bottom: top + 14,
  }));
  for (const { p, left, top, n, px, py } of pins) {
    if (left !== px || top !== py)
      plot.append(svg('line', { x1: px, x2: left, y1: py, y2: top, stroke: '#9a4b28', 'stroke-width': 1.3 }));
    const g = svg('g', {
      class: 'marker route-stop',
      tabindex: 0,
      role: 'button',
      'aria-label': '第 ' + (n + 1) + ' 站 ' + p.name,
      transform: 'translate(' + left + ',' + top + ')',
    });
    g.append(
      svg('title', {}, p.name),
      svg('circle', {
        r: 12,
        fill: p === s.sel ? '#173f34' : '#b64824',
        stroke: '#fffaf0',
        'stroke-width': 2.5,
      }),
      svg(
        'text',
        { 'text-anchor': 'middle', y: 4, 'font-size': 12, 'font-weight': 700, fill: '#fff' },
        n + 1,
      ),
    );
    g.addEventListener('click', () => choose(p));
    g.addEventListener('keydown', (e) => {
      if (['Enter', ' '].includes(e.key)) {
        e.preventDefault();
        choose(p);
      }
    });
    plot.append(g);
    drawName(plot, p, left, top, occupied);
  }
}
// Desktop drag and one-finger horizontal pan keep the page vertically scrollable.
function bindAtlasPan() {
  const plot = $('plot');
  let drag;
  plot.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary || !s.mapUnit || event.target.closest('.marker')) return;
    const { width, height } = plot.getBoundingClientRect();
    drag = {
      x: event.clientX,
      y: event.clientY,
      b: s.mapUnit,
      id: event.pointerId,
      scale: Math.min(width / 640, height / 340),
    };
    plot.setPointerCapture(event.pointerId);
  });
  plot.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { x, y, b, scale } = drag;
    const dx = ((x - event.clientX) * (b.east - b.west)) / (594 * scale);
    const dy = ((event.clientY - y) * (b.north - b.south)) / (285 * scale);
    plot.classList.add('panning');
    s.view = { west: b.west + dx, east: b.east + dx, north: b.north + dy, south: b.south + dy };
    drawPlot();
  });
  plot.addEventListener('lostpointercapture', () => {
    drag = null;
    plot.classList.remove('panning');
  });
}
document.addEventListener('DOMContentLoaded', bindAtlasPan, { once: true });

function drawMap(fit = true) {
  if (s.showStreet && streetMap) {
    markerLayer.clearLayers();
    const stops = routeStops(),
      pts = s.visible.filter(hasPoint);
    $('route-view').hidden = !stops.length;
    for (const p of pts) {
      const selected = p === s.sel;
      const m = window.L.circleMarker([p.lat, p.lon], {
        radius: selected ? 9 : 5,
        color: '#fff9df',
        weight: selected ? 3 : 1,
        fillColor: selected ? '#a83b20' : palette[p.precision],
        fillOpacity: 0.95,
      }).addTo(markerLayer);
      m.bindTooltip(tag('span', '', p.name));
      m.on('click', () => choose(p));
    }
    if (origin() && (!stops.length || trip.start()))
      window.L.circleMarker([origin().lat, origin().lon], {
        radius: 12,
        color: '#286e98',
        weight: 2,
        fill: false,
        interactive: false,
      }).addTo(markerLayer);
    const line = [trip.start(), ...stops].filter(Boolean);
    if (stops.length) {
      window.L.polyline(
        line.map((p) => [p.lat, p.lon]),
        { color: '#aa4120', weight: 4, dashArray: '7 6', interactive: false },
      ).addTo(markerLayer);
      stops.forEach((p, i) => {
        const pin = window.L.divIcon({ className: 'trip-pin', html: String(i + 1), iconSize: [27, 27] });
        window.L.marker([p.lat, p.lon], { icon: pin, title: p.name })
          .bindTooltip(tag('span', '', p.name))
          .addTo(markerLayer)
          .on('click', () => choose(p));
      });
    }
    if (fit) {
      const frame = stops.length ? line : [...pts, trip.start()].filter(Boolean);
      if (frame.length > 1)
        streetMap.fitBounds(
          frame.map((p) => [p.lat, p.lon]),
          { padding: [24, 24], maxZoom: 17 },
        );
      else
        streetMap.setView(
          frame.length ? [frame[0].lat, frame[0].lon] : [cities[s.city].lat, cities[s.city].lon],
          frame.length ? 16 : 12,
        );
    }
    $('mapempty').hidden = !!(pts.length || stops.length);
    $('mapempty').textContent = '当前没有已核坐标。';
    $('mapnote').textContent = '联网街道底图 · WGS84';
  } else drawPlot();
}
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  if (!leafletPromise) {
    leafletPromise = new Promise((resolve, reject) => {
      if (!document.querySelector('link[data-leaflet]')) {
        const l = tag('link');
        l.rel = 'stylesheet';
        l.href = './vendor/leaflet/leaflet.css';
        l.dataset.leaflet = '';
        document.head.append(l);
      }
      const e = tag('script');
      e.src = './vendor/leaflet/leaflet.js';
      e.onload = resolve;
      e.onerror = () => {
        leafletPromise = null;
        reject(new Error('地图组件不可用'));
      };
      document.head.append(e);
    });
  }
  return leafletPromise;
}
async function toggleStreet() {
  if (!s.data) return;
  if (s.showStreet) {
    resetStreet();
    drawPlot();
    return;
  }
  const token = ++s.streetToken;
  try {
    await loadLeaflet();
    if (token !== s.streetToken) return;
    s.showStreet = true;
    s.emptyNote = '';
    $('plot').hidden = true;
    $('street').hidden = false;
    pressed($('online'), true);
    $('online').textContent = '离线点位图';
    streetMap = window.L.map($('street'), { zoomControl: false, scrollWheelZoom: false, maxZoom: 18 });
    markerLayer = window.L.layerGroup().addTo(streetMap);
    let ok = 0,
      failed = 0;
    const tile = window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    });
    tile.on('tileload', () => ok++);
    tile.on('tileerror', () => failed++);
    tile.on('load', () => {
      if (!ok && failed)
        setTimeout(() => {
          if (token !== s.streetToken || ok) return;
          resetStreet();
          drawPlot();
          $('location').textContent = (geoText() + ' 街道底图未能联网，已恢复离线坐标图。').trim();
        }, 0);
    });
    tile.addTo(streetMap);
    drawMap(true);
  } catch {
    if (token === s.streetToken) {
      resetStreet();
      drawPlot();
      $('location').textContent = (geoText() + ' 街道底图不可用，已恢复离线坐标图。').trim();
    }
  }
}
function zoom(factor) {
  if (!s.data) return;
  if (streetMap) {
    factor < 1 ? streetMap.zoomIn() : streetMap.zoomOut();
    return;
  }
  const b = s.mapUnit || bounds([]);
  const target =
    s.sel && precise(s.sel) && inside(s.sel, b)
      ? s.sel
      : { lat: (b.south + b.north) / 2, lon: (b.west + b.east) / 2 };
  s.view = centerOn(target, b, factor);
  drawPlot();
}
