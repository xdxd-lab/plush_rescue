import {ENEMY_ROLES,dashLength,RUSH,PARA_WINDUP} from './core.js';

// Enemy variety telegraphs. Role enemies keep the ordinary plush models (drawn
// by the crowd instancer); this module only adds flat ground marks, all in
// fixed instanced batches allocated once:
// - a foot mark per role enemy: a teal ring for spitters, an orange arrow for
//   dashers, so the role reads without relying on colour alone;
// - spit warnings: a teal disc that fills over the windup, whose edge is the
//   exact hit radius, turning coral for the last 20% and while active;
// - dash lanes: an orange corridor along the locked direction, as wide as the
//   contact reach and as long as the dash, filling from the dasher outwards.
// Spitters flash their ring while aiming; reduced motion keeps it steady.
export const ENEMY_VISUAL_LIMITS=Object.freeze({marks:90,spits:8,lanes:16,entries:5});
const COLORS=Object.freeze({spitter:'#5fd6e8',dasher:'#ff9f4a',imminent:'#ff6f6a',dark:'#352c48'});
const EMPTY=Object.freeze([]);
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
// Contact reach of a dasher: enemy radius plus the player's .42 (core.js step).
export const LANE_WIDTH=(.38+.42)*2;

// Use the last rendered camera and protect the whole plush, including its
// ears and a margin for one movement step at the viewport edge.
export function createRushOffscreen(THREE,camera){
  const view=new THREE.Matrix4(),frustum=new THREE.Frustum(),body=new THREE.Sphere(undefined,2);
  return e=>{
    view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(view);
    body.center.set(e.x,.8,e.z);
    return !frustum.intersectsSphere(body);
  };
}

