// Run with Node >=18: node --test tests/test_discovery.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../discovery.js');
const snapshots = [require('../data/fuzhou.json'), require('../data/wuhan.json')];
const [fz, wh] = snapshots.map(D.create);
const results = (index, q, options={}) => index.search({q,...options});
const names = ({visible}) => visible.map(p=>p.name);
const sorted = ({ranks,visible}) => [...visible].sort((a,b)=>ranks.get(b).score-ranks.get(a).score);
const place = (city,name) => snapshots[city].places.find(p=>p.name===name);

// Fixed reference list based on the names and titles in these two snapshots only.
// This measures searchable noodle references (including pasta, 粉面 and 面线糊).
// It does not assess restaurant quality, current menus or live operation.
const noodleReferences = [
  [
    '清口清汤面（福四中对面）','福噜面馆','内幸町拉面','金山夜面馆','THE GOOOD PASTA',
    '千之风','面屋龙·二郎系拉面','派司达','一豚轩食研所','关中往事',
  ],
  [
    '板面馆(七雄路店)','意式披萨意粉','阿美泉州面线糊','随园食馆(珞珈山街店)','雅园牛肉面馆',
    '德元兰州纯汤牛肉面(武汉首店)','张先生牛汤鲜面(香樟水岸店)','三怪牛肉炒饭','伍号面馆(张自忠路店)',
    '嗨壹口面馆(胜利街店)','失速制面所','懒厨小馆','椰礼对面炒面摊（碗上见面）','清真双宝红油牛系列',
    '野坛子夜面','阿诚家烧面','鼎豪·厦门沙茶面(塔子湖店)','君君副食热干面(新华路店)',
    '吾为ラーメン日式拉面(西北湖店)','周记贵州花溪牛肉粉面馆(长港路分店)','妈咪泰料·打抛饭·船面小馆',
    '婆婆粉面馆(坤元里店)','李面咖屋','桐乡羊肉面','玉疆饭店(曙光星城店)','山西临汾牛肉丸子面',
    '泉州面线糊(保利香槟店)','福泉沙茶面(崇仁路店)','刁嘴鳝鱼面馆',
  ],
];

function previousSearch({places,catalog}, query) {
  const byId = new Map(catalog.map(v=>[v.bvid,v]));
  const counts = new Map();
  for (const p of places) for (const v of p.videos) counts.set(v.bvid,(counts.get(v.bvid)||0)+1);
  return places.filter(p=>{
    const titles = p.videos.map(v=>byId.get(v.bvid)).filter(v=>
      counts.get(v.bvid)===1 && (v.namedPlaces?.length||0)<=1 &&
      !['negative','mixed','historical_closure'].includes(v.stance) &&
      !/踩雷篇|踩雷了|我踩雷|大踩雷|不推荐|太难吃|再也不[来去]|劝退|失望/.test(v.title)
    ).map(v=>v.title);
    const text = [p.name,p.address,p.district,...titles].join(' ');
    return query.split(/\s+/).every(word=>text.includes(word));
  });
}

test('双城固定快照回归 · 对照“面”的旧版子串搜索与逐条核对清单', t=>{
  for (const [i,index] of [fz,wh].entries()) {
    const before = previousSearch(snapshots[i],'面');
    const after = names(results(index,'面'));
    const expected = new Set(noodleReferences[i]);
    const falseMatches = before.filter(p=>!expected.has(p.name)).length;
    assert.deepEqual(new Set(after),expected);
    assert.equal(after.length,expected.size);
    assert.equal(before.length,[20,54][i]);
    assert.equal(falseMatches,[10,26][i]);
    t.diagnostic(snapshots[i].region+' “面” 旧版 '+before.length+' 条，误中 '+falseMatches+
      ' 条。本版 '+after.length+' 条，与核对清单一致。');
  }
  assert.equal(results(fz,'面',{recommendOnly:true}).visible.length,9); // old address moved
  assert.ok(!names(results(wh,'粉')).some(s=>s.includes('粉盐')));
  assert.ok(!names(results(fz,'鱼')).includes('豆岛鲷鱼烧'));
  assert.ok(!names(results(wh,'烤肉')).includes('丹丹私房菜馆(武南路店)')); // 红烧肉
});

