// Codex extracted these associations from supplied public-title/review metadata.
// Never invent transcripts or frame offsets. The exact source field is copied at load.
(function(root){
 'use strict';
 const seeds=[
  ['BV1wCjG6nEUH','福噜面馆','咸蛋黄狮子头','positive'],
  ['BV1wCjG6nEUH','福噜面馆','五花肉笋芽','positive'],
  ['BV1N17e6HEq2','bitter shop','焙茶龙眼','neutral'],
  ['BV1N17e6HEq2','bitter shop','抹茶橘子','neutral'],
  ['BV1N17e6HEq2','三甘室','大米蛋糕','neutral'],
  ['BV1N17e6HEq2','三甘室','泡芙','neutral'],
  ['BV1XaSnYLE2R','梅瑞瑞','梅子挞','neutral'],
  ['BV1XaSnYLE2R','艺蔓','巧克力拿破仑','neutral'],
  ['BV1VXMp6yEJT','BUONO BUONO','意式冰淇淋','positive'],
  ['BV1VXMp6yEJT','BUONO BUONO','无糖奶油顶','positive'],
  ['BV1hYT4zcEnx','米丝林','菌菇锅','positive'],
  ['BV1hYT4zcEnx','米丝林','干巴菌炒饭','positive'],
  ['BV1rWWo64E7t','头彩夜粥','鸡油豆干','positive'],
  ['BV1xQx265EoS','内幸町拉面','黑蒜油','neutral'],
  ['BV1xQx265EoS','内幸町拉面','豚骨汤','neutral'],
  ['BV1rMoLBHEwX','金山夜面馆','红烧牛肉','positive'],
  ['BV1rMoLBHEwX','金山夜面馆','阳春面','neutral'],
  ['BV1fodeBqEZX','花潮','三文鱼','positive'],
  ['BV1fodeBqEZX','花潮','牡丹虾','positive'],
  ['BV1fodeBqEZX','花潮','熟食','negative'],
  ['BV1vko7Y4EAc','昊来了寿司','酥皮脑花寿司','positive'],
  ['BV1vko7Y4EAc','昊来了寿司','关东煮','positive'],
  ['BV1xHcHewETJ','玩的开心咖啡','拿破仑','positive'],
  ['BV1xHcHewETJ','玩的开心咖啡','咖啡','negative'],
  ['BV1E7BZYwEQb','扁肉食堂','炸芋泥','positive'],
  ['BV1E7BZYwEQb','扁肉食堂','荔枝田鸡','positive'],
  ['BV1E7BZYwEQb','扁肉食堂','扁肉','negative'],
  ['BV1EbEZ65EuP','苏捞坊','卤肉拌饭','positive'],
  ['BV1kCxueREQF','肉仓','和牛眼肉','positive'],
  ['BV1QpCQB6EqT','阿诚家烧面','海鲜面','positive'],
  ['BV182w5eREvx','李面咖屋','热干面','neutral'],
  ['BV182w5eREvx','李面咖屋','美式咖啡','positive'],
  ['BV1m2zVY4EXX','Lazeez Restaurant 中东美食(新华路店)','烤肉拼盘','positive'],
  ['BV1m2zVY4EXX','Lazeez Restaurant 中东美食(新华路店)','甜品','positive'],
 ];
 function reviewSeeds(data) {
  const byId = new Map(data.catalog.map(v=>[v.bvid,v]));
  return seeds.flatMap(([bvid,place,dish,stance])=>{
    const film=byId.get(bvid);
    if(!film)return [];
    const quote=film.reviewNote || film.title;
    if(!quote.includes(dish) || !data.places.some(p=>p.name===place && p.videos.some(v=>v.bvid===bvid)))return [];
    return [{bvid,place,dish,stance,quote,start:null,end:null}];
  });
 }
 if(typeof module==='object'&&module.exports)module.exports=reviewSeeds;
 else root.reviewSeeds=reviewSeeds;
})(globalThis);
