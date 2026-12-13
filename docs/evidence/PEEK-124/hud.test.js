const test = require('node:test');
const assert = require('node:assert/strict');
const window = global.window = {};
require('../../../js/config');
window.PEEK.input = {sticks:{}};
require('../../../js/hud');

function render(phase, x, botX, y, reloading=0) {
  const texts=[], boxes=[];
  const ctx = {
    globalAlpha:1, strokeText(){}, save(){},restore(){},translate(){},transform(){},
    fillText(label,x,y){ texts.push({label,x,y,alpha:this.globalAlpha,font:this.font}); },
    fillRect(x,y,w,h){ boxes.push({x,y,w,h,color:this.fillStyle,alpha:this.globalAlpha}); }
  };
  window.PEEK.hud.draw(ctx,{phase,player:{x,y,hp:66,alive:true,ammo:17,reloading},
    bot:{x:botX,y,hp:32,alive:true},score:{player:2,bot:1},timer:0,countdown:2,difficulty:'normal'});
  return {texts,boxes};
}

test('top and bottom encounters preserve foreground opacity',()=>{
  for(const y of [16,75,505,524]) {
    const {texts,boxes}=render('play',480,240,y);
    for(const label of ['66 HP','32 HP',2,1,'0:00']) {
      assert.equal(texts.find(t=>t.label===label).alpha,1);
    }
    assert.ok(boxes.every(b=>b.alpha===1));
    assert.equal(boxes[0].color,y<76?'#06101e66':'#06101ee6');
  }
});

test('ammo and reload avoid both fighters across all slot boundaries',()=>{
  const positions=[16,120,239,359,360,361,480,599,600,601,720,840,944];
  for(const x of positions) for(const botX of positions) for(const reload of [0,.7]) {
    const {boxes}=render('play',x,botX,505,reload);
    const panel=boxes.find(b=>b.color==='#06101e99');
    assert.ok(panel.w<276 && panel.h<52);
    for(const at of [x,botX]) assert.ok(at+36<=panel.x || at-36>=panel.x+panel.w);
  }
});

test('opaque title, readable phone labels, countdown scrim and no end clocks',()=>{
  const title=render('title');
  assert.equal(title.boxes[0].color,'#06101e');
  const play=render('play',200,700,250);
  const labels=[title.texts.find(t=>String(t.label).startsWith('WASD')),
    ...['NORMAL','SOUND ON'].map(label=>play.texts.find(t=>t.label===label))];
  for(const t of labels) assert.ok(parseInt(t.font.split(' ')[1])*390/540>=14);
  assert.equal(render('countdown').boxes[0].color,'#050b1380');
  for(const phase of ['roundEnd','matchEnd']) {
    assert.ok(!render(phase).texts.some(t=>t.label==='0:00'));
  }
});