test('完整店名、地址、BV、原片标题可查回，每次搜索保留原对象和原始顺序', t=>{
  let n=0, a=0, v=0;
  for (const [i,index] of [fz,wh].entries()) {
    const data = snapshots[i], before = JSON.stringify(data);
    const all = index.search();
    assert.deepEqual(all.visible,data.places);
    assert.deepEqual(all.films,data.catalog);
    for (const p of data.places) {
      n++;
      assert.ok(results(index,p.name).visible.includes(p),p.name);
      if (p.address) {
        a++;
        assert.ok(results(index,p.address).visible.includes(p),p.address);
      }
      for (const video of p.videos) assert.ok(results(index,video.bvid).visible.includes(p));
    }
    for (const video of data.catalog) {
      v++;
      assert.ok(results(index,video.bvid.toLowerCase()).films.includes(video));
      assert.ok(results(index,video.title).films.includes(video),video.title);
    }
    assert.equal(JSON.stringify(data),before);
  }
  t.diagnostic('已回查 '+n+' 个店名、'+a+' 条非空地址、'+v+' 个 BV 和对应原片标题。');
  assert.deepEqual(names(results(fz,'店名：不吃面包')),['不吃面包']);
  assert.ok(!names(results(fz,'不要面包')).includes('不吃面包'));
  assert.ok(names(results(wh,'江汉路')).some(name=>name.includes('江汉路店')));
  assert.ok(names(results(wh,'https://www.bilibili.com/video/BV182w5eREvx/?from=search')).includes('李面咖屋'));
});

test('单店标题可解释两项匹配，偏好不硬筛，快捷标签与区域等筛选叠加', ()=>{
  const target=place(1,'李面咖屋');
  const base = wh.search();
  const pref = wh.search({prefer:['热干面','咖啡','咖啡']});
  assert.equal(pref.visible.length,base.visible.length);
  assert.notEqual(sorted(base)[0],target);
  assert.equal(sorted(pref)[0],target);
  assert.deepEqual(pref.ranks.get(target).parts,{taste:8,geo:0,point:3,source:2,caution:0});
  const q='热干面 或 咖啡', result=results(wh,q);
  assert.equal(previousSearch(snapshots[1],'热干面 咖啡').length,1);
  assert.equal(result.visible.length,5);
  assert.equal(sorted(result)[0],target);
  assert.ok(result.ranks.get(target).evidence.every(e=>e.bvid==='BV182w5eREvx' && e.source==='单店标题' && e.text.includes(e.match)));
  assert.deepEqual(names(results(wh,'江汉区 热干面',{tag:'咖啡'})),['李面咖屋']);
  const favorite = results(wh,q,{restricted:true,include:p=>p===target});
  assert.deepEqual(favorite.visible,[target]);
  assert.deepEqual(favorite.films.map(v=>v.bvid),['BV182w5eREvx']);
  assert.ok(!names(results(wh,q,{avoid:['咖啡']})).includes('李面咖屋'));
  assert.ok(results(wh,q,{avoid:['咖啡']}).intent.notices.length);
  const cap = wh.search({prefer:['面','热干面','咖啡','小吃','咖啡']});
  assert.equal(cap.ranks.get(target).parts.taste,12);
  for (const r of cap.ranks.values()) assert.equal(r.score,Object.values(r.parts).reduce((a,b)=>a+b));
});

test('中文需求分隔、连写、否定作用域及精确菜名', ()=>{
  for (const q of ['想吃面不想吃牛肉','我想吃面条但不要牛肉','面馆 不吃牛肉','喜欢吃面，不喜欢吃牛肉']) {
    const r=results(fz,q);
    assert.deepEqual(r.intent.want,['面'],q);
    assert.deepEqual(r.intent.avoid,['牛肉'],q);
    assert.deepEqual(r.intent.terms,[],q);
    assert.ok(!names(r).includes('金山夜面馆'));
    assert.ok(names(r).includes('福噜面馆'));
  }
  const multi=results(wh,'不要牛肉、羊肉，想吃面或粉');
  assert.deepEqual(multi.intent.want,['面','粉']);
  assert.deepEqual(multi.intent.avoid,['牛肉','羊肉']);
  assert.ok(!names(multi).some(n=>/牛肉|羊肉/.test(n)));
  assert.deepEqual(results(wh,'不吃辣，想吃清淡点').intent.avoid,['麻辣']);
  assert.deepEqual(names(results(wh,'不吃辣，想吃清淡点')),['捌陆汉舍']);
  assert.deepEqual(names(results(wh,'想吃热干面')),['君君副食热干面(新华路店)','李面咖屋']);
  assert.deepEqual(names(results(fz,'想吃牛肉面')),['金山夜面馆']);
  assert.equal(results(wh,'江汉区 面',{district:'武昌区'}).visible.length,0);
  assert.deepEqual(results(wh,'面 不吃面').visible,[]);
});

function distanceFrom(origin) {
  return p=>{
    if (!['poi','address'].includes(p.precision)) return Infinity;
    const rad=Math.PI/180;
    const h=Math.sin((p.lat-origin.lat)*rad/2)**2+
      Math.cos(origin.lat*rad)*Math.cos(p.lat*rad)*Math.sin((p.lon-origin.lon)*rad/2)**2;
    return 2*6371.0088*Math.asin(Math.sqrt(h));
  };
}

