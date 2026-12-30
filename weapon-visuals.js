import {WEAPONS} from './weapons.js';
import {UPGRADES} from './core.js';
import {lootGeometry,bakeToy,lootLabels,lootRelief,LABEL_MASTER} from './loot-art.js';

// All new art lives here: the handmade V3 character and its muzzle remain intact.
// A manager owns bounded pools, shared geometry and immutable material palettes.
const MAX_DROPS = 16, MAX_BOMBS = 12, MAX_EFFECTS = 24, MAX_BURNING = 12;
// Names/icons come from the same catalog that selects a real drop; presentation
// adds only its palette and the embossed silhouette.
const skillLook={
  power:['#ffc967','star'],rate:['#fff19a','bolt'],speed:['#a9f0c2','arrow'],heart:['#ff9abd','heart'],
  magnet:['#ff9aac','magnet'],crit:['#ffdb73','crit'],reach:['#c1b0ff','reach'],guard:['#96dcea','guard']
};
const SKILLS=Object.fromEntries(UPGRADES.map(skill=>[skill.id,{...skill,color:skillLook[skill.id][0],glyph:skillLook[skill.id][1]}]));
const FALLBACK = {name:'救援光束', icon:'✦', color:'#73e4f5', slot:'main'};
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
// V12.1.1: the one source of truth for a drop's on-screen stack. Rendering below
// uses these values, and ui.js builds the tap hit area from the same numbers.
// float* bounds are measured from every catalog model (qa/pickup-tap.test.mjs
// re-measures them), relative to the bobbing float origin.
export const DROP_GEOMETRY = Object.freeze({
  ringY: .09, ringScale: .54, ringRadius: .58,
  floatY: .70, floatBob: .09, floatBottom: -.37, floatTop: .75, floatRadius: .66,
  labelY: 1.48, labelWidth: 2.5, labelHeight: .73, labelDistance: 8.5,
});
// Which drop labels are shown. Labels stay within labelDistance as before, but
// a crowded frame shows only the nearest few (fewer on a narrow portrait
// screen), none right on top of the hero (those drops are about to be walked
// over), and none overlapping a label already shown. A drop without a label
// keeps its ring and item, which stay tappable; drawnDrops() reports the
// choice so tap and hover hit areas follow what is drawn. A label that was
// shown last frame keeps a small distance bonus so near ties do not flicker.
// A drop in the dark beat of its expiry blink is not drawn, so it neither takes
// a label slot nor blocks a neighbour's label. Pooled labels start hidden and
// are hidden again on release, so a new drop never inherits that bonus.
// minHeight (CSS pixels) keeps the title at 12 px or more: labels are world
// sprites, so without it they shrink with the window (3 px on a landscape phone).
// A window under shortHeight shows `short` labels at most. A label that would
// cover the hero (heroHalfWidth and heroHeight bound every hero and weapon at any
// facing) slides sideways, away from the hero, by at most half its width so it stays over
// its drop; one that cannot clear the hero that way is hidden. slideKeep and
// slideRelease stop a label flickering at those two limits while the hero moves.
export const LABEL_POLICY = Object.freeze({portrait: 3, landscape: 5, short: 3, shortHeight: 480, heroClear: 1.3, keep: .6, gap: .02, minHeight: 30,
  heroHalfWidth: 1.12, heroHeight: 1.6, slideKeep: .15, slideRelease: .06});
// Keep the physical title height and hit area, quadruple the actual raster.
export const LABEL_FONT=Object.freeze({canvasHeight:LABEL_MASTER.height,title:LABEL_MASTER.title,subtitle:LABEL_MASTER.subtitle});
// The last 30% of a mine's fuse: the blast ring turns bright gold-white. Mines
// only hurt enemies, so this stays clear of the boss attack's red.
export const BOMB_VISUAL = Object.freeze({imminent: .3, ringColor: '#fff2c0'});

// A label's box on its camera-facing plane, in world units around
// (drop.x, labelY, drop.z): scale grows it upward from a fixed bottom edge, so it
// never covers the item below, and shift moves it along the camera's right axis.
// Drawing, the overlap check and hit areas all use this one box.
export function dropLabelBox(scale=1, shift=0) {
  const D = DROP_GEOMETRY;
  return {x: shift, y: (scale-1)*D.labelHeight/2, halfWidth: D.labelWidth*scale/2, halfHeight: D.labelHeight*scale/2};
}

