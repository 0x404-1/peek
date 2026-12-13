const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

test('one static layer, no gameplay RNG, one copy per frame and original cover dimensions',()=>{
  let next, created=0, copies=0, fills=0;
  const walls=[];
  const gradient = {addColorStop(){}};
  const g = new Proxy({
    createLinearGradient:()=>gradient, createRadialGradient:()=>gradient,
    fillRect(x,y,w,h){
      fills++;
      if (this.fillStyle==='#06101a' && x===0 && y===0) walls.push([w,h]);
    }
  }, {get:(obj,key)=>obj[key] ?? (()=>{})});
  const layer={getContext:()=>g};
  const screen = new Proxy({
    drawImage(source,x,y) {
      assert.equal(source,layer);
      assert.deepEqual([x,y],[0,0]);
      copies++;
    }
  },{get:(obj,key)=>obj[key] ?? (()=>{})});
  const canvas={getContext:()=>screen,addEventListener(){}};
  const sandbox = {
    addEventListener(){},
    document:{querySelector:()=>canvas,createElement(tag){
      assert.equal(tag,'canvas');
      created++;
      return layer;
    }},
    requestAnimationFrame(fn){next=fn;},
    Math:Object.assign(Object.create(Math),{random(){throw Error('render consumed game RNG');}})
  };
  sandbox.window = sandbox;
  for (const name of ['config','arena','combat','main']) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../../js',name+'.js'),'utf8'),sandbox);
  }
  const initial=fills;
  for(let i=0;i<120;i++) next(i*1000/60);
  assert.equal(created,1);
  assert.deepEqual([layer.width,layer.height],[960,540]);
  assert.deepEqual(walls,Array.from(sandbox.window.PEEK.arena.WALLS,({w,h})=>[w,h]));
  assert.equal(fills,initial);
  assert.equal(copies,120);
});