test('真实点位联合查询、半径交集、无起点及片区精度约束', ()=>{
  const origin=place(0,'米丝林'), distance=distanceFrom(origin);
  const q='鼓楼区 2公里内 想吃面 不要牛肉';
  const noOrigin=results(fz,q);
  assert.equal(noOrigin.visible.length,0);
  assert.ok(noOrigin.intent.notices.some(t=>t.includes('出发点')));
  for (const phrase of [q,'我在鼓楼区两公里内想吃面不要牛肉','鼓楼区 2000米以内 面 不吃牛肉','鼓楼 2 km 内 想吃面 不要牛肉']) {
    const r=results(fz,phrase,{origin,distance});
    assert.equal(r.intent.radiusKm,2);
    assert.deepEqual(names(r),['福噜面馆','THE GOOOD PASTA'],phrase);
    assert.deepEqual(r.visible.map(p=>distance(p).toFixed(2)),['0.79','1.18']);
    assert.deepEqual(r.visible.map(p=>r.ranks.get(p).score),[14,12]);
  }
  assert.deepEqual(names(results(fz,q,{origin,distance,radiusKm:1})),['福噜面馆']);
  const area=place(0,'银河隧道');
  assert.equal(fz.search({origin,distance:()=>0}).ranks.get(area).parts.geo,0);
  assert.equal(fz.search({origin:area,distance:()=>0}).ranks.get(origin).parts.geo,0);
  assert.ok(!fz.search({origin,distance,radiusKm:30}).visible.some(p=>['area','pending'].includes(p.precision)));
  for (const [km,score] of [[1,5],[3,3],[8,2],[15,1],[15.01,0],[Infinity,0]]) {
    assert.equal(fz.search({origin,distance:()=>km}).ranks.get(origin).parts.geo,score);
  }
});

test('合集、未核分店、褒贬混合仅按可归属证据检索，保留原片', ()=>{
  const carport=place(0,'CARPORT咖啡');
  assert.equal(D.isClosed(carport),false);
  assert.equal(fz.search().ranks.get(carport).parts.source,0);
  assert.ok(!names(results(fz,'汉堡')).includes(carport.name));
  assert.ok(results(fz,'汉堡').films.some(v=>v.bvid==='BV1gLZUYgEMz'));
  assert.ok(!names(results(fz,'蛋挞')).includes('裕莲茶楼'));
  assert.ok(results(fz,'蛋挞').films.some(v=>v.bvid==='BV1afNJzGE9z'));
  assert.ok(!names(results(wh,'拉面')).includes('天之桥立(花园道店)'));
  assert.ok(!names(results(fz,'三文鱼')).includes('花潮'));
  assert.equal(fz.search().ranks.get(place(0,'花潮')).parts.caution,-3);
  assert.equal(fz.search().ranks.get(place(0,'肉仓')).parts.source,2);
  assert.equal(D.videoCaution({title:'不会踩雷的馆子'}),'');
});

test('停业、迁址、避雷独立标识，可回查档案，推荐候选排除风险记录', ()=>{
  for (const [i,index] of [fz,wh].entries()) {
    const all=index.search();
    const hidden=all.visible.filter(p=>!all.ranks.get(p).eligible);
    assert.equal(hidden.length,[1,6][i]);
    assert.equal(hidden.filter(p=>D.isClosed(p)).length,[1,4][i]);
    const rec=index.search({recommendOnly:true});
    for (const p of hidden) {
      assert.ok(all.ranks.get(p).warning);
      assert.equal(all.ranks.get(p).parts.caution,-30);
      assert.ok(!rec.visible.includes(p));
    }
  }
  assert.ok(!names(results(wh,'火锅',{recommendOnly:true})).includes('九街于记回转小火锅'));
  const historical=results(fz,'厚千禧汉堡');
  assert.equal(historical.visible.length,0);
  assert.ok(historical.films.some(v=>D.videoCaution(v).includes('停业')));
});

test('不同证据不能互相移用，地址和店名位置说明不作菜名，警示片不被合集抵消', ()=>{
  const negative={bvid:'a',title:'这家牛肉面店踩雷了'};
  const group={bvid:'b',title:'宝藏火锅与海鲜'};
  const mixed={bvid:'c',title:'寿司探店',stance:'mixed'};
  const mismatch={bvid:'d',title:'烤肉真好吃',namedPlaces:['其他分店']};
  const past={bvid:'e',title:'回顾',stance:'historical_closure'};
  const a={name:'小店（面包店对面）',address:'热干面巷见面路对面',videos:[negative,group]};
  const b={name:'打个照面',videos:[group,mixed,mismatch]};
  const c={name:'原址',videos:[{bvid:'e'}]};
  const index=D.create({places:[a,b,c],catalog:[negative,group,mixed,mismatch,past]});
  for (const q of ['火锅','海鲜','面包','面','牛肉','寿司','烤肉']) assert.equal(results(index,q).visible.length,0,q);
  assert.ok(!index.search().ranks.get(a).eligible);
  assert.ok(index.search().ranks.get(c).closed);
  assert.deepEqual(names(results(index,'地址：热干面巷')),['小店（面包店对面）']);
});
