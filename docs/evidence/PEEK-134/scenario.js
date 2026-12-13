// Shared by the browser capture and Node regression. Drive real combat with
// fixed intents, two nearby spawns in the central gap, and centered spread.
(function (w) {
  const P=w.PEEK;
  let frame, state, now=0;
  w.requestAnimationFrame=fn=>{ frame=fn; };
  w.Math.random=()=>.5;
  P.arena={...P.arena,SPAWNS:{player:{x:414,y:270},bot:{x:546,y:270}}};
  P.input={intent:{},sticks:[]};
  const draw=P.hud.draw;
  P.hud.draw=(ctx,s)=>{ state=s; draw(ctx,s); };
  P.bot={botIntent:()=>({
    aimAngle:Math.PI,
    firing:state.round===1 ? state.bot.ammo===30 : state.round<=3 && state.bot.ammo>27
  })};
  w.tick=()=>{
    if (state) {
      const miss=state.round===1 && state.player.ammo===30;
      P.input.intent={aimAngle:miss ? -Math.PI/2 : 0,firing:state.round!==2 && state.player.ammo>(state.round===1?26:27)};
    }
    frame(now+=50);
    return state;
  };
  w.runDuel=enter=>{
    w.tick();
    enter();
    for (let i=0;i<1500 && state.phase!=='matchEnd';i++) w.tick();
    if (state.phase!=='matchEnd') throw Error('Match did not finish');
    return state;
  };
})(window);
