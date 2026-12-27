// A compact, inspectable character n-gram classifier. Training examples are synthetic,
// authored for this project, not statements by either creator. Always require review.
(function(root){
  'use strict';
  const corpus = {
    positive: [
      '这家店我还会再来','下次一定还要点','意外地合口味','确实值得一试','很惊喜，光盘了','好吃到停不下来',
      '蘸酱很香，推荐','我心中的第一名','会为了它再来一次','值得专门过来','忍不住又加了一份',
      '我愿意为它排队','出乎意料的好吃','回味无穷，真香','这是我最喜欢的一道菜','这碗面太好吃了',
      '这家店值得我特意跑一趟','这口让我念念不忘','甜而不腻，很喜欢','味道很棒，非常满意','强烈安利，必点',
      '吃得干干净净','超乎预期，喜欢','太惊艳了吧','今天最满意的就是它','终于吃到心心念念的味道',
      '价格很实惠，性价比高','我会回购的','真不错，比预想中好','完全没有让我失望','还想再吃一碗',
      '这个口感绝了','果然名不虚传','这道菜真是我的心头好','可以放心点','分量十足值得推荐'
    ],
    negative: [
      '下次不会再来','我不会再点了','踩雷，不推荐','说实话很失望','难吃到只能放弃','点了就后悔了',
      '吃了一口就放下了','我不太喜欢这个味道','口感不太好','不合我的口味','我觉得很腻','太咸吃不下',
      '不值得专门来','名不副实','完全没有下次了','不能接受这个味道','等了这么久很不值','再也不吃了',
      '吃得我直摇头','干得难以下咽','跟预期完全不符','太甜了受不了','实在太油了','真不好吃',
      '无论如何也不会回购','可以直接跳过','天哪，真的不行','我劝你别点它','这个别买','不划算，价格虚高',
      '没必要特意跑一趟','没有想象中好吃','这道菜让我失望','两口就吃不下了','又贵又难吃','不想再尝了'
    ],
    neutral: [
      '接下来是第二家店','这是新开的面馆','今天路过这家小店','这里有好几种做法','菜单上写着三十元',
      '端上来一碗面','我们点了一份招牌菜','从地铁站过来五分钟','一共有三个口味','先看一下环境',
      '这家店有两层','门口在排队','不知道值不值得吃','到底好不好吃呢','听说很好吃是真的吗',
      '有人说是必点菜品','这是店里的推荐','还没有开始吃','接着去看下一家','这里的招牌是牛肉面',
      '现在到了咖啡店','今天去吃甜品','店员介绍这是新品','据说特别受欢迎','看起来很多人点了',
      '今天我们来试一下','这道菜每桌限一份','这就是今天的晚餐','先给大家看一下','看看是什么味道',
      '这个口味已经卖完了','这是一道特色菜','门口有一个小招牌','服务员说还要再等一会','店在一楼','来看看价目表'
    ]
  };
  const labels=Object.keys(corpus);
  const normalize=t=>String(t).normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu,'').slice(0,500);
  function grams(t) {
    const v=normalize(t), features=new Set();
    for (let k=2;k<=4;k++) for(let i=0;i<=v.length-k;i++) features.add(v.slice(i,i+k));
    return features;
  }
  const posts=labels.flatMap(stance=>corpus[stance].map(text=>({stance,tokens:grams(text)})));
  const weights=new Map();
  for(const post of posts) for(const g of post.tokens) weights.set(g,(weights.get(g)||0)+1);
  for(const [g,df] of weights) weights.set(g,Math.log((posts.length+1)/(df+1))+1);
  function vectorize(set){
    const v=new Map(); let total=0;
    for(const g of set) if(weights.has(g)){const w=weights.get(g); v.set(g,w); total+=w*w}
    for(const [g,w] of v) v.set(g,w/Math.sqrt(total));
    return v;
  }
  for(const p of posts)p.v=vectorize(p.tokens);
  function predict(text){
    const tokens=grams(text), v=vectorize(tokens);
    const scores=posts.map(({v:train,stance})=>{
      let cos=0;
      for (const [g,w] of v) cos+=w*(train.get(g)||0);
      return {cos,stance};
    }).sort((a,b)=>b.cos-a.cos).slice(0,5);
    const votes=labels.map(stance=>({stance,val:scores.filter(s=>s.stance===stance).reduce((a,b)=>a+b.cos*b.cos,0)}))
      .sort((a,b)=>b.val-a.val);
    const margin=(votes[0].val-votes[1].val)/(votes.reduce((a,b)=>a+b.val,0)||1);
    // Weak overlap and competing votes abstain. A margin is not a confidence probability.
    const abstain=v.size<3||scores[0].cos<.4||margin<.38||/[?？]|据说|听说|据店员|店员说|还没吃/.test(text)
      || (votes[0].stance==='positive' && /不值得|没必要|不太|不愿|不好|不想|不推荐|别点|不喜欢|不回购|不会|别去/.test(text))
      || (/特意跑一趟/.test(text)&&!/不值|不必|没必要|值得|愿意|不愿/.test(text));
    return {stance:abstain?'uncertain':votes[0].stance,margin,matched:v.size};
  }
  const api=Object.freeze({predict,trainingSize:posts.length});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.FoodOpinion=api;
})(globalThis);
