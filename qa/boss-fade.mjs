// Installed before main.js. Observe the program used by indexed boss meshes,
// not just a material flag or a shader compiled by the warm-up pass.
export function installFadeProbe(antialias){
 const canvas=HTMLCanvasElement.prototype,get=canvas.getContext;
 canvas.getContext=function(type,options,...rest){
  if(this.id==='world'&&type==='webgl2')options={...options,antialias};
  return get.call(this,type,options,...rest);
 };
 const proto=WebGL2RenderingContext.prototype,draw=proto.drawElements;
 const seen=new WeakMap();
 window.fadeDraws=new Set();
 proto.drawElements=function(...args){
  if(window.observeFade){
   const program=this.getParameter(this.CURRENT_PROGRAM);
   if(program&&!seen.has(program)){
    const frag=this.getAttachedShaders(program).find(s=>this.getShaderParameter(s,this.SHADER_TYPE)===this.FRAGMENT_SHADER);
    const source=frag&&this.getShaderSource(frag);
    let branch=null;
    if(source?.includes('uniform vec3 heroFocus')&&this.getProgramParameter(program,this.LINK_STATUS)){
     branch=/^\s*#define\s+ALPHA_TO_COVERAGE\b/m.test(source)
      ?(source.includes('diffuseColor.a = 1.0 - reveal')?'coverage':'unknown')
      :(source.includes('bayer[cell.x + 4 * cell.y] + 0.5) discard')?'bayer':'unknown');
    }
    seen.set(program,branch);
   }
   if(seen.get(program))window.fadeDraws.add(seen.get(program));
  }
  return draw.apply(this,args);
 };
}

export async function restoreFadeContext(){
 const gl=__T.qa.renderer.getContext(),ext=gl.getExtension('WEBGL_lose_context');
 if(!ext)throw Error('WEBGL_lose_context unavailable');
 const event=name=>new Promise(resolve=>gl.canvas.addEventListener(name,()=>resolve(),{once:true}));
 const lost=event('webglcontextlost'),restored=event('webglcontextrestored');
 ext.loseContext();await lost;
 await new Promise(resolve=>setTimeout(resolve,50));
 ext.restoreContext();await restored;
 if(gl.isContextLost())throw Error('WebGL did not recover');
 __T.qa.resume();
}

export function measureFade(kind){
 const qa=__T.qa,{game:g,scene,camera,renderer}=qa,gl=renderer.getContext();
 g.step=()=>{};g.enemies.length=0;g.time=45;g.invuln=0;g.status='running';
 if(!g.spawnBoss(kind,kind==='big'?3:1))throw Error('cannot place boss');
 // The frozen step cannot consume spawn events. Don't replay a previous
 // boss's banner and effects over the next capture.
 g.events.length=0;qa.hud.resetFeedback();
 const b=g.enemies.find(e=>e.boss),p=g.player;
 const dx=camera.position.x-p.x,dz=camera.position.z-p.z,d=2.05/Math.hypot(dx,dz);
 Object.assign(b,{id:9001,x:p.x+dx*d,z:p.z+dz*d,angle:0});
 const hero=scene.children.find(o=>o.userData.getMuzzleOffset);
 hero.userData.animate(g.time,false);
 const shadows=renderer.shadowMap,auto=shadows.autoUpdate;
 shadows.needsUpdate=true;qa.renderOnce();shadows.autoUpdate=false;
 const boss=scene.children.find(o=>o.name==='V5 plush bosses and grounded warnings');
 const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
 function snap(showHero,showBoss){
  hero.visible=showHero;boss.visible=showBoss;renderer.render(scene,camera);
  const pixels=new Uint8Array(w*h*4);
  gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
  return pixels;
 }
 const changed=(a,b,i)=>Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>18;
 try{
  window.fadeDraws.clear();window.observeFade=true;
  const both=snap(true,true);window.observeFade=false;
  const bossOnly=snap(false,true),heroOnly=snap(true,false),empty=snap(false,false);
  let clear=0,visible=0,bossPixels=0;
  for(let i=0;i<both.length;i+=4){
   if(changed(heroOnly,empty,i)){clear++;if(changed(both,bossOnly,i))visible++;}
   if(changed(both,heroOnly,i))bossPixels++;
  }
  return {w,h,antialias:gl.getContextAttributes().antialias,samples:gl.getParameter(gl.SAMPLES),
   branches:[...window.fadeDraws],clear,visible,ratio:visible/clear,bossPixels,error:gl.getError()};
 }finally{
  window.observeFade=false;hero.visible=boss.visible=true;shadows.autoUpdate=auto;qa.renderOnce();
 }
}
