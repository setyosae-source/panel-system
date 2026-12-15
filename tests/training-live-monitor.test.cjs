const {test}=require('node:test'),assert=require('node:assert/strict'),{derive}=require('../training-live-monitor.js');
test('live counts use real submissions, count answer zero and never reveal unfinished scores',()=>{
 const now=Date.parse('2026-12-15T02:20:00Z'),d={question_count:15,participants:[{id:'1',attempts:[]},{id:'2',attempts:[{phase:'pre',deadline:'2026-12-15T02:22:00Z',answers:{1:0,2:3},score:100}]},{id:'3',attempts:[{phase:'pre',deadline:'2026-12-15T02:19:00Z',answers:{1:1}}]},{id:'4',attempts:[{phase:'pre',submitted_at:'2026-12-15T02:19:00Z',score:0,answers:{1:2}}]}]};
 const x=derive(d,'pre',now);assert.equal(x.registered,4);assert.equal(x.waiting,1);assert.equal(x.active,1);assert.equal(x.expired,1);assert.equal(x.done,1);assert.equal(x.rows[1].answered,2);assert.equal(x.rows[1].remaining,120);assert.equal(x.rows[1].score,null);assert.equal(x.rows[2].remaining,0);assert.equal(x.average,0);assert.equal(derive(d,'post',now).waiting,4);
});