// A scalloped, two-tone canopy and its suspension ribbons share a single
// vertex-coloured mesh. The landing target is another independent batch.
function parachuteGeometry(THREE,ground=false){
  const positions=[],colors=[];
  function tri(a,b,c,color){
    positions.push(...a,...b,...c);
    const tint=new THREE.Color(color);
    for(let i=0;i<3;i++) colors.push(tint.r,tint.g,tint.b);
  }
  function polar(i,r,y){
    const angle=i*Math.PI/12;
    return [Math.cos(angle)*r,y,Math.sin(angle)*r];
  }
  if(ground){
    // Open silhouette, suspension lines and a downward arrow, in screen axes.
    const point=(x,z,h=0)=>[x,h,z*1.5];
    const line=(a,b,width,color,h)=>{
      const dx=b[0]-a[0],dz=b[1]-a[1],k=width/Math.hypot(dx,dz);
      const v=(p,sign)=>point(p[0]+sign*dz*k,p[1]-sign*dx*k,h);
      tri(v(a,1),v(a,-1),v(b,1),color);
      tri(v(a,-1),v(b,-1),v(b,1),color);
    };
    for(const [width,color,h] of [[.075,'#175765',0],[.04,'#fffada',.003]]){
      for(const x of [-1,-.35,.35,1])line([x,-.16],[0,.66],width,color,h);
      for(const x of [-.43,.43])line([x,.63],[0,1.02],width*1.8,color,h);
    }
    for(let i=0;i<24;i++){
      const rim=j=>point(-Math.cos(j*Math.PI/24),-.14-.86*Math.sin(j*Math.PI/24),.007);
      const base=j=>point(-Math.cos(j*Math.PI/24),-.12-.15*Math.sin(j%6*Math.PI/6),.007);
      const color=Math.floor(i/6)%2?'#8ffff1':'#fff7c5';
      tri(rim(i),rim(i+1),base(i),color);
      tri(base(i),base(i+1),rim(i+1),color);
      for(const f of [rim,base]){
        const a=f(i),b=f(i+1);
        line([a[0],a[2]/1.5],[b[0],b[2]/1.5],.036,'#175765',.01);
      }
    }
  }else for(let i=0;i<24;i++){
    const band=(r1,y1,r2,y2,color)=>{
      const a=polar(i,r1,y1),b=polar(i+1,r1,y1),c=polar(i+1,r2,y2),d=polar(i,r2,y2);
      tri(a,b,c,color);tri(a,c,d,color);
    };
    const cream=i%6<3;
    tri([0,3,0],polar(i,.5,2.92),polar(i+1,.5,2.92),cream?'#fff9da':'#68f6e8');
    band(.5,2.92,.91,2.64,cream?'#ffe6aa':'#19c8c6');
    band(.91,2.64,1.04,2.31,cream?'#ffba7d':'#008c99');
    tri(polar(i,1.04,2.31),polar(i+1,1.04,2.31),polar(i+.5,1.04,2.21),'#35405b');
    if(i%3===0){
      const a=polar(i-.1,1.04,2.31),b=polar(i+.1,1.04,2.31);
      const c=polar(i+.26,.29,.78),d=polar(i-.26,.29,.78);
      tri(a,b,c,'#493555');tri(a,c,d,'#493555');
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  return geometry;
}

export function createEnemyVisuals(THREE,scene){
  const root=new THREE.Group();root.name='Enemy variety telegraphs';
  const flat=geometry=>(geometry.rotateX(-Math.PI/2),geometry);
  const basic=(color,opacity)=>new THREE.MeshBasicMaterial({color,transparent:true,opacity,depthWrite:false,side:THREE.DoubleSide,toneMapped:false,fog:false});
  const geometries=[],materials=[],batches=[];
  function batch(name,geometry,material,count,order){
    geometries.push(geometry);materials.push(material);
    const mesh=new THREE.InstancedMesh(geometry,material,count);mesh.name=name;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled=false;mesh.count=0;mesh.renderOrder=order;root.add(mesh);batches.push(mesh);return mesh;
  }
  const L=ENEMY_VISUAL_LIMITS;
  const fabric=()=>new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,toneMapped:false,fog:false});
  const chutes=batch('Parachutes',parachuteGeometry(THREE),fabric(),2,0);
  const targets=batch('Parachute landing targets',parachuteGeometry(THREE,true),fabric(),2,0);
  const tracer=batch('Air intercept',new THREE.BoxGeometry(.055,.055,1),new THREE.MeshBasicMaterial({color:'#a9ffff',toneMapped:false}),1,0);
  const end=new THREE.Vector3();
  const ringMarks=batch('Spitter foot rings',flat(new THREE.RingGeometry(.42,.56,32)),basic(COLORS.spitter,.9),L.marks,11);
  // Arrow pointing along +z (the model's facing).
  const arrowShape=new THREE.Shape();arrowShape.moveTo(0,.62);arrowShape.lineTo(.36,.08);arrowShape.lineTo(.14,.14);arrowShape.lineTo(.14,-.4);arrowShape.lineTo(-.14,-.4);arrowShape.lineTo(-.14,.14);arrowShape.lineTo(-.36,.08);arrowShape.closePath();
  const arrowGeometry=new THREE.ShapeGeometry(arrowShape);arrowGeometry.rotateX(Math.PI/2);
  const arrowMarks=batch('Dasher foot arrows',arrowGeometry,basic(COLORS.dasher,.9),L.marks,11);
  const spitBacking=batch('Spit warning backing',flat(new THREE.CircleGeometry(1,40)),basic(COLORS.dark,.22),L.spits,12);
  const spitFill=batch('Spit warning fill',flat(new THREE.CircleGeometry(1,40)),basic('#ffffff',.32),L.spits,13);
  const spitEdge=batch('Spit exact hit edge',flat(new THREE.RingGeometry(.9,1,48)),basic('#ffffff',.95),L.spits,14);
  const laneGeometry=new THREE.PlaneGeometry(1,1);laneGeometry.rotateX(-Math.PI/2);laneGeometry.translate(0,0,.5);
  // The frame is inset: its outer edge shares the corridor's exact footprint.
  // A dark, steady backing keeps the orange progress legible on light and dark floors.
  const laneBacking=batch('Dash lane corridor',laneGeometry,basic('#211a30',.88),L.lanes,12);
  const laneFill=batch('Dash lane fill',laneGeometry.clone(),basic(COLORS.dasher,.72),L.lanes,13);
  const frameGeometry=new THREE.BufferGeometry();
  const vertices=[];
  function frameRect(x0,z0,x1,z1){vertices.push(x0,0,z0,x1,0,z0,x1,0,z1,x0,0,z0,x1,0,z1,x0,0,z1);}
  frameRect(-.5,0,-.43,1);frameRect(.43,0,.5,1);
  frameRect(-.43,0,.43,.025);frameRect(-.43,.975,.43,1);
  frameGeometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  const laneEdge=batch('Dash lane inset edge',frameGeometry,basic('#fff0bc',1),L.lanes,14);
  // Five adjacent strips form one warning. Use an inset border and repeated
  // chevrons so the direction remains legible without colour or animation.
  const carpet=batch('Rush danger carpet',laneGeometry.clone(),basic('#f36b14',.84),L.entries,15);
  const rail=batch('Rush safety border',laneGeometry.clone(),basic('#632508',1),4*L.entries,16);
  const chevron=new THREE.Shape();
  chevron.moveTo(-.42,-.27);chevron.lineTo(0,.02);chevron.lineTo(.42,-.27);
  chevron.lineTo(.42,.01);chevron.lineTo(0,.32);chevron.lineTo(-.42,.01);chevron.closePath();
  const guides=batch('Rush direction chevrons',new THREE.ShapeGeometry(chevron).rotateX(Math.PI/2),basic('#fff6cc',1),4*L.entries,17);
  const front=batch('Rush launch line',laneGeometry.clone(),basic('#fff5ba',1),L.entries,18);
  function drawStrip(w,x,z,time,active,warning,left,right){
      const {dx,dz,travel=0}=w,angle=Math.atan2(dx,dz);
      const length=w.length-travel+2*RUSH.reach;
      x+=dx*(travel-RUSH.reach);
      z+=dz*(travel-RUSH.reach);
      const strip=(mesh,y,side,along,width,depth)=>
        place(mesh,mesh.count++,x+side*dz+along*dx,y,z-side*dx+along*dz,angle,width,depth);
      strip(carpet,.053,0,0,RUSH.width,length);
      for(const sign of [-1,1]){
        const outer=sign<0?left:right;
        if(outer)strip(rail,.055,sign*(RUSH.width/2-.06),0,.12,length);
      }
      strip(rail,.055,0,0,RUSH.width,.1);
      strip(rail,.055,0,length-.1,RUSH.width,.1);
      for(let d=length-1;d>1;d-=2.2)strip(guides,.057,0,d,1,1);
      const progress=clamp(1-(w.at-time)/warning,0,1);
      strip(front,.059,0,active?2*RUSH.reach-.15:.08+progress*.95,RUSH.width,.14);
  }
  function syncRush(w,enemies,time){
    carpet.count=rail.count=guides.count=front.count=0;
    if(!w)return;
    const visible=i=>w.spots[i]&&(!w.active||enemies.some(e=>e.rush===i+1));
    w.spots.forEach(({x,z},i)=>{
      if(visible(i))drawStrip(w,x,z,time,w.active,RUSH.warning,!visible(i-1),!visible(i+1));
    });
  }
  const tint={spitter:new THREE.Color(COLORS.spitter),imminent:new THREE.Color(COLORS.imminent),dasher:new THREE.Color(COLORS.dasher)};
  const dummy=new THREE.Object3D();
  let stats={marks:0,spits:0,lanes:0,aiming:0},disposed=false;

  function place(mesh,index,x,y,z,angle,sx,sz){dummy.position.set(x,y,z);dummy.rotation.set(0,angle,0);dummy.scale.set(sx,1,sz);dummy.updateMatrix();mesh.setMatrixAt(index,dummy.matrix);}
  function sync(game,{reduceMotion=false}={}){
    if(disposed)throw new Error('Cannot sync disposed enemy visuals.');
    const enemies=game.enemies||EMPTY,hazards=game.hazards||EMPTY,time=Number.isFinite(game.time)?game.time:0;
    let rings=0,arrows=0,lanes=0,spits=0,aiming=0;
    const air=game.airborne||EMPTY;
    chutes.count=targets.count=air.length;
    air.forEach(({x,y,z},i)=>{
      place(chutes,i,x,y,z,0,1,1);
      const scale=.82+.35*clamp(y/4.5,0,1);
      place(targets,i,x,.06,z,Math.PI/3,scale,scale);
    });
    const shot=game.airShot;
    tracer.count=shot?1:0;
    if(shot){
      end.set(shot.x,shot.y,shot.z);
      dummy.position.set(shot.fromX,shot.fromY,shot.fromZ);
      dummy.scale.set(1,1,dummy.position.distanceTo(end));
      dummy.lookAt(end);dummy.position.lerp(end,.5);dummy.updateMatrix();
      tracer.setMatrixAt(0,dummy.matrix);
    }
    syncRush(game.rush,enemies,time);
    for(const e of enemies){
      if(!e.role||e.boss)continue;
      if(e.para){
        const s=e.dash;
        if(s.phase!=='recover')drawStrip(s,s.x,s.z,time,s.phase==='dash',PARA_WINDUP,true,true);
        continue;
      }
      if(e.role==='spitter'&&rings<L.marks){
        const aim=e.aim>0;if(aim)aiming++;
        const flash=aim&&!reduceMotion?(Math.floor(time*14)%2?1.35:1):aim?1.25:1;
        place(ringMarks,rings++,e.x,.05,e.z,0,flash,flash);
      }else if(e.role==='dasher'&&arrows<L.marks){
        const s=e.dash,locked=s&&(s.phase==='windup'||s.phase==='dash');
        const angle=locked?Math.atan2(s.dx,s.dz):e.angle||0;
        place(arrowMarks,arrows++,e.x,.05,e.z,angle,locked?1.2:1,locked?1.2:1);
        if(s?.phase==='windup'&&lanes<L.lanes){
          const progress=clamp(1-s.t/ENEMY_ROLES.dasher.windup,0,1),length=dashLength()+.42;
          place(laneBacking,lanes,s.x??e.x,.04,s.z??e.z,angle,LANE_WIDTH,length);
          place(laneFill,lanes,s.x??e.x,.045,s.z??e.z,angle,LANE_WIDTH,Math.max(.02,length*progress));
          place(laneEdge,lanes,s.x??e.x,.05,s.z??e.z,angle,LANE_WIDTH,length);lanes++;
        }
      }
    }
    for(const h of hazards){
      if(h.kind!=='spit'||spits>=L.spits)continue;
      const age=Math.max(0,h.age||0),windup=Math.max(.001,h.windup||0);if(age>=windup+(h.duration||0))continue;
      const active=age>=windup,progress=active?1:clamp(age/windup,0,1),color=active||progress>=.8?tint.imminent:tint.spitter;
      place(spitBacking,spits,h.x,.036,h.z,0,h.radius,h.radius);
      place(spitFill,spits,h.x,.041,h.z,0,h.radius*Math.max(.03,Math.sqrt(progress)),h.radius*Math.max(.03,Math.sqrt(progress)));
      place(spitEdge,spits,h.x,.049,h.z,0,h.radius,h.radius);
      spitFill.setColorAt(spits,color);spitEdge.setColorAt(spits,color);spits++;
    }
    ringMarks.count=rings;arrowMarks.count=arrows;laneBacking.count=laneFill.count=laneEdge.count=lanes;spitBacking.count=spitFill.count=spitEdge.count=spits;
    for(const mesh of batches){mesh.visible=mesh.count>0;mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;}
    stats={marks:rings+arrows,spits,lanes,aiming};
    if(air.length||shot||carpet.count||rings||arrows||spits||lanes){if(root.parent!==scene)scene.add(root);}else if(root.parent)root.removeFromParent();
  }
  function clear(){for(const mesh of batches){mesh.count=0;mesh.visible=false;}stats={marks:0,spits:0,lanes:0,aiming:0};root.removeFromParent();}
  function dispose(){if(disposed)return;clear();for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const b of batches)b.dispose?.();disposed=true;}
  return {root,sync,clear,dispose,get stats(){return {...stats};}};
}