export function createWeaponVisuals(THREE, scene) {
  const root = new THREE.Group();
  root.name = 'V4 weapon pickups, bomb warnings and magic';
  const geometries = new Set(), materials = new Set();
  const geometry = value => (geometries.add(value), value);
  const material = value => (materials.add(value), value);
  const g = {
    ball: geometry(new THREE.SphereGeometry(1, 12, 8)),
    crystal: geometry(new THREE.OctahedronGeometry(1)),
    pellet: geometry(new THREE.IcosahedronGeometry(1, 0)),
    box: geometry(new THREE.BoxGeometry(1, 1, 1)),
    tube: geometry(new THREE.CylinderGeometry(1, 1, 1, 12)),
    cone: geometry(new THREE.ConeGeometry(1, 1, 12)),
    ring: geometry(new THREE.TorusGeometry(1, .045, 5, 40)),
    diamondRing: geometry(new THREE.TorusGeometry(1, .06, 5, 4)),
    disc: geometry(new THREE.CircleGeometry(1, 40)),
    plane: geometry(new THREE.PlaneGeometry(2, 2)),
  };
  const projectileCone = geometry(g.cone.clone());
  projectileCone.rotateX(Math.PI / 2);

  function shapeGeometry(points) {
    const shape = new THREE.Shape();
    points.forEach(([x,y], i) => i ? shape.lineTo(x,y) : shape.moveTo(x,y));
    shape.closePath();
    return geometry(new THREE.ShapeGeometry(shape));
  }
  const starPoints = [];
  for (let i=0; i<10; i++) {
    const angle = i*Math.PI/5 + Math.PI/2, r = i%2 ? .43 : 1;
    starPoints.push([Math.cos(angle)*r, Math.sin(angle)*r]);
  }
  g.star = shapeGeometry(starPoints);
  g.bolt = shapeGeometry([[-.05,1],[-.65,-.12],[-.1,-.12],[-.35,-1],[.7,.27],[.1,.27]]);
  g.arrow = shapeGeometry([[-1,-.2],[.25,-.2],[.25,-.65],[1,0],[.25,.65],[.25,.2],[-1,.2]]);
  const heart = new THREE.Shape();
  heart.moveTo(0,-.9); heart.bezierCurveTo(-1.5,.1,-.8,1.25,0,.55);
  heart.bezierCurveTo(.8,1.25,1.5,.1,0,-.9);
  g.heart = geometry(new THREE.ShapeGeometry(heart));
  const fanPoints = [[0,-.05]];
  for (let i=0; i<=16; i++) {
    const a = -1.1+i/16*2.2;
    fanPoints.push([Math.sin(a), Math.cos(a)]);
  }
  g.fan = shapeGeometry(fanPoints);

  // The same indexed fan covers every angle and radius. Uniforms, not new
  // geometry, make a normal fan, evolved fan, full explosion or tiny ember.
  const fanPositions = [], fanAngles = [], fanRadii = [], fanIndices = [];
  for (let i=0; i<=64; i++) {
    for (const radius of [0, 1]) {
      fanPositions.push(0, 0, 0); fanAngles.push(-1+i/32); fanRadii.push(radius);
    }
    if (i<64) { const p=i*2; fanIndices.push(p,p+1,p+3,p,p+3,p+2); }
  }
  g.effect = geometry(new THREE.BufferGeometry());
  g.effect.setAttribute('position', new THREE.Float32BufferAttribute(fanPositions,3));
  g.effect.setAttribute('fanAngle', new THREE.Float32BufferAttribute(fanAngles,1));
  g.effect.setAttribute('fanRadius', new THREE.Float32BufferAttribute(fanRadii,1));
  g.effect.setIndex(fanIndices);
  // Shader vertices have a different bound from their zeroed position attribute.
  g.effect.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.1);

  const palette = new Map();
  function colors(id) {
    const key = WEAPONS[id] ? id : 'pulse';
    if (palette.has(key)) return palette.get(key);
    const color = new THREE.Color((WEAPONS[key] || FALLBACK).color);
    const result = {
      shell: material(new THREE.MeshStandardMaterial({color, roughness:.56, metalness:0})),
      light: material(new THREE.MeshBasicMaterial({color, side:THREE.DoubleSide})),
      glow: material(new THREE.MeshBasicMaterial({color, transparent:true, opacity:.29, depthWrite:false, blending:THREE.AdditiveBlending})),
      color,
    };
    palette.set(key,result);
    return result;
  }
  const cream = material(new THREE.MeshStandardMaterial({color:'#fff1d7', roughness:.75}));
  const dark = material(new THREE.MeshStandardMaterial({color:'#25344c', roughness:.72}));
  const white = material(new THREE.MeshBasicMaterial({color:'#fffbdc',side:THREE.DoubleSide}));
  const gold = material(new THREE.MeshBasicMaterial({color:'#ffe6a4',side:THREE.DoubleSide}));
  const bombImminent = material(new THREE.MeshBasicMaterial({color:BOMB_VISUAL.ringColor,side:THREE.DoubleSide}));
  const skillMaterials = new Map(Object.entries(SKILLS).map(([id,skill]) => [id, material(new THREE.MeshBasicMaterial({color:skill.color, side:THREE.DoubleSide}))]));
  const groundRelief=lootRelief(THREE);
  const rewardTemplates=new Map();
  const labels=lootLabels(THREE,material);
  const detail=lootGeometry(THREE,geometry), catalogToys=new Map();
  const groundMats=[
    material(new THREE.MeshStandardMaterial({vertexColors:true,bumpMap:groundRelief,bumpScale:.007,roughness:.65})),
    material(new THREE.MeshStandardMaterial({vertexColors:true,bumpMap:groundRelief,bumpScale:.0035,roughness:.29,metalness:.12,emissive:0x807765,emissiveIntensity:.13,side:THREE.DoubleSide}))
  ];
  let now = 0, currentHero = null, originalGun = null, originalGunVisible = true, labelCamera = null, labelViewHeight = 0;
  let heldMain = null, heldOffhand = null, mainId = '', offhandId = '', evolved = false;
  const heldModels = new Map(), charmModels = new Map(), carriedModels = new Map();
  const carried = new THREE.Group(); carried.name='Retained main weapon and offhand on backpack';
  let carriedKey='';
  const dropPool = [], bombPool = [], effectPool = [];
  const drops = new Map(), bombs = new Map();
  const bulletStyles = new WeakMap();
  let effectCursor = 0;

  function part(parent, name, geom, mat, position, scale) {
    const mesh = new THREE.Mesh(geom,mat);
    mesh.name = name; mesh.position.set(...position); mesh.scale.set(...scale);
    parent.add(mesh); return mesh;
  }
  function barrel(parent, mat, x, y, z, radius, length) {
    const mesh = part(parent,'Soft toy barrel',g.tube,mat,[x,y,z],[radius,length,radius]);
    mesh.rotation.x = Math.PI/2;
    return mesh;
  }
  function gunModel(id) {
    const group = new THREE.Group(), p = colors(id);
    group.name = `${(WEAPONS[id] || FALLBACK).name} · held toy`;
    part(group,'Cream toy casing',g.box,cream,[0,.01,.095],[.29,.20,.29]);
    part(group,'Colored rescue receiver',g.box,p.shell,[0,-.012,.13],[.31,.14,.32]);
    part(group,'Soft handle',g.box,dark,[0,-.135,.005],[.11,.18,.12]).rotation.x = -.18;
    if (id === 'cannon') {
      // A broad mint-green coil cannon fills both paws; its muzzle stays on
      // the original firing axis instead of changing the V3 character rig.
      part(group,'Two-paw cannon housing',g.box,dark,[0,.015,.12],[.41,.29,.31]);
      barrel(group,p.shell,0,.035,.25,.19,.34);
      for(const z of [.14,.25,.36]) barrel(group,cream,0,.035,z,.206,.033);
      barrel(group,dark,0,.035,.426,.174,.075);
      barrel(group,p.light,0,.035,.469,.129,.013);
      part(group,'Green plasma muzzle',g.ball,p.light,[0,.035,.474],[.086,.086,.025]);
      for(const side of [-1,1]) {
        part(group,'Cannon shoulder fin',g.box,p.shell,[side*.225,.09,.04],[.06,.25,.21]).rotation.z=-side*.23;
        part(group,'Cannon charge cell',g.ball,p.light,[side*.207,-.044,.17],[.05,.07,.13]);
      }
      part(group,'Cannon top star',g.star,gold,[0,.212,.11],[.08,.08,.022]);
    } else if (id === 'shotgun') {
      for (const x of [-.095,.095]) {
        barrel(group,dark,x,.012,.30,.075,.28);
        barrel(group,cream,x,.012,.403,.085,.078);
        barrel(group,p.light,x,.012,.449,.054,.013);
      }
      part(group,'Double barrel top bridge',g.box,p.shell,[0,.105,.285],[.28,.064,.24]);
    } else if (id === 'burst') {
      barrel(group,p.shell,0,.006,.28,.133,.23);
      for (let i=0; i<3; i++) {
        const a=i/3*Math.PI*2;
        barrel(group,dark,Math.sin(a)*.068,.006+Math.cos(a)*.068,.39,.042,.12);
        barrel(group,p.light,Math.sin(a)*.068,.006+Math.cos(a)*.068,.457,.026,.012);
      }
      part(group,'Triple pulse star sight',g.star,gold,[0,.15,.12],[.07,.07,.025]);
    } else if (id === 'ember') {
      barrel(group,dark,0,.012,.29,.105,.27);
      barrel(group,p.shell,0,.012,.40,.13,.075);
      barrel(group,p.light,0,.012,.448,.07,.02);
      for (const s of [-1,1]) {
        const fin = part(group,'Ember flame fin',g.cone,p.shell,[s*.16,.10,.15],[.055,.20,.05]);
        fin.rotation.z = -s*.35;
      }
      part(group,'Warm energy bottle',g.ball,p.light,[0,.11,-.015],[.10,.12,.10]);
    } else if (id === 'bomber') {
      barrel(group,dark,0,.005,.28,.152,.27);
      barrel(group,p.shell,0,.005,.40,.168,.075);
      barrel(group,cream,0,.005,.449,.13,.026);
      barrel(group,p.light,0,.005,.466,.078,.009);
      part(group,'Round toy bomb magazine',g.ball,p.shell,[0,-.115,.12],[.16,.13,.15]);
      part(group,'Safety star badge',g.star,gold,[.169,.025,.10],[.058,.058,.023]).rotation.y=Math.PI/2;
    } else {
      barrel(group,dark,0,.01,.30,.083,.25);
      barrel(group,cream,0,.01,.41,.10,.07);
      barrel(group,p.light,0,.01,.453,.065,.014);
    }
    return group;
  }
  function charmModel(id) {
    const group = new THREE.Group(), p=colors(id);
    group.name = `${(WEAPONS[id] || FALLBACK).name} · offhand charm`;
    part(group,'Cream wand handle',g.tube,cream,[0,0,0],[.031,.35,.031]);
    part(group,'Gold handle button',g.ball,gold,[0,-.18,0],[.044,.044,.044]);
    if (id==='frostwand') {
      part(group,'Ice wand diamond',g.crystal,p.light,[0,.28,0],[.135,.23,.10]);
      for (const s of [-1,1]) {
        part(group,'Side ice crystal',g.crystal,cream,[s*.10,.20,0],[.055,.12,.05]).rotation.z=-s*.45;
      }
    } else {
      part(group,'Moonlight folded fan',g.fan,p.light,[0,.10,.025],[.265,.29,.025]);
      for (let i=0; i<5; i++) {
        const a=-1+i*.5;
        part(group,'Gold fan rib',g.box,cream,[Math.sin(a)*.125,.10+Math.cos(a)*.125,.038],[.013,.26,.013]).rotation.z=-a;
      }
      part(group,'Moon fan star',g.star,white,[0,.33,.049],[.063,.063,.015]);
    }
    const halo = part(group,'Evolved offhand halo',g.ring,gold,[0,.26,0],[.31,.31,.31]);
    halo.visible=false; group.userData.halo=halo;
    return group;
  }

  function labelFor(view) {
    // During shader staging there is no drawn viewport: compile the identical
    // sprite program without rasterizing an unseen catalog of large labels.
    if(!labelCamera)return labels.fallback;
    const {key,headline,subtitle,color}=view.spec;
    return labels.get(key,headline,subtitle,color);
  }

  function attachRoot() { if (!root.parent) scene.add(root); }
  function detachHero() {
    heldMain?.removeFromParent(); heldOffhand?.removeFromParent(); carried.removeFromParent();
    if (originalGun) originalGun.visible=originalGunVisible;
    currentHero=originalGun=heldMain=heldOffhand=null; mainId=offhandId='';
  }
  function syncHero(game, hero) {
    if (!hero) return;
    if (currentHero!==hero) {
      detachHero(); currentHero=hero;
      originalGun=hero.getObjectByName('Chunky cyan toy rescue blaster') || null;
      originalGunVisible=originalGun?.visible ?? true;
    }
    const twoHanded=game.twoHanded==='cannon';
    const retainedMain=WEAPONS[game.loadout?.main] ? game.loadout.main : 'pulse';
    const nextMain=twoHanded?'cannon':retainedMain;
    const nextOffhand=WEAPONS[game.loadout?.offhand] ? game.loadout.offhand : 'moonfan';
    const rig=originalGun?.parent || hero.children[0] || hero;
    if (mainId!==nextMain) {
      heldMain?.removeFromParent(); heldMain=null; mainId=nextMain;
      if (originalGun) originalGun.visible=nextMain==='pulse' && originalGunVisible;
      if (nextMain!=='pulse' || !originalGun) {
        if (!heldModels.has(nextMain)) heldModels.set(nextMain,gunModel(nextMain));
        heldMain=heldModels.get(nextMain);
        heldMain.position.set(.205,.492,.350); heldMain.scale.setScalar(1.24); rig.add(heldMain);
      }
    }
    if (offhandId!==nextOffhand) {
      heldOffhand?.removeFromParent(); offhandId=nextOffhand;
      if (!charmModels.has(nextOffhand)) charmModels.set(nextOffhand,charmModel(nextOffhand));
      heldOffhand=charmModels.get(nextOffhand);
      heldOffhand.position.set(-.48,.42,.25); heldOffhand.rotation.set(-.08,-.14,.25); rig.add(heldOffhand);
    }
    heldOffhand.visible=!twoHanded;
    if(twoHanded) {
      const key=`${retainedMain}/${nextOffhand}`;
      if(carriedKey!==key) {
        carried.clear();carriedKey=key;
        const entries=[['main',retainedMain],['offhand',nextOffhand]];
        for(const [slot,id] of entries) {
          const modelKey=`${slot}:${id}`;
          if(!carriedModels.has(modelKey)) carriedModels.set(modelKey,slot==='offhand'?charmModel(id):gunModel(id));
          const model=carriedModels.get(modelKey);model.name=`Retained ${slot} · ${(WEAPONS[id]||FALLBACK).name}`;
          if(slot==='main') {model.position.set(-.35,.02,0);model.rotation.set(-1.02,0,-.35);model.scale.setScalar(.93);}
          else {model.position.set(.40,.12,0);model.rotation.set(.15,.10,-.40);model.scale.setScalar(.97);}
          carried.add(model);
        }
      }
      carried.position.set(0,.50,-.40);rig.add(carried);
    } else carried.removeFromParent();
    evolved=!!game.magic?.evolved;
    if (heldOffhand) {
      heldOffhand.userData.halo.visible=evolved;
      heldOffhand.scale.setScalar(evolved?1.16:1);
    }
    hero.userData.weaponVisualLoadout={main:retainedMain,offhand:nextOffhand,twoHanded:twoHanded?'cannon':null,evolved};
  }

  function makeDrop() {
    const group=new THREE.Group(), float=new THREE.Group();
    group.name='Hovering weapon or skill pickup'; group.add(float);
    const D=DROP_GEOMETRY, ring=part(group,'Pickup ground marker',detail.ring,white,[0,D.ringY,0],[D.ringScale,D.ringScale,D.ringScale]);
    ring.rotation.x=-Math.PI/2;
    const beacon=part(float,'Pickup glowing center',detail.crystal,white,[0,0,0],[.24,.31,.24]);
    const glyph=part(float,'Skill symbol',detail.star,white,[0,.05,.29],[.21,.21,.025]);
    const label=new THREE.Sprite(labels.fallback);
    label.name='Pickup label'; label.position.y=D.labelY; label.scale.set(D.labelWidth,D.labelHeight,1); label.visible=false; group.add(label);
    group.visible=false;
    return {group,float,ring,beacon,glyph,label,labelScale:1,labelShift:0,model:null,kind:'',key:'',id:null,phase:dropPool.length*.77};
  }
  function dropSpec(drop) {
    if (drop.kind==='weapon' && WEAPONS[drop.weaponId]) {
      const w=WEAPONS[drop.weaponId];
      return {key:`weapon:${drop.weaponId}`,name:w.name,weaponId:drop.weaponId,slot:w.slot,color:w.color,
        headline:`${w.icon} ${w.name}`,subtitle:w.slot==='offhand'?'副手魔法':w.slot==='twohand'?'雙手魔能砲':'主武器'};
    }
    const id=SKILLS[drop.upgradeId] ? drop.upgradeId : 'unknown', skill=SKILLS[id];
    return {key:`skill:${id}`,name:skill?.name || '技能強化',upgradeId:id,color:skill?.color || '#f9d593',
      headline:skill?`${skill.icon} ${skill.name}`:'✦ 技能強化',subtitle:skill?'技能強化':''};
  }
  // Keep pooling and label hit testing live before the detailed meshes arrive.
  // Bake one design per frame. Existing slots upgrade on their next sync.
  function* prepareDetails({groundWeaponParts,buildRewardDetail}) {
    const weapons=!!groundWeaponParts;
    const templates=weapons?catalogToys:rewardTemplates;
    for(const id of Object.keys(weapons?WEAPONS:SKILLS)){
      if(templates.has(id))continue;
      const template=weapons
        ?bakeToy(THREE,groundWeaponParts(THREE,id),{},g,groundMats,geometry)
        :buildRewardDetail(THREE,id,geometry);
      templates.set(id,template);
      for(const view of dropPool)if(view.itemId===id)view.spec=null;
      // All designs use the same two ground materials.
      if(weapons)yield template;
      else{
        const pair=new THREE.Group();
        template.forEach((part,i)=>pair.add(new THREE.Mesh(part,groundMats[i])));
        yield pair;
      }
    }
  }
  function configureDrop(view, drop) {
    if(view.spec && view.kind===drop.kind && view.itemId===(drop.weaponId ?? drop.upgradeId))return;
    const spec=dropSpec(drop);view.spec=spec;view.kind=drop.kind;view.itemId=drop.weaponId ?? drop.upgradeId;
    view.key=spec.key; view.group.name=`${spec.name} · ${drop.kind==='weapon'?'weapon':'skill'} pickup`;
    view.group.userData={kind:drop.kind,weaponId:drop.weaponId,upgradeId:drop.upgradeId,label:spec.name};
    // Build a detailed rigid template once per weapon, not per drop. Each live
    // slot only repoints its two mesh handles at the shared catalog buffers.
    const isWeapon=!!spec.weaponId;
    view.ring.geometry=isWeapon?detail.ring:detail.diamondRing;
    view.ring.material=isWeapon?colors(spec.weaponId).light:(skillMaterials.get(spec.upgradeId)||gold);
    const detailedWeapon=isWeapon&&catalogToys.has(spec.weaponId);
    view.beacon.visible=!detailedWeapon;view.glyph.visible=!detailedWeapon;
    if(detailedWeapon){
      const template=catalogToys.get(spec.weaponId);
      if(!view.model){view.model=template.clone();view.float.add(view.model);}
      else template.children.forEach((mesh,i)=>{view.model.children[i].geometry=mesh.geometry;});
      view.model.visible=true;
      view.model.scale.setScalar(spec.slot==='offhand'?1.45:1.5);view.model.position.set(0,0,-.10);
    }else{
      if(view.model)view.model.visible=false;
      if(rewardTemplates.has(spec.upgradeId)){
        const halves=rewardTemplates.get(spec.upgradeId);
        [view.beacon,view.glyph].forEach((mesh,i)=>{
          mesh.geometry=halves[i];mesh.material=groundMats[i];
          mesh.position.set(0,0,0);mesh.scale.setScalar(1);mesh.quaternion.identity();
        });
      }else{
        view.beacon.geometry=detail.crystal;view.beacon.material=gold;view.beacon.scale.set(.24,.31,.24);
        view.glyph.geometry=detail.star;view.glyph.material=white;
        view.glyph.position.set(0,.05,.29);view.glyph.scale.set(.21,.21,.025);view.glyph.quaternion.identity();
      }
    }
  }
  function syncDrops(game) {
    const entities=(game.drops || []).slice(0,MAX_DROPS), live=new Set(entities.map(drop=>drop.id));
    for (const [id,view] of drops) if (!live.has(id)) {
      view.group.removeFromParent(); view.group.visible=false; view.label.visible=false; view.label.material=labels.fallback; view.id=null; drops.delete(id);
    }
    for (const drop of entities) {
      let view=drops.get(drop.id);
      if (!view) {
        view=dropPool.find(item=>item.id===null);
        if (!view) { view=makeDrop(); dropPool.push(view); }
        view.id=drop.id; drops.set(drop.id,view); root.add(view.group); view.group.visible=true; view.label.visible=false;
      }
      configureDrop(view,drop);
      view.group.position.set(drop.x,0,drop.z);
      view.group.visible=drop.life===undefined || drop.life>2 || Math.sin(now*13)>.0;
    }
    chooseLabels(entities,game.player || {x:0,z:0});
  }
  const labelPoint=new THREE.Vector3(),labelRight=new THREE.Vector3(),labelUp=new THREE.Vector3(),shownRects=[];
  // The label's screen rectangle in NDC units with x scaled by the aspect, or
  // null when its centre is off screen or behind the camera.
  function labelRect(drop,camera,aspect,box=dropLabelBox()) {
    const D=DROP_GEOMETRY,project=(sx,sy)=>labelPoint.set(drop.x,D.labelY,drop.z)
      .addScaledVector(labelRight,box.x+sx*box.halfWidth).addScaledVector(labelUp,box.y+sy*box.halfHeight).project(camera);
    const c=project(0,0);
    if(!(c.z>-1&&c.z<1)||Math.abs(c.x)>1||Math.abs(c.y)>1) return null;
    let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
    for(const [sx,sy] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
      const q=project(sx,sy);left=Math.min(left,q.x*aspect);right=Math.max(right,q.x*aspect);bottom=Math.min(bottom,q.y);top=Math.max(top,q.y);
    }
    return {left,right,bottom,top};
  }
  // The scale that brings this drop's label up to minHeight on screen. Each drop
  // gets its own: perspective draws the far side of the arena smaller. Without a
  // viewport height (first frame, Node tests) labels keep their world size.
  function labelScale(drop,camera) {
    const r=labelViewHeight?labelRect(drop,camera,1):null;
    return r?Math.max(1,LABEL_POLICY.minHeight/((r.top-r.bottom)/2*labelViewHeight)):1;
  }
  // The hero's upright box in the same units as labelRect.
  function heroRect(p,camera,aspect) {
    const L=LABEL_POLICY,r={left:Infinity,right:-Infinity,bottom:Infinity,top:-Infinity};
    for(const [side,y] of [[-1,0],[1,0],[1,L.heroHeight],[-1,L.heroHeight]]) {
      const q=labelPoint.set(p.x,y,p.z).addScaledVector(labelRight,side*L.heroHalfWidth).project(camera);
      r.left=Math.min(r.left,q.x*aspect);r.right=Math.max(r.right,q.x*aspect);r.bottom=Math.min(r.bottom,q.y);r.top=Math.max(r.top,q.y);
    }
    return r;
  }
  // How far label r must slide to clear the hero: 0 when it is clear by `release`,
  // null when it cannot. The side is the one r already leans to, so a label never
  // crosses the hero, and a label near the hero's side eases to 0 rather than jumping.
  function heroSlide(r,hero,gap,release,reach) {
    if(r.left>=hero.right+release||r.right<=hero.left-release||r.bottom>=hero.top+release||r.top<=hero.bottom-release) return 0;
    const slide=(r.left+r.right)/2<(hero.left+hero.right)/2?Math.min(0,hero.left-gap-r.right):Math.max(0,hero.right+gap-r.left);
    return Math.abs(slide)<=(r.right-r.left)/2*reach?slide:null;
  }
  function placeLabel(view,scale=1,shift=0) {
    const box=dropLabelBox(scale,shift),width=box.halfWidth*2,height=box.halfHeight*2;
    view.label.scale.set(width,height,1);view.label.center.set(.5-box.x/width,.5-box.y/height);
    view.labelScale=scale;view.labelShift=shift;
  }
  function chooseLabels(entities,p) {
    const camera=labelCamera,candidates=[];
    for(const drop of entities) {
      const view=drops.get(drop.id),d=Math.hypot(drop.x-p.x,drop.z-p.z),was=view.label.visible;
      view.label.visible=false;view.label.material=labels.fallback;
      if(!view.group.visible||d>=DROP_GEOMETRY.labelDistance||(camera&&d<LABEL_POLICY.heroClear)) continue;
      candidates.push({drop,view,was,rank:d-(was?LABEL_POLICY.keep:0)});
    }
    // Without a camera (first frame, Node tests) the V11 distance rule applies alone.
    if(!camera) {for(const c of candidates) {c.view.label.visible=true;placeLabel(c.view);}return;}
    candidates.sort((a,b)=>a.rank-b.rank||a.drop.id-b.drop.id);
    const aspect=camera.isPerspectiveCamera?camera.aspect:(camera.right-camera.left)/(camera.top-camera.bottom||1);
    const L=LABEL_POLICY,budget=labelViewHeight>0&&labelViewHeight<L.shortHeight?L.short:aspect<1?L.portrait:L.landscape,gap=L.gap;
    camera.updateMatrixWorld();labelRight.setFromMatrixColumn(camera.matrixWorld,0).normalize();labelUp.setFromMatrixColumn(camera.matrixWorld,1).normalize();
    shownRects.length=0;
    const hero=heroRect(p,camera,aspect);
    for(const c of candidates) {
      if(shownRects.length>=budget) break;
      const scale=labelScale(c.drop,camera),box=dropLabelBox(scale),r=labelRect(c.drop,camera,aspect,box);if(!r) continue;
      const slide=heroSlide(r,hero,gap,c.was&&c.view.labelShift?L.slideRelease:gap,c.was?1+L.slideKeep:1);if(slide===null) continue;
      const toWorld=box.halfWidth*2/(r.right-r.left);r.left+=slide;r.right+=slide;
      if(shownRects.some(o=>r.left<o.right+gap&&r.right>o.left-gap&&r.bottom<o.top+gap&&r.top>o.bottom-gap)) continue;
      shownRects.push(r);c.view.label.visible=true;c.view.label.material=labelFor(c.view);placeLabel(c.view,scale,slide*toWorld);
    }
  }

  const timerVertex=`varying vec2 vUv;
    void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`;
  const timerFragment=`uniform float fraction;uniform float pulse;varying vec2 vUv;
    void main(){vec2 p=(vUv-.5)*2.0;float d=length(p);if(d>.99||d<.82)discard;
      float a=mod(atan(p.x,p.y)+6.2831853,6.2831853)/6.2831853;
      float bright=step(a,fraction);vec3 color=mix(vec3(.38,.12,.08),vec3(1.0,.68,.26),bright);
      gl_FragColor=vec4(color,(.18+.72*bright)*pulse);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  function makeBomb() {
    const group=new THREE.Group(); group.name='Toy bomb with countdown and safe-distance ring';
    const warning=part(group,'Explosion radius warning',g.ring,colors('bomber').light,[0,.075,0],[1,1,1]);
    warning.rotation.x=-Math.PI/2;
    const body=part(group,'Round planted toy bomb',g.ball,colors('bomber').shell,[0,.22,0],[.21,.21,.21]);
    part(group,'Cream toy bomb cap',g.tube,cream,[0,.445,0],[.062,.085,.062]);
    const fuse=part(group,'Glowing countdown fuse',g.star,gold,[.04,.53,.02],[.074,.074,.074]);
    const timerMat=material(new THREE.ShaderMaterial({uniforms:{fraction:{value:1},pulse:{value:1}},vertexShader:timerVertex,fragmentShader:timerFragment,transparent:true,depthWrite:false,side:THREE.DoubleSide}));
    const timer=part(group,'Shrinking fuse timer',g.plane,timerMat,[0,.082,0],[.67,.67,.67]);
    timer.rotation.x=-Math.PI/2;
    return {group,warning,body,fuse,timer,id:null,maxLife:0};
  }
  function syncBombs(game) {
    const entities=(game.bombs || []).slice(0,MAX_BOMBS), live=new Set(entities.map(bomb=>bomb.id));
    for(const [id,view] of bombs) if(!live.has(id)) {view.group.removeFromParent();view.id=null;bombs.delete(id);}
    for(const bomb of entities) {
      let view=bombs.get(bomb.id);
      if(!view) {
        view=bombPool.find(item=>item.id===null);
        if(!view) {view=makeBomb();bombPool.push(view);}
        view.id=bomb.id;view.maxLife=Math.max(.01,bomb.totalLife || bomb.fuse || bomb.life || 1);
        bombs.set(bomb.id,view);root.add(view.group);
      }
      view.group.position.set(bomb.x,0,bomb.z);
      const radius=Math.max(.2,bomb.radius || 1.8); view.warning.scale.setScalar(radius);
      const fraction=clamp((bomb.life || 0)/view.maxLife,0,1);
      const imminent=fraction<BOMB_VISUAL.imminent;
      // Swap, never recolour: the normal ring shares the bomber palette with the gun model.
      view.warning.material=imminent?bombImminent:colors('bomber').light;
      view.timer.material.uniforms.fraction.value=fraction;
      view.timer.material.uniforms.pulse.value=.72+Math.sin(now*(imminent?25:10))*.28;
      view.group.userData.remaining=bomb.life;view.group.userData.radius=radius;view.group.userData.imminent=imminent;
    }
  }

  const effectVertex=`attribute float fanAngle;attribute float fanRadius;
    uniform float halfAngle;varying vec2 vFan;
    void main(){vFan=vec2(fanAngle,fanRadius);float a=fanAngle*halfAngle;
      vec3 p=vec3(sin(a)*fanRadius,0.0,cos(a)*fanRadius);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);}`;
  const effectFragment=`uniform vec3 tint;uniform float opacity;uniform float progress;
    uniform float evolved;uniform float kind;varying vec2 vFan;
    void main(){float r=vFan.y;float a=abs(vFan.x);
      float edge=smoothstep(.88,.97,r)*(1.0-smoothstep(.985,1.0,r));
      float side=smoothstep(.97,.995,a)*(1.0-smoothstep(.995,1.0,a));
      float wave=pow(max(0.0,1.0-abs(r-progress)*7.0),2.0);
      float rays=pow(max(0.0,cos(vFan.x*31.415926)),18.0)*r;
      float energy=(.11+.16*(1.0-r)+edge*.58+wave*.3+side*.32+rays*.14);
      if(kind>0.5)energy=edge*.8+wave*.42+(1.0-r)*.08;
      vec3 color=mix(tint,vec3(1.0,.98,.84),clamp(edge*.5+evolved*.42,0.0,.85));
      float fade=(1.0-smoothstep(.94,1.0,r));
      gl_FragColor=vec4(color,energy*opacity*(1.0+evolved*.5)*fade);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  function makeEffect() {
    const group=new THREE.Group();group.name='Pooled rescue magic effect';
    const mat=material(new THREE.ShaderMaterial({
      uniforms:{tint:{value:new THREE.Color()},opacity:{value:0},progress:{value:0},halfAngle:{value:1},evolved:{value:0},kind:{value:0}},
      vertexShader:effectVertex,fragmentShader:effectFragment,transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,
    }));
    const fan=part(group,'Fan-shaped magic sweep',g.effect,mat,[0,.09,0],[1,1,1]);fan.frustumCulled=false;fan.renderOrder=3;
    const flashMat=material(new THREE.MeshBasicMaterial({color:'#ffe5a5',transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending}));
    const flash=part(group,'Soft rescue flash',g.ball,flashMat,[0,.25,0],[.3,.3,.3]);
    return {group,fan,flash,life:0,maxLife:1,radius:1,kind:'magic'};
  }
  function spawnEffect(event) {
    let effect=effectPool.find(item=>item.life<=0);
    if(!effect && effectPool.length<MAX_EFFECTS) {effect=makeEffect();effectPool.push(effect);}
    if(!effect) {effect=effectPool[effectCursor%MAX_EFFECTS];effectCursor++;}
    const isMagic=event.kind==='magic', isBurn=event.kind==='burn', upgrade=isMagic && !!event.evolved;
    effect.kind=event.kind;effect.maxLife=isMagic?(upgrade?.83:.60):isBurn?.38:.58;effect.life=effect.maxLife;
    effect.radius=Math.max(.2,event.radius || (isMagic?(upgrade?8:5.6):isBurn?.52:2));
    effect.group.position.set(event.x || 0,0,event.z || 0);effect.group.rotation.y=isMagic?(event.angle || 0):0;
    effect.group.name=upgrade?'Evolved radiant magic fan':isMagic?'Moonlight magic fan':isBurn?'Warm lingering ember':'Toy bomb rescue bloom';
    const uniforms=effect.fan.material.uniforms;
    uniforms.tint.value.copy(colors(isMagic?(event.weaponId || offhandId || 'moonfan'):(event.weaponId || (event.kind==='burn'?'ember':'bomber'))).color);
    uniforms.halfAngle.value=isMagic?clamp(event.halfAngle || (upgrade?1.82:1.13),.1,Math.PI):Math.PI;
    uniforms.evolved.value=upgrade?1:0;uniforms.kind.value=isMagic?0:1;
    effect.flash.material.color.copy(uniforms.tint.value);effect.flash.visible=!isMagic;
    root.add(effect.group);attachRoot();animateEffect(effect,0);
  }
  function animateEffect(effect, dt) {
    effect.life=Math.max(0,effect.life-dt);
    if(effect.life<=0) {effect.group.removeFromParent();return;}
    const progress=1-effect.life/effect.maxLife;
    // Almost the complete hit area appears immediately, then its rim blooms.
    const expansion=effect.kind==='magic'?.89+Math.min(1,progress*5)*.11:.40+progress*.60;
    effect.fan.scale.set(effect.radius*expansion,1,effect.radius*expansion);
    const uniforms=effect.fan.material.uniforms;
    uniforms.opacity.value=Math.pow(1-progress,.65);uniforms.progress.value=.15+progress*.85;
    effect.flash.scale.setScalar(effect.kind==='burn'?.13+progress*.20:.18+progress*effect.radius*.35);
    effect.flash.material.opacity=(1-progress)*.30;
  }

  const bulletLook = {
    pulse:{geometry:g.ball,core:[.048,.048,.25],glow:[.11,.11,.34]},
    shotgun:{geometry:g.pellet,core:[.085,.085,.10],glow:[.14,.14,.17]},
    burst:{geometry:g.box,core:[.065,.065,.49],glow:[.14,.14,.60]},
    ember:{geometry:projectileCone,core:[.10,.10,.36],glow:[.15,.15,.40]},
    bomber:{geometry:g.ball,core:[.135,.135,.135],glow:[.21,.21,.21]},
    cannon:{geometry:g.crystal,core:[.20,.20,.35],glow:[.32,.32,.49]},
    moonfan:{geometry:g.star,core:[.13,.13,.12],glow:[.20,.20,.20]},
    frostwand:{geometry:g.crystal,core:[.09,.09,.27],glow:[.15,.15,.35]},
  };
  function styleBullet(mesh, bullet) {
    if(!mesh) return;
    const id=bulletLook[bullet?.weaponId] ? bullet.weaponId : 'pulse';
    if(bulletStyles.get(mesh)===id) return;
    const look=bulletLook[id],p=colors(id),parts=[];
    if(mesh.isMesh) parts.push(mesh);
    else mesh.traverse(child=>{if(child.isMesh)parts.push(child);});
    parts.forEach((child,index)=>{
      const glow=parts.length>1 && index===0;
      child.geometry=glow?g.ball:look.geometry;
      // Do not recolor the V3 shared projectile materials: replace them with
      // immutable catalog materials so other live/pool bullets stay unchanged.
      child.material=glow?p.glow:p.light;
      child.scale.set(...(glow?look.glow:look.core));child.rotation.set(0,0,0);
    });
    bulletStyles.set(mesh,id);mesh.userData.weaponId=id;
  }
  // Persistent damage-over-time cues use two instanced batches, capped at
  // twelve nearby enemies. They do not add a particle object every tick.
  const burnDummy=new THREE.Object3D();
  const burnFlames=new THREE.InstancedMesh(g.cone,colors('ember').light,MAX_BURNING);
  const burnCores=new THREE.InstancedMesh(g.ball,gold,MAX_BURNING);
  burnFlames.name='Persistent warm flame status';burnCores.name='Persistent warm ember cores';
  for(const batch of [burnFlames,burnCores]) {batch.count=0;batch.frustumCulled=false;batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);}
  let lastBurnKey='';
  function syncBurn(game) {
    const player=game.player || {x:0,z:0}, active=[];
    for(const enemy of game.enemies || []) {
      if(enemy.burn>0 && Math.hypot(enemy.x-player.x,enemy.z-player.z)<=11) active.push(enemy);
      if(active.length>=MAX_BURNING)break;
    }
    const key=`${active.length?now:0}/${active.map(enemy=>`${enemy.id}:${enemy.x}:${enemy.z}`).join('|')}`;
    if(key===lastBurnKey)return;
    lastBurnKey=key;burnFlames.count=burnCores.count=0;
    for(const enemy of active) {
      const index=burnFlames.count;
      const flicker=Math.sin(now*17+index*2.3),angle=now*1.7+index;
      burnDummy.position.set(enemy.x+Math.sin(angle)*.27,.47+flicker*.035,enemy.z+Math.cos(angle)*.27);
      burnDummy.rotation.set(0,0,Math.sin(now*7+index)*.12);
      burnDummy.scale.set(.088,.26+flicker*.05,.088);burnDummy.updateMatrix();burnFlames.setMatrixAt(index,burnDummy.matrix);
      burnDummy.position.y-=.075;burnDummy.scale.set(.060,.095,.060);burnDummy.updateMatrix();burnCores.setMatrixAt(index,burnDummy.matrix);
      burnFlames.count++;burnCores.count++;
    }
    for(const batch of [burnFlames,burnCores]) {
      if(batch.count) {
        if(!batch.parent)root.add(batch);
        batch.instanceMatrix.clearUpdateRanges();batch.instanceMatrix.addUpdateRange(0,batch.count*16);batch.instanceMatrix.needsUpdate=true;
      } else batch.removeFromParent();
    }
  }
  function sync(game, hero) {
    if(!game) return;
    attachRoot();syncHero(game,hero);syncDrops(game);syncBombs(game);syncBurn(game);
  }
  function update(dt, events=[], game=null, camera=null, viewHeight=0) {
    const step=Number.isFinite(dt)?Math.max(0,dt):0;now+=step;
    if(camera) labelCamera=camera;
    if(viewHeight>0) labelViewHeight=viewHeight;
    // World state is reconciled once by sync(); update only advances visuals.
    for(const effect of effectPool) if(effect.life>0) animateEffect(effect,step);
    for(const event of events || []) if(event.kind==='magic'||event.kind==='explosion'||event.kind==='burn') spawnEffect(event);
    for(const view of drops.values()) {
      view.float.position.y=DROP_GEOMETRY.floatY+Math.sin(now*2.7+view.phase)*DROP_GEOMETRY.floatBob;
      view.ring.rotation.z=now*.22+view.phase;
      if(view.glyph.visible && SKILLS[view.spec?.upgradeId]){
        // Keep both halves of a rigid reward together. Present its main face to
        // the game camera but rock it slightly so rims, straps and folds read.
        if(camera)view.float.quaternion.copy(camera.quaternion);else view.float.quaternion.identity();
        view.float.rotateY(.26*Math.sin(now*.72+view.phase));
      }else{
        view.float.rotation.set(0,now*.72+view.phase,0);
        if(camera && view.glyph.visible)view.glyph.quaternion.copy(view.float.quaternion).invert().multiply(camera.quaternion);
      }
    }
    for(const view of bombs.values()) {view.fuse.rotation.z=now*3.5;view.body.scale.setScalar(.21+Math.sin(now*12)*.011);}
    if(heldOffhand) {
      heldOffhand.rotation.z=.25+Math.sin(now*3)*.045;
      heldOffhand.userData.halo.rotation.z=now*.55;
    }
  }
  function clear() {
    detachHero();drops.clear();bombs.clear();
    for(const view of dropPool) {view.id=null;view.group.removeFromParent();view.group.visible=false;view.label.visible=false;view.label.material=labels.fallback;}
    for(const view of bombPool) {view.id=null;view.group.removeFromParent();}
    for(const effect of effectPool) {effect.life=0;effect.group.removeFromParent();}
    root.removeFromParent();root.clear();burnFlames.count=burnCores.count=0;lastBurnKey='';now=0;effectCursor=0;labelCamera=null;labelViewHeight=0;
    // Reusable pools retain a bounded cache. Repeated game resets never grow
    // GPU resources, and no world object or former hero is retained in scene.
  }
  // Read-only view for tap hit-testing: the drops visible in the last drawn
  // frame, whether each label was shown, and its scale and shift when they differ
  // from the defaults. An expiring drop in the dark beat of its blink is not on
  // screen, so it is left out until it shows again.
  function drawnDrops() {
    const out=new Map();if(!root.parent) return out;
    for(const [id,view] of drops) if(view.group.visible) {
      const entry={labelVisible:view.label.visible};
      if(entry.labelVisible&&view.labelScale!==1) entry.labelScale=view.labelScale;
      if(entry.labelVisible&&view.labelShift) entry.labelShift=view.labelShift;
      out.set(id,entry);
    }
    return out;
  }
  return {sync,update,styleBullet,clear,drawnDrops,prepareDetails,
    get stats(){return {drops:drops.size,bombs:bombs.size,burning:burnFlames.count,effects:effectPool.filter(item=>item.life>0).length,dropPool:dropPool.length,bombPool:bombPool.length,effectPool:effectPool.length,geometries:geometries.size,materials:materials.size+labels.size,textures:2+labels.size};},
  };
}
