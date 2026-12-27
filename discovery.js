// Offline search and recommendation. No DOM, network, persistence or changes to the snapshot.
(function (root) {
  'use strict';
  const norm = v => String(v ?? '').normalize('NFKC').trim().toLowerCase();
  const compact = v => norm(v).replace(/\s+/g, '');
  const unique = items => [...new Set(items.filter(Boolean))];

  // A broad query expands to explicit food words. Specific dishes stay specific,
  // e.g. “热干面” cannot be satisfied by another kind of 面.
  const foods = {
    面: /(?:热干|沙茶|清汤|牛肉丸子|牛肉|羊腿|羊肉|蟹脚|鱼|海鲜|拉|拌|炒|浇|烩|汤|炸酱|油泼|担担|刀削|阳春|葱油|意|板|凉|鲜|夜|烧|船|沾|粉)面(?!包)|面(?:条|馆|食|线|铺|屋|店)|制面所|意粉|\bpasta\b/,
    火锅: /火锅|打边炉|涮锅/,
    烧烤: /烧烤|烤串|串烧|烤吧/,
    粉: /米粉|米线|河粉|肠粉|螺蛳粉|酸辣粉|越南粉|汤粉|拌粉|炒粉|肉粉|鱼粉|羊杂粉|粉面馆|粉丝煲|粉店|嗦粉/,
    海鲜: /海鲜|海产|海胆|牡蛎|生蚝|鲍鱼|帝王蟹|花雕蟹|黑虎虾|牡丹虾|三文鱼|金枪鱼/,
    小吃: /小吃|扁肉|肉燕|肉夹馍|面线糊|锅边糊|鱼丸|汽水包|热干面|肠粉|烧麦/,
    咖啡: /咖啡|\b(?:cafe|café|coffee|kaffe)\b/,
    甜品: /甜品|甜点|糖水|刨冰|冰浆|冰饭|芒果冰|雪糕|冰激凌|冰淇淋|蛋糕|提拉米苏|巴斯克|鲷鱼烧|蛋挞|泡芙|华夫饼|清补凉|\bgelato\b/,
    牛肉: /牛肉|牛排|牛腩|牛舌|牛杂|牛肋|牛骨|牛肠|牛蹄|牛系列|和牛|肥牛|鲜牛|黄牛锅/,
    鱼: /(?:鲟|鲅|鳝|三文|胖头|酸菜|糍粑|番茄|石锅|烤|水煮|金枪)鱼|鱼(?:丸|宴|蛋|片|头|汤|火锅|鲜|庄|肉)|吃鱼/,
    烤肉: /烤肉|(?<!红|叉|火)烧肉(?!饭|丸|包)/,
    面包: /面包|法棍|吐司|可颂|\bbakery\b/,
    日料: /日料|日本料理|日式料理|寿司|刺身|天妇罗|烧鸟|omakase/,
    饺子: /饺子|水饺|煎饺|蒸饺/,
    汉堡: /汉堡|burger/,
    小龙虾: /小龙虾/,
    披萨: /披萨|比萨|pizza/,
    麻辣: /麻辣|酸辣|辣椒|辣子|泡椒|红油|香辣|重辣|微辣|吃辣|辣味|辣鸡/,
    清淡: /清淡|口味清爽|少油少盐/,
    素食: /素食|素菜馆|素斋|全素|纯素/,
    羊肉: /羊肉|羊排|羊腿|羊杂|羊汤|羊蝎|羊肋|肥羊/,
    鸡肉: /鸡肉|鸡汤|鸡排|鸡块|鸡腿|鸡丝|鸡翅|辣子鸡|椰子鸡|海南鸡|炸鸡|炒鸡|烤鸡|烧鸡|白切鸡|大盘鸡|鸡煲|鸡饭|鸡杂|吃鸡/,
    夜宵: /夜宵|宵夜/,
    自助: /自助|放题/,
    早餐: /早餐|早点铺|过早|早饭|早午餐|brunch/,
  };
  const keywords = Object.freeze(Object.keys(foods));
  const aliases = new Map(Object.entries({
    面条:'面', 面食:'面', 面馆:'面', 嗦粉:'粉', 甜点:'甜品', 甜食:'甜品', 甜的:'甜品',
    烧烤串:'烧烤', 烧烤店:'烧烤', 比萨:'披萨', pizza:'披萨', coffee:'咖啡', burger:'汉堡',
    辣:'麻辣', 辣的:'麻辣', 吃辣:'麻辣', 辣味:'麻辣', 太辣:'麻辣', 素的:'素食', 吃素:'素食',
    清淡的:'清淡', 清淡点:'清淡', 清淡一点:'清淡', 宵夜:'夜宵', 早饭:'早餐', 过早:'早餐',
  }));
  const canonical = text => aliases.get(norm(text)) || norm(text);
  const specific = new Set(('热干面 牛肉面 羊肉面 炒面 意面 拉面 拌面 沙茶面 汤面 油泼面 面线糊 面包店 ' +
    '牛肉粉 河粉 米粉 米线 肠粉 螺蛳粉 小火锅 牛肉火锅 海鲜火锅 麻辣烫 咖啡店 甜品店 蛋糕 糖水 冰淇淋 ' +
    '刨冰 寿司 烧鸟 烤串 牛排 牛腩 鱼丸 烤鱼 酸菜鱼 螃蟹 生蚝 虾 蟹 羊排 炸鸡 烤鸡 鸡排 烤鸭 ' +
    '猪肉 羊杂 猪蹄 鸭肉 海胆 三文鱼 蛋挞 川菜 粤菜 湘菜 闽菜 闽南菜 福州菜 家常菜 小炒 东北菜 ' +
    '自助餐 聚餐 一人食 午餐 晚餐 早午餐 下午茶 面线 粥 扁肉 馄饨 炒饭 麻辣香锅 香菜 花生').split(' '));
  const known = word => Object.hasOwn(foods, word) || specific.has(word);

  const closure = /暂停营业|暂停经营|停止营业|停业|歇业|闭店|关店|倒闭|已关门|不再营业|搬家中|搬迁中|迁址/;
  const closing = text => closure.test(norm(text).replace(/(?:未|没有|不会|并未|并非|避免)(?:停业|闭店|关店|倒闭|歇业)/g,''));
  function videoCaution(v) {
    if (v.stance === 'historical_closure' || closing(v.title)) return '原片提到停业或迁址，当前状态请复核';
    if (v.stance === 'negative') return '作者在该期表达保留意见';
    if (v.stance === 'mixed') return '作者在该期提到优点和不足';
    if (v.stance === 'positive') return '';
    const title = norm(v.title).replace(/(?:包不会|不会|没有|没|不容易|避免|不)踩雷/g,'');
    return /避雷|踩雷|踩了个大雷|不推荐|太难吃|再也不[来去]|劝退|失望|翻车|别去/.test(title)
      ? '标题提示有保留意见' : '';
  }

  // Both the reviewed names and the reverse BV index matter. One of several
  // shops on screen might be the only one mapped in this particular city.
  function single(p, v, links) {
    if ((v.namedPlaces?.length || 0) > 1 || (links?.get(v.bvid)?.size || 0) > 1) return false;
    if (v.namedPlaces?.length && !compact(p.name).includes(compact(v.namedPlaces[0]))) return false;
    return !/合集|盘点|横向对比|连吃[两二三四五六七八九十\d]+家|这几家|多家探店/.test(v.title);
  }
  function isClosed(p, links) {
    if (p.closed || closing(p.status) || /^(closed|historical_closure|temporarily_closed)$/.test(p.status)) return true;
    // In the CARPORT note the closure belongs to the burger shop in the same film.
    const note = norm(p.note).replace(/(?:同一期|同一条|另有|另一家|隔壁|其他店)[^。！？]*/g,'');
    return closing(note) || (p.videos || []).some(v => single(p,v,links) &&
      (v.stance === 'historical_closure' || closing(v.title)));
  }

  function findEvidence(docs, tag, dismissed) {
    if (dismissed?.has(tag)) return null;
    for (const d of docs) {
      // Bare category names such as 面 are meaningful in a confirmed field only.
      const text = d.record && canonical(d.norm) === tag ? d.norm :
        Object.hasOwn(foods,tag) ? d.norm.match(foods[tag])?.[0] : d.norm.includes(tag) && tag;
      if (text && dismissed?.has(canonical(text))) continue;
      if (text) return {tag, source:d.source, text:d.text, match:text, bvid:d.bvid,
        ...(d.record ? {record:d.record} : {})};
    }
    return null;
  }
  const documentOf = (source, text, bvid='') => ({source, text, norm:norm(text), bvid});

  function describe(p, byId, links) {
    const videos = (p.videos || []).map(v => byId.get(v.bvid) || v);
    const direct = videos.filter(v => !v.indexStatus && single(p,v,links));
    const clean = direct.filter(v => !videoCaution(v));
    const closed = isClosed({...p, videos}, links);
    // An unrelated compilation cannot overturn a warning from the shop's own film.
    const reviews = direct.length ? direct : videos;
    const mixed = !clean.length && reviews.some(v=>v.stance === 'mixed');
    const negative = !mixed && reviews.length > 0 && reviews.every(v=>!!videoCaution(v));
    const eligible = !closed && !negative;
    const warning = closed ? '资料提示停业或迁址，请先复核' :
      negative ? '关联原片有保留意见，请先看原片' :
      mixed ? '原片评价有褒有贬' : '';
    // Keep a complete literal index separate from food evidence. Map labels,
    // addresses, branch names, comments and multi-shop titles never supply dishes.
    const name = norm(p.note).includes('暂以视频标题标识') ? '' :
      String(p.name || '').replace(/[（(][^()（）]*[）)]/g,'').split(/[，,]/)[0];
    const title = v => documentOf('单店标题',v.title,v.bvid);
    const docs = [...clean.map(title), documentOf('店名', name)];
    const exclude = [...docs, ...direct.filter(v => videoCaution(v)).map(title)];
    const text = norm([p.name,p.district,p.address,...videos.map(v=>v.bvid),...clean.map(v=>v.title)].join(' '));
    const point = Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 85 && Math.abs(p.lon) <= 180
      ? ({poi:3, address:2, area:1}[p.precision] || 0) : 0;
    return {p, text, docs, exclude, point, closed, eligible, warning, mixed, source:clean.length ? 2 : 0};
  }

  function number(text) {
    if (Number.isFinite(Number(text))) return Number(text);
    const digits = '零一二三四五六七八九';
    const [a,b] = text.replace(/两/g,'二').split('十');
    return b === undefined ? digits.indexOf(a) : (a ? digits.indexOf(a) : 1)*10 + digits.indexOf(b);
  }

  function parse(options, city, districtNames, literal, exact) {
    const want = [], avoid = Array.from(options.avoid || [], canonical);
    const prefer = Array.from(options.prefer || [], canonical);
    const districts = [], terms = [], notices = [], radii = [];
    const tag = canonical(options.tag);
    if (Number.isFinite(Number(options.radiusKm)) && Number(options.radiusKm) > 0) radii.push(Number(options.radiusKm));
    let input = norm(options.q);
    const quoted = input.match(/^(?:店名|地址|原片|视频)\s*:\s*(.+)$|^["“「](.+)["”」]$/);
    const bv = input.match(/^(?:https?:\/\/(?:www\.)?bilibili\.com\/video\/)?(bv[a-z0-9]{10})(?:[/?#].*)?$/);
    // A full copied address can itself contain “地铁站步行 340 米”. Do not
    // reinterpret that description as the user's distance to the restaurant.
    if (quoted || bv || (input && !known(canonical(input)) && exact.has(input))) {
      terms.push(bv?.[1] || quoted?.[1] || quoted?.[2] || input);
      if (/^不吃/.test(input)) notices.push('按同名店铺搜索。如需排除口味，可输入“不要”加食物名。');
      input = '';
    }
    input = input.replace(/(?:方圆|距离|半径|不超过)?\s*(\d+(?:\.\d+)?|[零一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])\s*(公里|千米|km|米(?!线|粉|饭|浆|其林)|m\b)\s*(?:以?内|之内|范围)?/g,
      (_,value,unit) => { radii.push(number(value) / (unit === '米' || unit === 'm' ? 1000 : 1)); return ' '; });
    const radiusKm = radii.length ? Math.min(...radii) : null;
    if (radiusKm !== null && !options.origin) notices.push('请先选择出发点或使用定位，才能按距离筛选。');
    if (radiusKm !== null && options.origin) notices.push('半径按直线距离筛选，仅纳入可计算距离的点位。');

    for (const district of districtNames) {
      if (input.includes(district)) {
        districts.push(district);
        input = input.replaceAll(district,' ');
      }
    }
    for (const district of districtNames) {
      const short = district.slice(0,-1);
      // 江汉路 is a road and 武昌府 is a building name. Neither is a district token.
      if (input.split(/[\s,，、]+/).includes(short) || (input.startsWith(short) && known(canonical(input.slice(short.length))))) {
        districts.push(district);
        input = input.replace(short,' ');
      }
    }
    if (options.district && districts.length && !districts.includes(options.district)) notices.push('输入的区域与区域筛选不一致。');
    if (city && input.startsWith(city) && !known(input) &&
        (!literal(input) || known(canonical(input.slice(city.length))))) input = input.slice(city.length).replace(/^市/,'');
    if (input.includes('附近') && !literal(input)) {
      input = input.replace(/(?:我家|身边|我)?附近(?:的)?/g,' ');
      if (radiusKm === null && !options.origin) notices.push('选择出发点后可按距离查看附近店铺。');
    }
    // Scope an exclusion over a list (不要牛肉、羊肉) until a new clause or
    // positive marker. Unrecognized fragments remain literal search terms.
    let excluding = false;
    const negative = /^(?:不想吃|不想喝|不想要|不喜欢|不要吃|不太能吃|不能吃|不要|不吃|不喝|不含|不加|忌口|别放|别加|排除|避开|不辣)/;
    const positive = /^(?:想吃|想喝|喜欢|爱吃|偏好|想要|来点|来一份|来一碗|推荐|想找|想尝|要吃|要喝|想来点|想)/;
    for (let part of input.split(/([,，。;；!?！？])|[\s、/|]+/).filter(Boolean)) {
      if (/^[,，。;；!?！？]$/.test(part)) { excluding = false; continue; }
      if (/^(?:或|或者|和|以及|与|都可以|都行|在|我在|我想在|的|但|但是)$/.test(part)) continue;
      if (!known(canonical(part)) && literal(part) && !negative.test(part) && !positive.test(part) &&
          !/^(?:吃|喝|我想|我不|请推荐|想要|想来)/.test(part)) {
        (excluding ? avoid : terms).push(part);
        continue;
      }
      part = part.replace(/^(?:我|今天|现在|请|帮我|但是|但|只|在)+/,'');
      const chunks = part.split(/(?=不想吃|不想喝|不喜欢|不要|不吃|不喝|避开|排除|不能吃|不辣|(?<!不)(?:想吃|想喝|喜欢吃))/);
      for (let chunk of chunks) {
        if (negative.test(chunk)) {
          excluding = true;
          chunk = chunk.startsWith('不辣') ? '辣' : chunk.replace(negative,'');
        } else if (positive.test(chunk)) {
          excluding = false;
          chunk = chunk.replace(positive,'');
        }
        chunk = chunk.replace(/^(?:的|点儿?|一[点份碗家]|吃|喝|去|找|些|再来|有(?=.+吗$))+/,'')
          .replace(/(?:都可以|都行|就好|有什么推荐|怎么样|哪个好|的店铺|的店|的餐厅|就行|吧|吗|呢|了|呀|啊|但|但是|和|或)+$/,'');
        if (!known(canonical(chunk))) chunk = chunk.replace(/的$/,'');
        if (!chunk) continue;
        const pieces = chunk.split(/或者|还是|以及|和|跟|或|与|[+]/).map(x=>x.replace(/^[吃喝]/,'')).filter(Boolean);
        const piecesAreFoods = pieces.length > 1 && pieces.every(x => known(canonical(x)));
        for (const item of piecesAreFoods ? pieces : [chunk]) {
          const word = canonical(item);
          if (excluding) avoid.push(word);
          else if (known(word)) want.push(word);
          else terms.push(item);
        }
      }
    }
    const intent = {want:unique(want), avoid:unique(avoid), prefer:unique(prefer), tag,
      districts:unique(districts), radiusKm, terms:unique(terms), notices};
    if (intent.avoid.length) notices.push('只排除资料中明确提到的口味，配料和过敏原请向商家确认。');
    if ([tag,...intent.prefer,...intent.want].some(w => intent.avoid.includes(w))) notices.push('想吃和排除条件有重叠，按排除条件处理。');
    intent.labels = unique([
      ...intent.districts, radiusKm === null ? '' : radiusKm+' 公里内', tag && '筛选 '+tag,
      intent.want.length ? '想吃 '+intent.want.join(' / ') : '',
      ...intent.terms.map(word=>'搜索 '+word),
      intent.prefer.length ? '偏好 '+intent.prefer.join('、') : '',
      intent.avoid.length ? '排除 '+intent.avoid.join('、') : '',
    ]);
    return intent;
  }

  function rank(record, evidence, km, origin) {
    const {point,source,warning,closed,eligible,mixed} = record;
    const geo = point > 1 && origin && origin.precision !== 'area' && Number.isFinite(km)
      ? km <= 1 ? 5 : km <= 3 ? 3 : km <= 8 ? 2 : km <= 15 ? 1 : 0 : 0;
    const hits = evidence.map(item=>item.tag);
    const parts = {taste:4*Math.min(hits.length,3), geo, point, source, caution:!eligible ? -30 : mixed ? -3 : 0};
    const why = [];
    if (warning) why.push(warning);
    if (hits.length && eligible) {
      const first = evidence[0];
      why.push(first.source+'有「'+first.match+'」'+(hits.length > 1 ? '，共匹配 '+hits.length+' 项' : ''));
    }
    if (geo && eligible) why.push('直线距离在 '+(geo===5 ? 1 : geo===3 ? 3 : geo===2 ? 8 : 15)+' 公里内');
    if (point) why.push(['','仅有片区参考','有可核对的地址','有可核对的店铺点位'][point]);
    if (source && eligible) why.push('可回看单店原片');
    if (!why.length) why.push('店址待核，可先查看探店记录');
    return {score:Object.values(parts).reduce((a,b)=>a+b,0), why:why.slice(0,2), parts, hits,
      evidence, closed, warning, eligible};
  }

  function create({places, catalog, region, confirmed=[]}) {
    const byId = new Map(catalog.map(v=>[v.bvid,v])), links = new Map();
    for (const p of places) for (const v of p.videos || []) {
      if (!links.has(v.bvid)) links.set(v.bvid,new Set());
      links.get(v.bvid).add(p);
    }
    const records = places.map(p=>describe(p,byId,links));
    const verifiedDishes = new Set(), byFilm=new Map(), positives=[];
    // Each approved ingredient is attached to one branch, never to all the
    // shops in a compilation. A quote can mention adjacent shops and must
    // never become an unscoped food search document.
    for(const item of confirmed) {
      if(!item?.dish || typeof item.dish!=='string' || !norm(item.dish) || !compact(item.quote).includes(compact(item.dish))
         || !byId.has(item.bvid)) continue;
      const r=records.find(row=>row.p.name===item.place && (row.p.address||'')===item.address &&
        links.get(item.bvid)?.has(row.p));
      if(!r) continue;
      const d={...documentOf('个人核准菜品',item.dish,item.bvid),record:item};
      r.exclude.push(d);
      if(item.stance==='negative') {
        (r.dismissed ||= new Set()).add(canonical(item.dish));
        verifiedDishes.add(d.norm);
      }
      if(item.stance==='positive' && r.eligible) positives.push({r,d});
    }
    // A confirmed objection to this dish wins over a name/title hit and
    // conflicting approvals, independent of record order. Preserve the rest of the menu.
    for (const {r,d} of positives) {
      if (r.dismissed?.has(canonical(d.norm))) continue;
      r.docs.unshift(d);
      r.text+=' '+d.norm;
      verifiedDishes.add(d.norm);
      if (!byFilm.has(d.bvid)) byFilm.set(d.bvid,[]);
      byFilm.get(d.bvid).push(d);
    }
    const objections = records.filter(r=>r.dismissed);
    for (const r of objections) {
      const note='个人核准「'+[...r.dismissed].join('、')+'」为不推荐';
      r.warning=[r.warning,note].filter(Boolean).join('。');
    }
    const hit = (r,word) => findEvidence(r.docs,word,r.dismissed);
    const tags = keywords.map(name=>({name, count:records.filter(r=>r.eligible && hit(r,name)).length})).filter(t=>t.count);
    const filmsIndex = catalog.map(v=>{
      const related = [...(links.get(v.bvid) || [])];
      const names = [...(v.namedPlaces || []), ...related.map(p=>p.name)];
      const text = norm([v.bvid,v.title,v.reviewNote,...names,...related.flatMap(p=>[p.address,p.district])].join(' '));
      const docs = [documentOf('原片', [v.title,v.reviewNote,...names].join(' '),v.bvid)];
      const extra=byFilm.get(v.bvid)||[];
      return {v, related, text:[text,...extra.map(d=>d.norm)].join(' '), docs:[...extra,...docs]};
    });
    const districtNames = unique(places.map(p=>p.district)).sort((a,b)=>b.length-a.length);
    const exact = new Set([...places.flatMap(p=>[p.name,p.address]), ...catalog.map(v=>v.title)].map(norm));
    const literal = word => records.some(r=>r.text.includes(word)) || filmsIndex.some(r=>r.text.includes(word));
    function search(options={}) {
      const dishName=norm(options.q);
      if(verifiedDishes.has(dishName) && !options.tag && !exact.has(dishName))
        options={...options,q:'',tag:dishName};
      const {distance,origin,district,include,restricted,recommendOnly} = options;
      const intent = parse(options, region, districtNames, literal, exact);
      const {tag,want,prefer,avoid,terms,districts,radiusKm} = intent;
      const words = unique([tag,...want,...prefer]);
      if (objections.some(r=>words.some(w=>r.dismissed.has(w)))) {
        intent.notices.push('已核准为「不推荐」的同一道菜不参与该店匹配。可搜索完整店名核对原片。');
      }
      const ranks = new Map(), visible = [];
      const matches = r => terms.every(t=>r.text.includes(t)) &&
        !avoid.some(word=>findEvidence(r.exclude || r.docs,word)) &&
        (!tag || hit(r,tag)) &&
        (!want.length || want.some(word=>hit(r,word)));
      for (const r of records) {
        const p = r.p;
        if ((district && district !== p.district) || (districts.length && !districts.includes(p.district)) ||
            (recommendOnly && !r.eligible) || (include && !include(p)) || !matches(r)) continue;
        const km = origin && distance && r.point ? distance(p) : Infinity;
        if (radiusKm !== null && (!Number.isFinite(km) || km > radiusKm)) continue;
        const evidence = words.map(word=>hit(r,word)).filter(Boolean);
        ranks.set(p, rank(r,evidence,km,origin));
        visible.push(p);
      }
      const local = restricted || district || districts.length || radiusKm !== null || recommendOnly;
      const films = filmsIndex.filter(r=>(!local || r.related.some(p=>ranks.has(p))) && matches(r)).map(r=>r.v);
      return {visible,films,ranks,intent};
    }
    const approvedDishes = unique([...byFilm.values()].flat().map(d=>d.record.dish));
    return {tags,search,approvedDishes};
  }
  const api = Object.freeze({create, isClosed, videoCaution, keywords});
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FoodDiscovery = api;
})(globalThis);
