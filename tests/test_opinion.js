'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const Opinion=require('../opinion'),seeds=require('../review-seeds'),D=require('../discovery');
const cities=[require('../data/fuzhou.json'),require('../data/wuhan.json')];
test('local vote / positive, negative, unclear',()=>{
  assert.equal(Opinion.trainingSize,108);
  assert.equal(Opinion.predict('这碗面我忍不住又加了一份').stance,'positive');
  assert.equal(Opinion.predict('这咖啡我不会回购').stance,'negative');
  assert.equal(Opinion.predict('欢迎来到福州').stance,'uncertain');
  assert.equal(Opinion.predict('听说大家都喜欢，真的好吃吗？').stance,'uncertain');
  assert.equal(Opinion.predict('这家店够我特意跑一趟').stance,'uncertain');
  assert.equal(Opinion.predict('这家店值得我特意跑一趟').stance,'positive');
  assert.notEqual(Opinion.predict('这家店不值得我特意跑一趟').stance,'positive');
});
test('all AI seeds use a local source and no invented timecodes',()=>{
  for (const [i,d] of cities.entries()) {
    const drafts=seeds(d);
    assert.equal(drafts.length,[29,5][i]);
    assert.equal(new Set(drafts.map(r=>r.bvid)).size,[14,3][i]);
    for (const row of drafts) {
      const v=d.catalog.find(f=>f.bvid===row.bvid);
      assert.ok([v.title,v.reviewNote].includes(row.quote) && row.quote.includes(row.dish));
      assert.equal(row.start,null);
      assert.equal(row.end,null);
    }
  }
});
test('confirm one dish on one shop only, protect both negative and unrelated mentions',()=>{
  const d=cities[0];
  const p=d.places.find(p=>p.name==='福噜面馆');
  const r={...seeds(d)[0],address:p.address};
  const result=rows=>D.create({...d,confirmed:rows}).search({q:r.dish});
  assert.equal(result([]).visible.length,0);
  assert.equal(result([{...r,stance:'negative'}]).visible.length,0);
  assert.equal(result([{...r,quote:'无关描述'}]).visible.length,0);
  assert.equal(result([{...r,bvid:'BV1VXMp6yEJT'}]).visible.length,0);
  assert.equal(result([{...r,address:'另一家分店'}]).visible.length,0);
  assert.deepEqual(result([r]).visible,[p]);
  assert.equal(result([r,r]).ranks.get(p).parts.taste,4);
  const multi=seeds(d).find(x=>x.dish==='泡芙');
  const place=d.places.find(x=>x.name===multi.place);
  const index=D.create({...d,confirmed:[{...multi,address:place.address||'',stance:'positive'}]});
  assert.ok(!index.search({q:'泡芙'}).visible.some(x=>x.name==='bitter shop'));
  assert.ok(!index.search({q:'焙茶龙眼'}).visible.includes(place));
});
