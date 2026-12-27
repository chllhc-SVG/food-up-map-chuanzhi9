// Local evidence desk. Drafts never reach ranking without the reviewer's confirmation.
(function (host) {
  'use strict';
  const MAX_TEXT = 240000,
    MAX_QUOTE = 480,
    MAX_DISH = 42;
  const norm = (s) =>
    String(s ?? '')
      .normalize('NFKC')
      .replace(/\s+/g, '')
      .toLowerCase();
  const stances = new Map([
    ['uncertain', '待判断'],
    ['positive', '推荐'],
    ['neutral', '仅提及'],
    ['mixed', '有好有坏'],
    ['negative', '不推荐'],
  ]);
  const labels = {
    summary: 'AI 摘要草稿',
    subtitle: '个人字幕',
    ocr: '本地识字',
    json: '导入草稿',
    demo: '虚构演示',
  };
  function parseBV(s) {
    const input = String(s || '').trim();
    if (/^BV[a-zA-Z0-9]{10}$/.test(input)) return input;
    try {
      const u = new URL(input);
      if (
        ['http:', 'https:'].includes(u.protocol) &&
        ['www.bilibili.com', 'm.bilibili.com', 'bilibili.com'].includes(u.hostname)
      )
        return u.pathname.match(/^\/video\/(BV[a-zA-Z0-9]{10})\/?$/)?.[1] || '';
    } catch {
      /* Short links and unknown hosts cannot establish a local match. */
    }
    return '';
  }
  function validTime(t) {
    return Number.isFinite(t) && t >= 0 && t < 86400;
  }
  function linkFor(bvid, start) {
    if (!bvid || parseBV(bvid) !== bvid) return '';
    return 'https://www.bilibili.com/video/' + bvid + '/' + (validTime(start) ? '?t=' + Math.floor(start) : '');
  }
  function timeLabel(t) {
    if (!validTime(t)) return '未标时间';
    const pad = (n) => ('0' + Math.floor(n)).slice(-2);
    return (t >= 3600 ? pad(t / 3600) + ':' : '') + pad((t % 3600) / 60) + ':' + pad(t % 60);
  }
  function seconds(s) {
    const terms = s.replace(',', '.').split(':').map(Number);
    if (terms.slice(1).some((n) => n >= 60)) throw Error('时间格式有误，请核对时、分、秒。');
    const n = terms.reduce((a, b) => a * 60 + b, 0);
    if (!validTime(n)) throw Error('单条原片时间须在 24 小时内。');
    return n;
  }
  const timing =
    /^\[?((?:\d{1,2}:)?\d{1,3}:\d{2}(?:[,.]\d{1,3})?)\]?(?:\s*-->\s*((?:\d{1,2}:)?\d{1,3}:\d{2}(?:[,.]\d{1,3})?))?\s*(.*)$/;
  function parseCues(input) {
    if (input.length > MAX_TEXT) throw Error('字幕较长，请分段导入，每次不超过 24 万字符。');
    const lines = input.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
    const cues = [];
    let cue = null,
      metadata = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) {
        cue = null;
        metadata = false;
        continue;
      }
      if (/^(WEBVTT|NOTE|STYLE|REGION)(?:\s|$)/i.test(line)) {
        metadata = true;
        continue;
      }
      const m = line.match(timing);
      if (m) {
        metadata = false;
        const start = seconds(m[1]),
          end = m[2] ? seconds(m[2]) : null;
        if ((end !== null && end <= start) || m[3].startsWith('-->'))
          throw Error('字幕的结束时间必须晚于开始时间。');
        const content = m[3].replace(/^(?:(?:align|position|line|vertical|size|region):\S+\s*)+/, '');
        cue = { start, end, quote: content };
        cues.push(cue);
      } else if (!metadata && cue && !(timing.test((lines[i + 1] || '').trim()) && /^\d+$/.test(line))) {
        cue.quote += (cue.quote ? ' ' : '') + line;
      }
    }
    const valid = cues
      .map((c) => ({ ...c, quote: c.quote.replace(/<[^>]{0,100}>/g, '').trim() }))
      .filter((c) => c.quote);
    if (!valid.length) throw Error('请使用 SRT、VTT 或每行以 00:12 开头的带时文本。无时间摘要可用 JSON 导入。');
    if (valid.length > 2500) throw Error('每次最多读取 2500 个片段，请拆分字幕再试。');
    if (valid.some((c) => c.quote.length > MAX_QUOTE)) throw Error('单条字幕超过 480 字，请拆成更短的带时片段。');
    return valid.sort((a, b) => a.start - b.start);
  }
  function opinion(quote, predict) {
    const raw = norm(quote).replace(/不难吃|不踩雷|不会踩雷|没有踩雷|没踩雷/g, '');
    // Strip negated positive expressions first, so 不会回购 is never read as 回购.
    const stripped = raw.replace(
      /不(?:会|再|想|建议|打算|考虑|愿意|可能|推荐)?(?:再|去)?回购|不(?:会|再|建议|想|值得|可能|打算|考虑|愿意)?再?推荐|不值得|不喜欢|不太好吃|不够好吃|不怎么好吃|不好吃|不好喝|别点|别来|踩了?雷|难吃|失望|劝退|太咸|偏咸|偏油|太腻|太甜|偏甜|不太行|不建议|不会再|避雷|一般般|没那么好吃|没那么好喝|太贵/g,
      '',
    );
    const no = stripped !== raw;
    const yes = /好吃|好喝|喜欢|推荐|值得|美味|必点|惊艳|很香|很棒|绝了|想再来|还会来|很满意|好评|回购/.test(
      stripped,
    );
    if (
      /[吗呢么](?:[。！!~，,]|$)|是否|推不推荐|会不会|回不回购|要不要|好不好|值不值|怎么样|能不能|如何|难道/.test(
        raw,
      ) ||
      /[?？]|没点|没有吃|没吃过|没尝|听说|有人说|据说|店员说|店里推荐|店里的推荐|招牌推荐|是不是|并非|算不上|没觉得|不是很|也不太|并不|不太|下次试|没[有]?(?:想象|预想)中/.test(
        raw,
      ) ||
      /(?:不会|没有|没)让.{0,4}失望|(?:不怎么|不想|没那么|没有那么|不见得|不是|不算|没啥|谈不上).{0,5}(?:好吃|好喝|喜欢|推荐|回购|值得)/.test(
        raw,
      )
    )
      return { stance: 'uncertain', reason: '问句或语义不确定' };
    if ((no && yes) || /但[是]?|不过|然而|可惜|虽然|只是/.test(raw))
      return { stance: 'mixed', reason: '褒贬并存或含转折' };
    if (no || yes) return { stance: no ? 'negative' : 'positive', reason: '字幕评价词' };
    const guess = predict?.(quote);
    if (guess && ['negative', 'positive', 'mixed'].includes(guess.stance))
      return { stance: guess.stance, reason: '本地模型建议' };
    return { stance: 'uncertain', reason: '未识别出明确评价' };
  }
  // Dish labels are suggestions. Never create an ingredient absent from the supplied cue.
  const menu =
    /咸蛋黄狮子头|五花肉笋芽|牛肉热干面|热干面|牛肉面|清汤面|凉面|拌面|拉面|意面|面条|炒面|担担面|牛肉粉|牛肉丸|牛肉火锅|牛肉|酸菜鱼|羊肉|鸡油豆干|鸡腿|鸡排|牛排|炸鸡|鸡翅|汉堡|披萨|猪排|焙茶龙眼|抹茶橘子|大米蛋糕|芝士蛋糕|蛋糕|泡芙|蛋挞|鲷鱼烧|冰淇淋|冰激凌|刨冰|提拉米苏|糖水|奶茶|甜品|美式咖啡|拿铁|咖啡|烧烤|火锅|面线糊|烧麦|虾饺|鱼丸|肉燕|饺子|烤鱼|米粉|炒饭|锅包肉|肉夹馍|小龙虾|虾仁|煎饺|吐司|寿司|冰饭|gelato|pasta/gi;
  function parseRows(input, bvid) {
    if (input.length > MAX_TEXT) throw Error('草稿较长，请分次导入。');
    let data;
    try {
      data = JSON.parse(input);
    } catch {
      throw Error('无法读取 JSON 草稿，请检查引号与括号。');
    }
    const rows = Array.isArray(data) ? data : data?.rows;
    if (!Array.isArray(rows) || !rows.length || rows.length > 500) throw Error('JSON 需包含 1 至 500 条草稿。');
    if (data.bvid && data.bvid !== bvid) throw Error('JSON 的 BV 号与当前原片不一致。');
    return rows.map((r, i) => {
      if (!r || typeof r !== 'object' || (r.bvid && r.bvid !== bvid))
        throw Error('第 ' + (i + 1) + ' 条草稿的 BV 号或结构有误。');
      const { quote, start = null, end = null, place = '', dish = '', stance = 'uncertain' } = r;
      if (
        typeof quote !== 'string' ||
        !quote.trim() ||
        quote.length > MAX_QUOTE ||
        typeof place !== 'string' ||
        place.length > 180 ||
        typeof dish !== 'string' ||
        dish.length > MAX_DISH ||
        !stances.has(stance) ||
        (start !== null && !validTime(start)) ||
        (end !== null && (!validTime(start) || !validTime(end) || end <= start))
      )
        throw Error('第 ' + (i + 1) + ' 条的引文、时间、菜名或态度无效。时间使用秒数。');
      return { quote: quote.trim(), place, dish, stance, start, end };
    });
  }
  function linked(data, bvid) {
    return data.places.filter((p) => p.videos?.some((v) => v.bvid === bvid));
  }
  function analyzeCues(cues, places, video, predict, dishNames = [], cityPlaces = []) {
    const rows = [];
    const names = places.map((p) => norm(p.name));
    const extra = (video.namedPlaces || []).map(norm).filter((n) => n && !names.some((p) => p.includes(n)));
    // A different shop named in the user's subtitle disproves the single-shop fallback.
    const otherShops = [
      ...new Set(
        cityPlaces
          .map((p) => norm(p.name))
          .filter((name) => name.length >= 3 && !names.some((candidate) => candidate.includes(name))),
      ),
    ];
    const single =
      places.length === 1 &&
      !extra.length &&
      !video.indexStatus &&
      !/合集|探了几家|多店|盘点|[两二三四五六七八九十\d]+家/.test(video.title);
    const storeWords = [...new Set([...names, ...extra])]
      .filter((n) => n.length >= 2)
      .sort((a, b) => b.length - a.length);
    const knownDishes = [...new Set(dishNames.map(norm).filter(Boolean))];
    let last = null,
      lastCue = null,
      detached = false;
    for (const c of cues) {
      const q = norm(c.quote);
      const hits = places.filter((p, i) => names[i].length >= 2 && q.includes(names[i]));
      const outside = extra.some((n) => q.includes(n)) || otherShops.some((n) => q.includes(n));
      const transition = q.search(
        /(?:下|上|前|另|换|第[一二三四五六七八九十0-9]+)一?家|下一站|上一站|隔壁|换个店|另一间|第[一二三四五六七八九十0-9]+站/,
      );
      const change = transition >= 0;
      const previous = /(?:上|前)一?(?:家|站|间|个店)|刚才那家|之前那家|前面那家/.test(q);
      const crossesStores = previous || (change && hits.length && q.indexOf(norm(hits[0].name)) < transition);
      let location = null,
        context = null,
        hint = '待核分店';
      if (hits.length === 1 && !outside && !crossesStores) {
        location = hits[0];
        hint = '字幕点名';
      } else if (!hits.length && !outside && !change && !previous) {
        if (last && c.start - lastCue.start <= 20) {
          location = last;
          context = lastCue;
          hint = '上文推测，请核分店';
        } else if (single && !detached) {
          location = places[0];
          hint = '原片关联，请核分店';
        }
      }
      if (hits.length || outside || change || previous) {
        last = location;
        lastCue = c;
        detached = !location;
      }
      // A name containing 咖啡 is not, by itself, evidence that the speaker tried coffee.
      const search = storeWords.reduce((line, n) => line.replaceAll(n, ''), q);
      // The clip's own dish names improve recall only if the new cue explicitly contains them.
      const full = [
        ...new Set([...knownDishes.filter((word) => search.includes(word)), ...(search.match(menu) || [])]),
      ];
      const dishes = full.filter((word) => !full.some((other) => other !== word && other.includes(word)));
      const verdict = opinion(c.quote, predict);
      if (!dishes.length && verdict.stance === 'uncertain' && cues.length > 1) continue;
      if (!dishes.length) dishes.push('');
      for (const dish of dishes) {
        const stance = dishes.length > 1 ? 'uncertain' : verdict.stance;
        rows.push({
          ...c,
          context,
          location,
          dish,
          stance,
          hint: hint + ' · ' + (dishes.length > 1 ? '多道菜，分别核对' : verdict.reason),
        });
      }
    }
    return rows;
  }
  const demoPlaces = [
    { name: '云角小馆', address: '虚构样店 A' },
    { name: '初夏甜铺', address: '虚构样店 B' },
  ];
  const includesDemo = (text) => demoPlaces.some((p) => norm(text).includes(norm(p.name)));
  const demoText = [
    '00:10 第一家是云角小馆。',
    '00:14 这碗牛肉面很好吃。',
    '00:29 下一家不知道叫什么，拿铁不推荐。',
    '00:46 到了初夏甜铺。',
    '00:51 蛋糕好吃，但是太甜了。',
  ].join('\n');

  function mount(container, cfg = {}) {
    let city = '',
      data = null,
      provider = cfg.examples || [],
      examples = [],
      saved = [],
      drafts = [],
      video = null,
      shops = [],
      source = 'subtitle',
      demo = false,
      version = 0;
    let boundBv = '',
      fileSource = 'subtitle',
      offset = 0;
    const key = () => 'food-atlas:evidence:1:' + city;
    const el = (kind, text, cls) => {
      const e = document.createElement(kind);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    };
    const withId = (type, id, title, cls) => {
      const e = el(type, title, cls);
      e.id = 'ev-' + id;
      return e;
    };
    const button = (text, run, cls) => {
      const b = el('button', text, cls);
      b.type = 'button';
      b.onclick = run;
      return b;
    };
    const link = (url, text) => {
      const a = el('a', text);
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      return a;
    };
    const field = (txt, e) => {
      const l = el('label', null, 'ev-field');
      l.append(el('span', txt), e);
      return l;
    };
    const tool = el('div', null, 'ev-work');
    const left = el('div', null, 'ev-input');
    const picks = el('div', null, 'ev-picks');
    const selector = withId('select', 'example-clip');
    selector.setAttribute('aria-label', '选择本城 AI 摘要样例');
    const example = button('试用 AI 摘要', loadExample, 'ev-go');
    example.id = 'ev-example';
    picks.append(selector, example);
    const practice = button('试用模拟字幕', simulate, 'ev-plain');
    practice.id = 'ev-demo';
    const head = el('div', null, 'ev-head');
    head.append(el('strong', '从原片到菜品'), practice);
    const bv = withId('input', 'bvid');
    bv.maxLength = 600;
    bv.placeholder = '粘贴 BV 号或原片链接';
    bv.setAttribute('list', 'ev-catalog');
    const list = withId('datalist', 'catalog');
    const identity = withId('div', 'identity', null, 'ev-muted');
    const input = withId('textarea', 'text');
    input.rows = 4;
    input.maxLength = MAX_TEXT;
    input.placeholder = '每行一段，例如 00:12 + 店名、菜名和评价。也可粘贴 SRT、VTT 或 JSON。';
    const controls = el('div', null, 'ev-actions');
    const file = withId('input', 'file');
    file.type = 'file';
    file.accept = '.srt,.vtt,.txt,.json';
    file.hidden = true;
    const load = button('导入字幕或草稿', () => file.click());
    const analyze = button('分析片段', run, 'ev-go');
    analyze.id = 'ev-analyze';
    const clear = button('清空', reset, 'ev-plain');
    controls.append(file, load, analyze, clear);
    const guide = el('details', null, 'ev-guide');
    guide.append(
      el('summary', '输入格式与核验范围'),
      el(
        'p',
        '使用有权处理的资料。UTF-8 字幕支持 SRT、VTT 或 00:12 开头的短句。原片链接仅用于与目录核对，不会下载视频。',
      ),
      el(
        'p',
        '本地按店名和菜名切分；提到店名后 20 秒以内的下文可作归属提示，换店时中断。评价词优先，缺少明显线索时参考本地模型。',
      ),
      el(
        'p',
        'JSON 可导入一组 {place, dish, stance, quote, start, end}。时间填秒数，无时间省略。态度填 positive、negative、neutral、mixed 或 uncertain。',
      ),
      el(
        'p',
        '仅可核准当前作者快照中已关联的店铺。确认后，本机保存这一小段文字、关联店名的上文与来源。仅明确推荐的菜品可参与个人匹配。撤销可删除该记录。',
      ),
    );
    left.append(head, picks, field('原片', bv), list, identity, field('字幕或评价草稿', input), controls, guide);
    const right = el('div', null, 'ev-output');
    const message = withId('p', 'status', null, 'ev-status');
    message.setAttribute('role', 'status');
    const rows = withId('div', 'rows');
    const more = button('再看 6 条', () => {
      offset += 6;
      showDrafts();
    });
    more.hidden = true;
    right.append(message, rows, more);
    tool.append(left, right);
    const storage = el('p', null, 'ev-err');
    storage.setAttribute('role', 'status');
    const history = withId('div', 'saved');
    container.classList.add('ev-desk');
    container.replaceChildren(tool, storage, history);

    function records() {
      return saved.map((r) => ({ ...r }));
    }
    function findVideo() {
      const id = parseBV(bv.value);
      return id && data?.catalog.find((v) => v.bvid === id);
    }
    function identify() {
      identity.replaceChildren();
      const v = findVideo();
      if (v) identity.append(link(linkFor(v.bvid), v.title + ' ↗'));
      else if (bv.value.trim()) identity.textContent = '请核对本城快照内的 BV 号。';
      else identity.textContent = '可选择本城投稿，也可导入自己的带时文本。';
    }
    function invalidate() {
      ++version;
      if (demo) {
        demo = false;
        input.readOnly = false;
        input.value = '';
      }
      rows.replaceChildren();
      more.hidden = true;
      offset = 0;
      drafts = [];
      message.textContent = '待核片段';
      const empty = el('div', null, 'ev-empty');
      empty.append(
        el('strong', '哪家店，哪道菜，原片怎么说？'),
        el('p', '对照原片与分店，核准后才能影响个人推荐。'),
        el('span', '导入带时字幕可按秒回看，摘要仅链接至原片。'),
      );
      rows.append(empty);
      identify();
    }
    function reset() {
      boundBv = '';
      bv.value = '';
      input.value = '';
      fileSource = 'subtitle';
      invalidate();
    }
    function error(msg) {
      message.textContent = msg;
      rows.replaceChildren();
      more.hidden = true;
    }
    function setExamples(items = []) {
      provider = items;
      examples = typeof items === 'function' ? (data ? items(data) : []) : items;
      selector.replaceChildren();
      const ids = [...new Set(examples.map((r) => r.bvid))];
      for (const id of ids) {
        const v = data?.catalog.find((v) => v.bvid === id);
        if (!v) continue;
        const names = [...new Set(examples.filter((r) => r.bvid === id).map((r) => r.place))];
        selector.add(new Option(names.join(' / ') + ' · ' + id, id));
      }
      picks.hidden = !selector.length;
    }
    function setCity(id, snapshot) {
      city = id;
      data = snapshot;
      reset();
      list.replaceChildren();
      for (const v of data?.catalog || []) list.append(new Option(v.title, v.bvid));
      setExamples(provider);
      loadHistory();
    }
    function start(v, type, candidates) {
      boundBv = v.bvid || '';
      video = v;
      source = type;
      shops = candidates;
      offset = 0;
    }
    function loadExample() {
      const id = selector.value;
      reset();
      bv.value = id;
      identify();
      const v = findVideo();
      if (!v) return;
      const set = examples.filter((r) => r.bvid === id);
      input.value = [...new Set(set.map((r) => r.quote))].join('\n');
      start(v, 'summary', linked(data, id));
      fileSource = 'summary';
      loadJSON(JSON.stringify(set));
    }
    selector.onchange = () => {
      if (fileSource === 'summary') loadExample();
    };
    function loadJSON(text) {
      try {
        drafts = parseRows(text, video.bvid).map((r) => {
          if (includesDemo(r.quote) || includesDemo(r.place)) throw Error('虚构练习不能与真实原片关联。');
          const hits = shops.filter((p) => norm(p.name) === norm(r.place));
          return {
            ...r,
            location: hits.length === 1 ? hits[0] : null,
            hint: source === 'summary' ? '摘要提取 · 对照原片后核准' : '外部草稿 · 请核对引文与原片',
          };
        });
        showDrafts();
      } catch (e) {
        error(e.message);
      }
    }
    function simulate() {
      practiceText(demoText);
    }
    function practiceText(text) {
      reset();
      demo = true;
      input.readOnly = true;
      identity.textContent = '虚构练习 · 无实际原片，不写入个人记录。';
      start({ title: '虚构合辑' }, 'demo', demoPlaces);
      try {
        if (typeof text !== 'string' || text.length > MAX_TEXT) throw Error('请检查带时文本长度。');
        input.value = text;
        drafts = analyzeCues(parseCues(input.value), shops, video, host.FoodOpinion?.predict);
        showDrafts();
      } catch (e) {
        error('虚构练习 · ' + e.message);
      }
    }
    function run() {
      if (demo) {
        practiceText(input.value);
        return;
      }
      if (fileSource === 'summary') {
        loadExample();
        return;
      }
      invalidate();
      const text = input.value.trim();
      if (includesDemo(text)) {
        if (/^[{\[]\s*["{]/.test(text)) error('虚构练习不能与真实原片关联。');
        else practiceText(text);
        return;
      }
      const v = findVideo();
      if (!v) {
        error('请先填入当前作者快照里的 BV 号，或选择上方样例。');
        return;
      }
      if (!text) {
        error('请先导入有授权的字幕或评价草稿。');
        return;
      }
      const json = /^\{/.test(text) || /^\[\s*(?:[{\]]|$)/.test(text);
      start(v, json ? 'json' : fileSource, linked(data, v.bvid));
      if (json) {
        loadJSON(text);
        return;
      }
      try {
        const words = examples.filter((e) => e.bvid === video.bvid).map((e) => e.dish);
        const cues = parseCues(text);
        if (cues.some((cue) => includesDemo(cue.quote))) return practiceText(text);
        drafts = analyzeCues(cues, shops, video, host.FoodOpinion?.predict, words, data.places);
        showDrafts();
      } catch (e) {
        error(e.message);
      }
    }
    function importText(text, options = {}) {
      invalidate();
      if (typeof text !== 'string' || text.length > MAX_TEXT) {
        error('请分次导入，每次不超过 24 万字符。');
        return;
      }
      if (options.bvid != null) bv.value = String(options.bvid);
      boundBv = findVideo()?.bvid || '';
      input.value = text;
      fileSource = String(options.source).toLowerCase() === 'ocr' ? 'ocr' : 'subtitle';
      identify();
      if (options.analyze !== false) run();
    }
    bv.oninput = () => {
      // Keep unassigned text when selecting its first BV. Once bound, never relabel it on a source change.
      if (fileSource === 'summary' || (boundBv && boundBv !== parseBV(bv.value))) {
        input.value = '';
        fileSource = 'subtitle';
      }
      boundBv = (input.value && findVideo()?.bvid) || '';
      invalidate();
    };
    input.oninput = () => {
      boundBv = findVideo()?.bvid || '';
      fileSource = 'subtitle';
      invalidate();
    };
    file.onchange = async () => {
      const selected = file.files[0];
      file.value = '';
      if (!selected) return;
      invalidate();
      const token = version;
      if (selected.size > 1000000) {
        error('单个字幕文件最多 1 MB，请先拆分。');
        return;
      }
      try {
        const text = await selected.text();
        if (token === version) importText(text);
      } catch {
        if (token === version) error('文件读取失败，请另存为 UTF-8 文本。');
      }
    };
    function showDrafts() {
      rows.replaceChildren();
      if (!drafts.length) {
        error('未提取出菜品或评价。请检查字幕，或在 JSON 草稿中补充原句与菜名。');
        return;
      }
      const pending = drafts.filter((d) => !d.stored).length;
      message.textContent = demo
        ? '虚构练习 · ' + drafts.length + ' 条，不会保存'
        : !shops.length
          ? '这期在本城没有已关联门店，仅展示线索。'
          : labels[source] + ' · ' + drafts.length + ' 条，' + pending + ' 条待核';
      if (drafts.length > 6) {
        const pager = el('div', null, 'ev-actions');
        const prev = button('上 6 条', () => {
          offset -= 6;
          showDrafts();
        });
        prev.disabled = !offset;
        pager.append(
          prev,
          el('span', String(offset + 1) + '–' + Math.min(offset + 6, drafts.length) + ' / ' + drafts.length),
        );
        rows.append(pager);
      }
      for (const d of drafts.slice(offset, offset + 6)) rows.append(draftCard(d));
      more.hidden = offset + 6 >= drafts.length;
    }
    function contextRow(context, id) {
      const info = el('p', null, 'ev-muted ev-context');
      const at = '上文 ' + timeLabel(context.start);
      info.append(
        id ? link(linkFor(id, context.start), at + ' ↗') : el('span', at),
        document.createTextNode('　' + context.quote),
      );
      return info;
    }
    // Show the exact quoted text, keeping highlighted words as text nodes, never as imported HTML.
    function highlight(quote, dish) {
      const node = el('p', null, 'ev-quote');
      const at = dish ? quote.indexOf(dish) : -1;
      if (at < 0) node.textContent = quote;
      else
        node.append(
          document.createTextNode(quote.slice(0, at)),
          el('mark', dish),
          document.createTextNode(quote.slice(at + dish.length)),
        );
      return node;
    }
    function draftCard(d) {
      const box = el('article', null, 'ev-draft');
      const head = el('div', null, 'ev-top');
      const when = validTime(d.start)
        ? timeLabel(d.start) + (d.end !== null ? '–' + timeLabel(d.end) : '')
        : '回看原片 · 无时间标注';
      head.append(
        demo ? el('span', when) : link(linkFor(video.bvid, d.start), when + ' ↗'),
        el('span', d.hint, 'ev-muted'),
      );
      const select = el('select');
      select.add(new Option('归属待核', ''));
      shops.forEach((p, i) => select.add(new Option(p.name + ' · ' + (p.address || '地址待核'), String(i))));
      select.value = d.location ? String(shops.indexOf(d.location)) : '';
      const dish = el('input');
      dish.maxLength = MAX_DISH;
      dish.placeholder = '原句中的菜名';
      dish.value = d.dish;
      const stance = el('select');
      for (const [k, v] of stances) stance.add(new Option(v, k));
      stance.value = d.stance;
      const save = button(
        d.stored ? '已核准' : demo ? '练习不保存' : '核准这一条',
        () => {
          if (d.stored || demo || !drafts.includes(d)) return;
          if (!d.location) {
            select.focus();
            warn.textContent = '暂时无法确定是哪一家。请先核对分店。';
            return;
          }
          if (!norm(d.dish) || !norm(d.quote).includes(norm(d.dish))) {
            dish.focus();
            warn.textContent = '请填写这段文字中实际出现的菜名。';
            return;
          }
          if (d.stance === 'uncertain') {
            stance.focus();
            warn.textContent = '请选择核对后的态度。拿不准时请保持待核。';
            return;
          }
          const record = {
            city,
            bvid: video.bvid,
            place: d.location.name,
            address: d.location.address || '',
            dish: d.dish.trim(),
            stance: d.stance,
            start: d.start,
            end: d.end,
            quote: d.quote,
            source,
          };
          if (validContext(d.context, record)) record.context = { start: d.context.start, quote: d.context.quote };
          record.url = linkFor(record.bvid, record.start);
          record.id = recordId(record);
          if (saved.some((r) => r.id === record.id)) {
            warn.textContent = '这道菜和时间已有记录。请先撤销原记录再修改。';
            return;
          }
          if (saved.length >= 300) {
            warn.textContent = '已存 300 条，请先撤销不再需要的记录。';
            return;
          }
          if (storeHistory([record, ...saved])) {
            d.stored = record.id;
            showDrafts();
          }
        },
        'ev-confirm ev-go',
      );
      select.onchange = () => (d.location = select.value === '' ? null : shops[Number(select.value)]);
      dish.oninput = () => {
        d.dish = dish.value;
        box.querySelector('.ev-quote').replaceWith(highlight(d.quote, d.dish));
      };
      stance.onchange = () => (d.stance = stance.value);
      if (d.stored) {
        select.disabled = stance.disabled = dish.disabled = true;
      }
      save.disabled = !!d.stored || demo || !shops.length;
      const line = el('div', null, 'ev-line');
      line.append(field('分店', select), field('菜品', dish), field('态度', stance), save);
      const warn = el('div', null, 'ev-err');
      warn.setAttribute('role', 'status');
      box.append(head);
      if (d.context) box.append(contextRow(d.context, video.bvid));
      box.append(highlight(d.quote, d.dish), line, warn);
      return box;
    }
    function recordId(entry) {
      return JSON.stringify([entry.city, entry.bvid, entry.place, entry.address, norm(entry.dish), entry.start]);
    }
    function validContext(ctx, r) {
      return (
        ctx &&
        validTime(ctx.start) &&
        validTime(r.start) &&
        r.start >= ctx.start &&
        r.start - ctx.start <= 20 &&
        typeof ctx.quote === 'string' &&
        ctx.quote.length <= MAX_QUOTE &&
        norm(ctx.quote).includes(norm(r.place))
      );
    }
    function lookup(r) {
      return data?.places.find(
        (p) => p.name === r.place && (p.address || '') === r.address && p.videos.some((v) => v.bvid === r.bvid),
      );
    }
    function loadHistory() {
      saved = [];
      storage.textContent = '';
      if (data) {
        try {
          const raw = JSON.parse(localStorage.getItem(key()) || '[]');
          if (!Array.isArray(raw)) throw Error();
          for (const r of raw.slice(0, 300)) {
            try {
              if (
                !r ||
                r.city !== city ||
                !['summary', 'subtitle', 'json', 'ocr'].includes(r.source) ||
                !lookup(r) ||
                r.id !== recordId(r) ||
                !data.catalog.some((v) => v.bvid === r.bvid) ||
                r.stance === 'uncertain'
              )
                continue;
              const [row] = parseRows(JSON.stringify([r]), r.bvid);
              if (includesDemo(row.quote) || includesDemo(r.context?.quote)) continue;
              if (!norm(row.dish) || !norm(row.quote).includes(norm(row.dish))) continue;
              if (validContext(r.context, row)) row.context = { start: r.context.start, quote: r.context.quote };
              saved.push({
                ...row,
                bvid: r.bvid,
                source: r.source,
                city,
                address: r.address,
                id: r.id,
                url: linkFor(r.bvid, row.start),
              });
            } catch {
              /* Skip only the damaged row. */
            }
          }
          if (raw.length !== saved.length) storage.textContent = '已跳过部分无效记录。';
        } catch {
          storage.textContent = '本地记录不可读。仍可核对字幕。';
        }
      }
      showHistory();
    }
    function storeHistory(list) {
      try {
        localStorage.setItem(key(), JSON.stringify(list));
      } catch {
        storage.textContent = '本机存储受限，变更未保存。';
        return false;
      }
      storage.textContent = '';
      saved = list;
      showHistory();
      cfg.onChange?.(records());
      return true;
    }
    function showHistory() {
      history.replaceChildren();
      if (!saved.length) return;
      history.append(el('h4', '我的核准记录 · ' + saved.length));
      for (const r of saved) {
        const row = el('div', null, 'ev-history');
        const sign = el('strong', r.dish + ' · ' + stances.get(r.stance));
        const shop = button(r.place, () => cfg.onPlace?.(lookup(r)), 'ev-plain');
        const watch = link(r.url, r.bvid + ' · ' + timeLabel(r.start) + ' ↗');
        const remove = button(
          '撤销',
          () => {
            if (storeHistory(saved.filter((n) => n.id !== r.id))) {
              for (const d of drafts) if (d.stored === r.id) delete d.stored;
              if (drafts.length) showDrafts();
            }
          },
          'ev-remove',
        );
        const details = el('details', null, 'ev-guide');
        details.append(el('summary', labels[r.source]));
        if (r.context) details.append(contextRow(r.context, r.bvid));
        details.append(el('p', r.quote));
        row.append(shop, sign, watch, remove, details);
        history.append(row);
      }
    }
    host.addEventListener('storage', (event) => {
      if (!city || !data || (event.key !== null && event.key !== key())) return;
      loadHistory();
      if (drafts.length) {
        for (const d of drafts) if (d.stored && !saved.some((row) => row.id === d.stored)) delete d.stored;
        showDrafts();
      }
      cfg.onChange?.(records());
    });
    return { setCity, setExamples, importText, practiceText, records, bvid: () => parseBV(bv.value) };
  }
  const api = { mount, parseBV, linkFor, parseCues, parseRows, analyzeCues, opinion, timeLabel };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else host.FoodEvidence = api;
})(globalThis);
