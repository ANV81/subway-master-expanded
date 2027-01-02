'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const model=require('../drive3d/route.js');
const read=name=>fs.readFileSync(path.join(__dirname,'../drive3d',name),'utf8');
const capture={draws:[],deleted:0,uploads:0},els=new Map(),events={},messages=[];
const gl=new Proxy({
    getShaderParameter:()=>true,getProgramParameter:()=>true,getAttribLocation:(p,n)=>['aPos','aColor','aNormal','aMat','aUV','aSky'].indexOf(n),
    getUniformLocation:(p,n)=>n,createBuffer:()=>({}),bindBuffer:(t,b)=>capture.bound=b,
    bufferData:(target,data)=>{assert(data.every(Number.isFinite),'finite mesh');capture.bound.data=data;capture.uploads++},
    deleteBuffer:()=>capture.deleted++,
    uniformMatrix4fv:(n,t,v)=>assert(v.every(Number.isFinite),'finite matrix'),uniform3fv:(n,v)=>assert(v.every(Number.isFinite),'finite vector'),
    drawArrays:(t,st,count)=>{assert(capture.bound.data&&count>0);capture.draws.push(count)},clear:()=>{capture.draws=[]},
    getParameter:()=>4096
},{get:(o,k)=>k in o?o[k]:typeof k==='string'&&k.toUpperCase()===k?1:()=>{}});
const ctx2=new Proxy({}, {get:(o,k)=>o[k]??(()=>{})});
function elem(id){
    if(els.has(id))return els.get(id);
    let el={id,value:'',style:{setProperty(){}},classList:{toggle(){}},children:[],clientWidth:1100,clientHeight:600,width:360,height:168,hidden:false,
        attributes:{},listeners:{},setAttribute(k,v){this.attributes[k]=String(v)},removeAttribute(k){delete this.attributes[k]},addEventListener(k,v){this.listeners[k]=v},
        replaceChildren(...c){this.children=c},appendChild(e){this.children.push(e)},insertBefore(e){this.children.push(e)},getContext(t){return t==='2d'?ctx2:gl},
        getBoundingClientRect(){return {top:0,height:160}},setPointerCapture(){},hasPointerCapture(){return true},releasePointerCapture(){},focus(){}};
    els.set(id,el);return el;
}
elem('notches').children=Array.from({length:7},(_,i)=>({...elem('n'+i),dataset:{notch:String(i-3)}}));
elem('cockpit').setAttribute('inert','');
const parent={postMessage:(data,origin)=>messages.push({data,origin})};
let created=0;
const sandbox={console,document:{getElementById:elem,documentElement:{style:{setProperty(){}}},body:elem('body'),createElement:t=>({...elem('created'+created++),tagName:t})},
    window:{parent,location:{origin:'http://localhost:8001'},addEventListener(k,v){events[k]=v}},
    performance:{now:()=>0},devicePixelRatio:1,requestAnimationFrame(){},Option:class{constructor(text,value){this.text=text;this.value=value}},Math,Error,Float32Array,Uint8Array};
vm.createContext(sandbox);
vm.runInContext(read('station-structures.js'),sandbox);
vm.runInContext(read('../js/track-standard.js'),sandbox);
vm.runInContext(read('../js/drive-fleet.js'),sandbox);
vm.runInContext(read('../js/terrain-transitions.js'),sandbox);
vm.runInContext(read('fleet-models.js'),sandbox);
vm.runInContext(read('route.js'),sandbox);
vm.runInContext(read('operations.js'),sandbox);
vm.runInContext(read('sound.js'),sandbox);
vm.runInContext(read('engine.js'),sandbox);
const run=code=>vm.runInContext(code,sandbox);
const fixture={
    version:1,service:{id:88,name:'Custom express',bullet:'CX',color:'#733aa1',textColor:'#ffffff',diamond:true,category:'subway',closed:false,reverse:false},
    path:[[40.75,-73.98],[40.7509,-73.9798],[40.752,-73.9795],[40.753,-73.979],[40.754,-73.979],[40.7545,-73.977],[40.756,-73.975]],
    stops:[{id:0,name:'Riverside',pointIndex:0,lat:40.75,lng:-73.98},{id:1,name:'Middle',pointIndex:3,lat:40.753,lng:-73.979},{id:2,name:'Terminus <test>',pointIndex:6,lat:40.756,lng:-73.975}]
};
const send=(origin,source,snapshot=fixture)=>events.message({origin,source,data:{type:'bns-drive3d-load',snapshot}});
send('https://wrong.example',parent);send('http://localhost:8001',{});
assert.equal(run('started'),false);
send('http://localhost:8001',parent);
assert.equal(elem('error').hidden,true,elem('error').textContent);
assert.equal(messages.at(-1).data.type,'bns-drive3d-ready');
assert.equal(messages.length,1);send('http://localhost:8001',parent);assert.equal(messages.length,1);
assert.equal(elem('selected-service').textContent,'Custom express · Forward');
assert.equal(elem('start').children.length,2);assert(!('inert' in elem('cockpit').attributes));
assert.equal(run('route.diamond'),true);
assert.equal(run('route.stops.length'),3);
sandbox.fixture=fixture; sandbox.departureFixture={...fixture,departureIndex:1};
run('configureRoute(departureFixture);buildSignAtlas();buildScene();updateUI()');
assert.equal(run('state.startIndex'),1);assert.equal(run('state.target'),2);
assert.equal(elem('start').value,'1');
assert.equal(elem('next-monitor').textContent,'Terminus <test>');
run('configureRoute(fixture);buildSignAtlas();buildScene()');
assert(run('chunkCache.size>0 && chunkCache.size<=MAX_SCENE_CHUNKS'));
for(const c of ['nose','side','external','orbit','cab','front']){
    run('cameraMode("'+c+'");render()');
    assert(capture.draws.length>1,'render '+c);
}
const lever=elem('lever'),event=y=>({button:0,pointerId:5,clientY:y,preventDefault(){}});
lever.listeners.pointerdown(event(80));lever.listeners.pointermove(event(11));assert.equal(run('state.notch'),3);
lever.listeners.pointermove(event(149));assert.equal(run('state.notch'),-3);
lever.listeners.pointermove(event(80));lever.listeners.pointerup(event(80));assert.equal(lever.attributes['aria-valuenow'],'0');
run('state.s=stopD[1];state.speed=0;handleDoors();state.doorAnim=1;cameraMode("side");render();setNotch(3)');
assert(run('state.doors&&state.notch===0'));
run('handleDoors();setNotch(3)');assert.equal(run('state.notch'),0);
run('state.doorAnim=0;setNotch(3)');assert.equal(run('state.notch'),3);
assert(read('index.html').includes('<option value="open_cut">Open cut</option>'));
for (const terrain of ['tunnel','elevated','surface','open_cut','auto']){
    const before=capture.deleted, live=run('JSON.stringify([state.s,state.speed,state.target,stopD])');elem('terrain').value=terrain;elem('terrain').onchange();
    assert.equal(run('JSON.stringify([state.s,state.speed,state.target,stopD])'),live,'Scenery mode must not restart the drive');
    assert(capture.deleted>before);
    assert(run('chunkCache.size<=MAX_SCENE_CHUNKS'));
    assert.equal(run('route.terrain'),terrain);
    if(terrain==='open_cut'){
        assert(run("sceneProfile(state.s).kind==='cut'&&sceneDay(state.s)===1&&elevation(state.s)===-4.5&&BNSDriveRoute.surfaceMode(route,state.s)"));
        assert.match(elem('env').textContent,/Open cut/);
    }
}
// Enable mixed traffic and force a stationary leading train in the next
// block. The player must not pass its red signal even with power held.
run('resetState(0); let boundary=ops.spacing; lead={active:true,s:boundary+route.trainLength+9,speed:0,accel:0,doors:true,doorAnim:1,dwell:1000,target:1,finishing:false};state.s=boundary-30;state.speed=8;setNotch(3)');
assert.equal(run('BNSDriveOps.nextSignal(ops,state.s,lead).aspect'),'stop');
run('for(let i=0;i<1600;i++)update(.025);updateUI();render()');
assert(run('state.s<boundary && state.speed===0 && state.protected'));
assert.equal(elem('signal-aspect').attributes['data-aspect'],'stop');
assert.equal(elem('limit').textContent.endsWith(' MPH'),true);
run('lead.active=false;let beforeClear=state.s;for(let i=0;i<450;i++)update(.025)');
assert(run('state.s>beforeClear+15 && !state.protected'));
run('resetState(0)');
assert(run('!!lead && lead.active'),'lead generated for normal route');
elem('traffic').onclick();assert(run('!trafficEnabled && !lead'));
elem('traffic').onclick();assert(run('trafficEnabled && !!lead'));
for(const start of [0,1]){
    run('resetState('+start+');state.auto=true;for(let i=0;i<50000&&!state.ended;i++)update(.025);updateUI()');
    assert(run('state.ended && state.missed===0 && state.accuracy<8 && state.message[0]==="Run complete"'));
    assert.equal(run('state.served'),2-start);
}
run('resetState(0);setNotch(3);for(let i=0;i<400;i++)update(.025)');
assert(run('state.speed>4'));run('setEmergency();for(let i=0;i<1000;i++)update(.025)');
assert(run('state.speed===0'));run('setNotch(3)');assert(run('state.emergency&&state.notch===-3'));
run('setEmergency();setNotch(3)');assert(run('!state.emergency&&state.notch===3'));
// Repeated stations in a long closed loop retain distinct visit distances.
const long={version:1,service:{...fixture.service,closed:true,category:'airtrain',name:'Custom airport loop'},path:[[40.75,-73.98],[40.76,-73.98],[40.8,-73.97],[40.84,-73.95],[40.82,-73.91],[40.75,-73.98]],stops:[]};
long.stops=long.path.map((p,i)=>({id:i===5?0:i,name:i===0||i===5?'Hub':'Station '+i,pointIndex:i,lat:p[0],lng:p[1]}));
const route=model.build(long);assert(route.total>18000);assert.equal(route.carCount,2);assert.equal(model.elevation(route,0),9);
assert(route.stopD.at(-1)>route.stopD[0]&&route.stops[0].id===route.stops.at(-1).id);
for(let i=0;i<long.stops.length-1;i++){
 const snap=model.rotateSnapshot(long,i),rot=model.build(snap);
 assert.equal(rot.stops[0].id,long.stops[i].id);assert.equal(rot.stops.at(-1).id,long.stops[i].id);
 assert.equal(rot.stops.length,long.stops.length);
}
sandbox.long=long;
run('configureRoute(long);buildSignAtlas();buildScene();cameraMode("orbit");render()');
elem('start').value='2';elem('start').onchange();
assert.equal(run('route.stops[0].id'),2);
assert.equal(run('route.stops.at(-1).id'),2);
assert.equal(run('state.startIndex'),0);
elem('start').value='0';elem('start').onchange();
assert(run('chunkCache.size<=MAX_SCENE_CHUNKS'));
for (const i of [1,2,3,4]){
    let deleted=capture.deleted;run('state.s=stopD['+i+'];render()');
    assert(capture.deleted>deleted,'scenery eviction after distant move');
    assert(run('chunkCache.size<=MAX_SCENE_CHUNKS'));
}
assert.throws(()=>model.build({...fixture,stops:[fixture.stops[1],fixture.stops[2]]}),/terminal geometry/);
assert.throws(()=>model.build({...fixture,path:[[40.75,-73.98],[40.75,-73.98]]}),/usable track length/);
assert.equal(model.build({...fixture,service:{...fixture.service,name:'SIRR',category:'light_rail'}}).carCount,4);
// Render all distinct scenery types from the shipped A service. The
// network test separately verifies its actual cubic-sampled route.
const starter=require('../game-starters/game-start-2027.json');
const a=starter.lines.find(l=>l.name==='A'),byId=new Map(starter.stations.map(st=>[st.id,st]));
const locations=a.draw_map.map((id,pointIndex)=>({...byId.get(id),pointIndex}));
sandbox.aSnapshot={version:1,service:{name:'A',bullet:'A',category:'subway',color:'#2850ad'},
    path:locations.map(st=>[st.lat,st.lng]),
    stops:locations.filter(st=>a.stations.includes(st.id)),
    landmarks:locations.filter(st=>!a.stations.includes(st.id)),terminalEnds:{start:true,end:true}};
run('configureRoute(aSnapshot);buildSignAtlas();cameraMode("front");');
assert.equal(run('route.landmarks.length'),22);
assert(run('signAtlas.indices.has(atlasKey(route.landmarks[0]))'));
for(const [position,kind,layout] of [
    ['route.stops[2].s','coastal','double'],
    ['(route.waterZones[1].lo+route.waterZones[1].hi)/2','water','double'],
    ['route.stops.find(s=>s.structureId==="H01").s-150','open','double'],
    ['route.stops.find(s=>s.structureId==="A60").s','queens','three'],
    ['route.landmarks.find(s=>s.name==="Shepherd Av").s','tunnel','four'],
    ['route.landmarks.find(s=>s.name==="Shepherd Av").s-220','tunnel','four'],
    ['route.landmarks.find(s=>s.name==="155 St").s','tunnel','lower-express'],
    ['route.stops.find(s=>s.structureId==="A09").s','tunnel','outside-express'],
    ['route.landmarks.find(s=>s.name==="72 St").s','tunnel','stacked']
]){
    run('state.s='+position+';state.target=BNSDriveRoute.upperStop(route,state.s);lead=null;buildScene();render();updateUI()');
    assert.equal(run('sceneProfile(state.s).kind'),kind);
    assert.equal(run('sceneProfile(state.s).layout'),layout);
    assert(run('chunkCache.size>0&&chunkCache.size<=MAX_SCENE_CHUNKS'));
    assert(capture.draws.length>1);
    if(kind==='water')assert(run('Array.from(chunkCache.values()).some(ch=>{let a=ch.buffer.data;for(let i=9;i<a.length;i+=STRIDE)if(a[i]===15)return true;return false})'));
}
// Explicit open-cut scenery preserves the existing multi-track cross-section.
const aPosition=run('state.s');
run('state.s=route.landmarks.find(s=>s.name==="Shepherd Av").s;state.target=BNSDriveRoute.upperStop(route,state.s)');
elem('terrain').value='open_cut';elem('terrain').onchange();
assert(run("sceneProfile(state.s).kind==='cut'&&sceneProfile(state.s).layout==='four'&&sceneDay(state.s)===1"));
elem('terrain').value='auto';elem('terrain').onchange();
run('state.s='+aPosition+';state.target=BNSDriveRoute.upperStop(route,state.s)');
run('state.speed=0;handleDoors()');
assert.equal(run('state.doors'),false,'Cannot board at passed local station');
run('updateUI()');
assert.equal(elem('status-title').textContent,'Not at a platform');
// Rail segments sample both ends of the curved turnouts. No dropped
// transition segment at a chunk boundary; main track is never displaced.
const join=run('route.trackJunctions.find(j=>j.from.layout==="four"&&j.to.layout==="lower-express")');
assert(join);
for(let s=join.lo-4;s<join.hi+4;s+=4){
    assert(run('railPieces('+s+','+(s+4)+').some(r=>r.id==="main"&&r.from.x===0&&r.to.x===0)'));
}
run('state.s=route.total;state.target=route.stops.length-1;lead=null;buildScene();render()');
assert(run('route.terminalEnds.end&&route.trackEnd===route.total+26'));
assert(run('railPieces(route.trackEnd-4,route.trackEnd).length>0'));
// Render a real SIR open-cut station, including the daylight and the
// lower rail bed, and test an NLR one-way segment plus dual-track stem.
function snapshotFor(save,name,extra={}){
    const line=save.lines.find(l=>l.name===name),by=new Map(save.stations.map(st=>[st.id,st]));
    const locations=line.draw_map.map((id,pointIndex)=>({...by.get(id),pointIndex}));
    return {version:1,service:{name,bullet:line.html,category:line.category,closed:name==='NLR',color:line.color_bg},
        path:locations.map(st=>[st.lat,st.lng]),stops:locations.filter(st=>line.stations.includes(st.id)),...extra};
}
sandbox.sir=snapshotFor(starter,'SIRR',{terminalEnds:{start:true,end:true}});
run('configureRoute(sir);buildSignAtlas();state.s=route.stops.find(st=>st.structure==="Open Cut").s;state.target=BNSDriveRoute.upperStop(route,state.s);lead=null;buildScene();render();updateUI()');
assert.equal(run('sceneProfile(state.s).kind'),'cut');
assert.equal(run('sceneDay(state.s)'),1);
assert(run('elevation(state.s)<-3&&surfaceMode(state.s)'));
assert(capture.draws.length>1);
sandbox.nlr=snapshotFor(require('../game-starters/game-start-2027-regional.json'),'NLR',{singleSpans:[[1,6]],pairedSpans:[[0,1],[6,7]]});
run('configureRoute(nlr);buildSignAtlas();state.s=(stopD[1]+stopD[2])/2;state.target=BNSDriveRoute.upperStop(route,state.s);lead=null;buildScene();render();updateUI()');
assert.equal(run('sceneProfile(state.s).layout'),'single');
assert.equal(run('railPieces(state.s,state.s+4).length'),1);
assert(run('!route.terminalEnds.start&&!route.terminalEnds.end'));
run('state.s=(stopD[0]+stopD[1])/2;buildScene();render()');
assert.equal(run('railPieces(state.s,state.s+4).length'),1,'no synthetic second rail or turnout');
assert(run('route.separateLoop&&companionChunks(state.s,1,[]).length>0'));
assert(run('Array.from(chunkCache.keys()).some(k=>typeof k==="string")'));
assert(run('sceneProfile(state.s).tracks.length===2'));
elem('start').value='3';elem('start').onchange();
assert.equal(run('route.stops[0].name'),'Riverfront Stadium');
assert.equal(run('route.stops.at(-1).name'),'Riverfront Stadium');
assert(run('route.separateLoop&&route.wrapLoop&&route.stops.length===8&&state.target===1'));
assert(run('route.trackStart===0&&route.trackEnd===route.total'));
run('trafficEnabled=false;lead=null;state.auto=true;for(let j=0;j<150000&&!state.ended;j++)update(.025);updateUI()');
assert(run('state.ended&&state.missed===0&&state.served===route.stops.length-1'), 'A full automatic circuit from a nonterminal NLR departure');

assert(capture.draws.length>1);
// A shared trunk with two outgoing services. The trunk is not duplicated;
// each direction connects to the correct side of the branching path.
const shared={version:1,service:{...fixture.service,category:'airtrain',name:'Branch A',closed:false},
 path:[[40.75,-73.98],[40.751,-73.98],[40.752,-73.9799]],
 stops:[{id:0,name:'Origin',pointIndex:0,lat:40.75,lng:-73.98},{id:1,name:'Junction',pointIndex:1,lat:40.751,lng:-73.98},{id:2,name:'A terminal',pointIndex:2,lat:40.752,lng:-73.9799}],
 network:{edges:[
 {a:0,b:1,path:[[40.75,-73.98],[40.751,-73.98]],services:[[1,2],[1,2]]},
 {a:1,b:2,path:[[40.751,-73.98],[40.752,-73.9799]],services:[[1],[1]]},
 {a:1,b:3,path:[[40.751,-73.98],[40.752,-73.981]],services:[[2],[2]]}],
 visits:[[0,1,0,0],[1,2,1,0]],links:[[0,0,1,0],[0,0,2,0],[1,1,0,1],[2,1,0,1]]}};
sandbox.shared=shared;
run('configureRoute(shared);buildSignAtlas();state.s=stopD[1]-35;state.target=1;lead=null;buildScene();cameraMode("front");for(let i=0;i<12;i++)render()');
assert(run('route.useNetwork&&route.network.lanes.size===6&&route.network.edges.length===3'));
assert(run('networkCache.size>0&&networkCache.size<=MAX_NETWORK_CHUNKS'));
assert(run('networkWanted(state.s,1).some(c=>c.pieces.some(p=>p.lane.edge===2))'),'Unselected branch renders within the spatial range');
assert(run('route.network.stitched.length===4'));
for(const terrain of ['surface','tunnel','elevated','open_cut','auto']){
 elem('terrain').value=terrain;elem('terrain').onchange();
 assert(run('networkCache.size>0&&networkCache.size<=MAX_NETWORK_CHUNKS'));
 assert(capture.draws.length>1);
 if(terrain==='open_cut'){
    assert(run("sceneProfile(state.s).kind==='cut'&&sceneDay(state.s)===1&&route.useNetwork"));
    assert(run("(()=>{const old=scene;scene=[];const lane=route.network.edges[2].lanes[0];networkRailPiece({lane,lo:100,hi:104});const clear=!scene.some((v,i)=>i%STRIDE===9&&v===16);scene=old;return clear})()"),'Unselected open-cut branch must not emit a tunnel roof');
 }
}
// A narrow branch fan at a served station must not spawn two
// overlapping running-rail meshes or carry the platform over a branch.
{
const a=[40.75,-73.98],j=[40.755,-73.98],b=[40.76,-73.9815],c=[40.76,-73.9798];
const stationFan={version:1,service:{...fixture.service,category:'light_rail',name:'Custom light rail',closed:false},
 path:[a,j,b],stops:[a,j,b].map((p,i)=>({id:i,name:['Origin','Shared station','Branch terminal'][i],pointIndex:i,lat:p[0],lng:p[1]})),
 network:{edges:[
 {a:0,b:1,path:[a,j],services:[[1,2],[2]]},
 {a:1,b:2,path:[j,b],services:[[1],[]]},
 {a:1,b:3,path:[j,c],services:[[2],[2]]}],
 visits:[[0,1,0,0],[1,2,1,0]],links:[[0,0,1,0],[0,0,2,0],[2,1,0,1]]}};
const fan=model.build(stationFan),branch=fan.network.lanes.get('1:0'),leadDef=branch.leads[0],owner=leadDef.owner;
assert.equal(owner.id,'2:0');
assert(leadDef.length>=40);
for(let s=0;s<=leadDef.length;s+=5){
 const p=model.lanePose(branch,s),q=model.lanePose(owner,s);
 assert(Math.hypot(p.x-q.x,p.z-q.z)<1e-6,'Identical pathway along the common station lead');
}
assert(![...fan.network.cells.values()].some(cell=>cell.pieces.some(p=>p.lane===branch&&p.lo<leadDef.length)),
 'Only the owner renders running rails through the station lead');
assert.equal(model.sceneAt(fan,fan.stopD[1]+20).layout,'double');
assert.equal(model.sceneAt(fan,fan.stopD[1]+leadDef.reach+5).layout,'single');
assert(fan.platformPlans.get(fan.stopD[1]).length>0);
for(const plan of fan.platformPlans.get(fan.stopD[1])){
 assert(plan.hi<=fan.stopD[1]+42&&plan.lo>=fan.stopD[1]-42);
 for(let s=plan.lo;s<=plan.hi;s+=2)assert(model.platformClear(fan,s,plan.x));
}
sandbox.stationFan=stationFan;
run('configureRoute(stationFan);buildSignAtlas();state.s=stopD[1];state.target=2;lead=null;buildScene();cameraMode("front");for(let i=0;i<12;i++)render();updateUI()');
assert(run('route.useNetwork&&sceneProfile(state.s).layout==="double"&&sceneProfile(state.s).platforms.length>0'));
assert(run('networkCache.size>0&&networkCache.size<=MAX_NETWORK_CHUNKS'));
}
// Independent one-way loop legs meeting a two-way station throat. Both
// tracks must remain distinct through the platform and peel away beyond it.
{
const a=[40.75,-73.98],j=[40.755,-73.98],b=[40.76,-73.9815],c=[40.76,-73.9798];
const pairedStation={version:1,service:{...fixture.service,category:'light_rail',name:'Independent loop throat',closed:false},
 path:[a,j,b],stops:[a,j,b].map((p,i)=>({id:i,name:['Origin','Paired station','Branch terminal'][i],pointIndex:i,lat:p[0],lng:p[1]})),
 network:{edges:[{a:0,b:1,path:[a,j],services:[[1],[1]]},
 {a:1,b:2,path:[j,b],services:[[1],[]]},
 {a:3,b:1,path:[c,j],services:[[1],[]]}],
 visits:[[0,1,0,0],[1,2,1,0]],links:[[0,0,1,0],[2,0,0,1]]}};
const paired=model.build(pairedStation),net=paired.network,out=net.lanes.get('1:0'),inc=net.lanes.get('2:0'),at=paired.stopD[1];
assert(net.pairedStationJunctions.has(1));
const a0=out.pairedApproaches[0],a1=inc.pairedApproaches[1];
assert(a0&&a1&&a0.length===a1.length);
assert(!out.leads[0]&&!inc.leads[1],'Independent tracks are not a shared physical lead');
for(let d=0;d<=a0.length;d+=4){
 const p=model.lanePose(out,d),q=model.lanePose(inc,inc.length-d);
 assert(Math.abs(Math.hypot(p.x-q.x,p.z-q.z)-4)<.001,'Keep paired track centers four meters apart');
}
assert.equal(model.trackGeometryAt(paired,at+40).layout,'double');
assert.equal(model.trackGeometryAt(paired,at+a0.reach+5).layout,'single');
assert.equal(paired.platformPlans.get(at).length,2);
for(const plan of paired.platformPlans.get(at))for(let s=plan.lo;s<=plan.hi;s+=2){
 assert.equal(model.trackGeometryAt(paired,s).layout,'double');
 assert(model.platformClear(paired,s,plan.x));
}
sandbox.pairedStation=pairedStation;
run('configureRoute(pairedStation);buildSignAtlas();state.s=stopD[1];state.target=2;lead=null;buildScene();cameraMode("front");for(let i=0;i<12;i++)render()');
assert(run('Array.from(chunkCache.values()).some(ch=>ch.platformObjects?.some(p=>p.kind==="person"))'));
assert(run('Array.from(chunkCache.values()).some(ch=>ch.platformObjects?.some(p=>p.kind==="sign"))'));
assert(run('Array.from(chunkCache.values()).every(ch=>(ch.platformObjects||[]).every(p=>ch.platformDecks.get(p.key).some(r=>r.lo<=p.lo+.001&&r.hi>=p.hi-.001)))'),
 'Every passenger, sign and fixture belongs to an emitted deck in its own scenery chunk');
// Start a complete circuit at the paired station. At the seam the
// preceding approach must render its deck as well as its running rails.
const loopPath=[j,b,c,j,a,j],loopIds=[1,2,3,1,0,1];
sandbox.pairedLoop={...pairedStation,service:{...pairedStation.service,closed:true},
 path:loopPath,stops:loopPath.map((p,i)=>({id:loopIds[i],name:'Loop stop '+loopIds[i],pointIndex:i,lat:p[0],lng:p[1]})),
 network:{edges:[...pairedStation.network.edges,{a:2,b:3,path:[b,c],services:[[1],[]]}],
 visits:[[0,1,1,0],[1,2,3,0],[2,3,2,0],[3,4,0,1],[4,5,0,0]],
 links:[...pairedStation.network.links,[1,0,3,0],[3,0,2,0]]}};
run('configureRoute(pairedLoop);buildSignAtlas();state.s=0;state.target=1;lead=null;buildScene();cameraMode("front");for(let i=0;i<12;i++)render()');
assert(run('route.useNetwork&&route.wrapLoop'));
assert(run('chunkCache.has(chunkIndex(total-.0001))&&chunkCache.has(chunkIndex(0))'),'Complete scenery is loaded on both sides of a network circuit seam');
assert(run('chunkCache.size<=MAX_SCENE_CHUNKS&&Array.from(chunkCache.values()).every(ch=>(ch.platformObjects||[]).every(p=>ch.platformDecks.get(p.key).some(r=>r.lo<=p.lo+.001&&r.hi>=p.hi-.001)))'));
}
// A retraced terminal inside a closed route is a real stopping and
// changing-ends event, not an instant reversal of the front of the train.
{
const a=[40.75,-73.98],b=[40.754,-73.98],c=[40.758,-73.98],path=[a,b,c,b,a],ids=[10,11,12,11,10];
// Exercise the map-to-viewer bridge with real terminal marking logic. A
// marked shared through stop must not get a cab change or a buffer.
const coords=new Map([[10,a],[11,b],[12,c]]);
const station=id=>({active:true,name:'Stop '+id,marker:{getLatLng:()=>({lat:coords.get(id)[0],lng:coords.get(id)[1]})}});
const line={id:1,name:'Synthetic terminal export',html:'T',css:'',category:'light_rail',
    draw_map:ids,loop_path:{points:ids,direction:'forward',terminals:[10,11,12]},
    tracks:[{},{},{},{}],track_reversed:[false,false,true,true]};
const bridge=vm.createContext({line,N_lines:[line],$:()=>{},window:{addEventListener(){}},
    trip_trace_service_route:()=>ids.slice(1).map((to,i)=>({from:ids[i],to,line,parts:[{from:ids[i],to,track:line.tracks[i]}]})),
    trip_trace_station:station,get_track_point:station,get_route_category:r=>r.category,
    bullet_text:()=>line.html,is_diamond_bullet:()=>false,trip_trace_distance:()=>440,
    track_edge_key:(u,v)=>[u,v].sort().join(':')});
for(const file of ['track-standard.js','subway-loop.js','subway-drive.js'])
    vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'../js',file),'utf8'),bridge);
bridge.drive3d_part_sampler=part=>({length:440,position:t=>{
    const u=coords.get(part.from),v=coords.get(part.to);
    return {lat:u[0]+(v[0]-u[0])*t,lng:u[1]+(v[1]-u[1])*t};
}});
const exported=JSON.parse(vm.runInContext('JSON.stringify(drive3d_snapshot(line,false))',bridge));
assert(exported.network,'A standalone physical turnback also exports a shared network');
assert.deepEqual(exported.stops.filter(st=>st.turnback).map(st=>st.id),[10,12,10]);
assert(exported.stops.filter(st=>st.id===11).every(st=>st.terminal&&!st.turnback&&!st.bufferStop));
assert.equal(model.build(exported).network.terminalBuffers.length,2);
const terminalLoop={version:1,terminalTracks:1,service:{...fixture.service,category:'light_rail',name:'Marked terminal circuit',closed:true},
 path,stops:path.map((p,i)=>({id:ids[i],name:'Stop '+ids[i],pointIndex:i,lat:p[0],lng:p[1],
    terminal:ids[i]!==11,turnback:ids[i]!==11,bufferStop:ids[i]!==11})),
 network:{edges:[{a:10,b:11,path:[a,b],services:[[1],[1]]},{a:11,b:12,path:[b,c],services:[[1],[1]]}],
 visits:[[0,1,0,0],[1,2,1,0],[2,3,1,1],[3,4,0,1]],links:[[0,0,1,0],[1,1,0,1]]}};
const terminal=model.build(terminalLoop),ops=require('../drive3d/operations.js').build(terminal),at=terminal.stopD[2];
assert.equal(terminal.network.terminalBuffers.length,2);
assert.equal(terminal.trackStart,0);assert.equal(terminal.trackEnd,terminal.total);
assert(!terminal.wrapLoop,'A retraced terminal is not a through seam');
for(const buffer of terminal.network.terminalBuffers){
 const lane=buffer.lane,opposite=terminal.network.edges[lane.edge].lanes.find(l=>l!==lane),shared=lane.terminalApproaches[1].length;
 const pieces=[...terminal.network.cells.values()].flatMap(c=>c.pieces);
 assert(pieces.some(p=>p.lane===lane&&p.hi>lane.length+10),'Track continues to the visible buffer');
 assert(!pieces.some(p=>p.lane===opposite&&p.lo<shared-.0001),'Do not draw the same terminal rail twice');
 for(let d=0;d<=shared;d+=5){
  const p=model.lanePose(lane,lane.length-d),q=model.lanePose(opposite,d);
  assert(Math.hypot(p.x-q.x,p.z-q.z)<.0001);
 }
}
assert.equal(model.sceneAt(terminal,at-20).layout,'single');
assert.equal(model.sceneAt(terminal,at+20).layout,'single');
const depart=model.turnbackDeparture(terminal,2),length=terminal.trainLength-.55;
const p=model.vehiclePoseAt(terminal,at-length/2,at),q=model.vehiclePoseAt(terminal,depart-length/2,depart);
assert(Math.hypot(p.x-q.x,p.z-q.z)<.005,'Consist stays on the same physical track when the cab changes');
assert(p.fx*q.fx+p.fz*q.fz<-.99,'The cab changes to the opposite driving direction');
const arriving=model.vehiclePoseAt(terminal,at+10,at);
assert(Math.hypot(arriving.x-model.vehiclePoseAt(terminal,at,at).x,arriving.z-model.vehiclePoseAt(terminal,at,at).z)>9.9);
const leading={s:at,speed:0,accel:0,target:2,doors:false,doorAnim:0,dwell:0,active:true};
const trafficOps=require('../drive3d/operations.js');
trafficOps.updateLead(ops,leading,.025);assert(leading.doors&&leading.turnbackPending===2);
for(let i=0;i<1000&&leading.turnbackPending!=null;i++)trafficOps.updateLead(ops,leading,.025);
assert(Math.abs(leading.s-depart)<.001,'AI also changes cabs after dwell');
assert(trafficOps.authority(ops,at-190,leading).stop<at-100,'Hold arriving traffic outside an occupied terminal throat');
sandbox.terminalLoop=terminalLoop;
run('configureRoute(terminalLoop);buildSignAtlas();trafficEnabled=false;lead=null;state.s=stopD[2]-1;state.target=2;buildScene();cameraMode("front");for(let i=0;i<12;i++)render()');
assert(run('Array.from(networkCache.values()).some(c=>c.bumpers>0)'),'Buffer mesh actually uploaded');
run('handleDoors()');
assert(run('state.doors&&state.speed===0'));
run('handleDoors();setNotch(3);update(.1)');
assert(run('state.turnbackPending===2&&state.speed===0&&state.notch===0'));
run('for(let i=0;i<40;i++)update(.1);updateUI();render()');
assert(run('state.turnbackPending===null&&state.turnbacks===1&&state.target===3&&state.speed===0'));
assert(run('Math.abs(state.s-BNSDriveRoute.turnbackDeparture(route,2,stopD[2]-1))<.001'));
run('configureRoute(terminalLoop);trafficEnabled=false;lead=null;state.s=stopD[2]-3;state.target=2;state.speed=6;state.notch=3;for(let i=0;i<800;i++)update(.025)');
assert(run('state.s<=stopD[2]+.000001&&state.speed===0&&state.target===2&&!state.ended'),'Terminal protection prevents an overrun even with manual power held');
run('configureRoute({...terminalLoop,departureIndex:1});buildSignAtlas();trafficEnabled=false;lead=null;state.auto=true;for(let i=0;i<150000&&!state.ended;i++)update(.025);updateUI()');
assert(run('state.ended&&state.missed===0&&state.served===route.stops.length-1&&state.turnbacks===2'),'One complete automatic circuit includes both internal terminal reversals');
// Two terminal berths use real separate rail meshes and an island
// platform. Force a dispatch while a leader is at the stop marker.
const twin=model.build({...terminalLoop,terminalTracks:2}),twinOps=trafficOps.build(twin);
const savedSingle=model.build({...terminalLoop,terminalTracks:2,network:{...terminalLoop.network,complexNodes:[[12,12,0,'single']]}});
assert.equal(savedSingle.network.terminals.get(12).count,1);
assert.equal(savedSingle.network.terminals.get(10).count,2);
const savedDouble=model.build({...terminalLoop,terminalTracks:1,network:{...terminalLoop.network,complexNodes:[[12,12,0,'double']]}});
assert.equal(savedDouble.network.terminals.get(12).count,2);
assert.equal(savedDouble.network.terminals.get(10).count,1);
assert.equal(twin.network.terminalBuffers.length,4);
// A saved three-track stub takes precedence over the automatic two-berth
// setting. Verify unique rails, physical buffers, island decks and the
// third berth's cab reversal and dispatcher lock.
const tripleSnap={...terminalLoop,terminalTracks:1,network:{...terminalLoop.network,complexNodes:[[12,12,0,'triple',{platform:'auto',tracks:3,labels:['1','2','3'],bearing:null,offset:0,length:0}]]}};
const triple=model.build(tripleSnap),tripleTerm=triple.network.terminals.get(12);
assert.equal(tripleTerm.count,3);
assert.equal(triple.terminalLayouts.get(12).actual,'triple');
const tripleBuffers=triple.network.terminalBuffers.filter(b=>b.node===12);
assert.equal(tripleBuffers.length,3);
const tips=tripleBuffers.map(b=>model.lanePose(b.lane,b.at));
for(let i=0;i<tips.length;i++)for(let j=0;j<i;j++)assert(Math.hypot(tips[i].x-tips[j].x,tips[i].z-tips[j].z)>8);
assert.equal(model.sceneAt(triple,at).rails.length,3);
assert.equal(model.sceneAt(triple,at).platformEntries.length,2);
const tripleOps=trafficOps.build(triple),tripleZone=tripleOps.terminals.find(z=>z.st.id===12);
const tripleLead={s:at,speed:0,doors:true,active:true,berths:{}},triplePlayer={s:tripleZone.enter-12,speed:0,turnbacks:1,berths:{}};
trafficOps.dispatch(tripleOps,triplePlayer,tripleLead);
assert.equal(triplePlayer.berths[at],2);
const third=model.vehiclePoseAt(triple,at-length/2,at,triplePlayer.berths),thirdReversed=model.vehiclePoseAt(triple,depart-length/2,depart,triplePlayer.berths);
assert(Math.hypot(third.x-thirdReversed.x,third.z-thirdReversed.z)<.01);
assert(!trafficOps.physicalOverlap(triple,{s:at,speed:0,berths:triplePlayer.berths},tripleLead));
sandbox.tripleSnap=tripleSnap;
run('configureRoute(tripleSnap);buildSignAtlas();trafficEnabled=false;lead=null;state.s=stopD[2]-1;state.target=2;buildScene();cameraMode("front");render();updateUI()');
assert(run('Array.from(networkCache.values()).some(c=>c.bumpers>=3)||Array.from(networkCache.values()).reduce((n,c)=>n+c.bumpers,0)>=3'));
assert.match(run("$('env').textContent"),/Three-track terminal/);
for(const reverse of [false,true]){
 const coords=reverse?[c,b,a]:[a,b,c],ids=reverse?[12,11,10]:[10,11,12],es=reverse?[1,0]:[0,1];
 const endpoint=model.build({...tripleSnap,service:{...tripleSnap.service,closed:false,reverse},path:coords,
  stops:ids.map((id,i)=>({id,name:'Station '+id,pointIndex:i,lat:coords[i][0],lng:coords[i][1],terminal:i===0||i===2,terminalLayout:id===12?'triple':undefined})),
  terminalEnds:{start:true,end:true},network:{...tripleSnap.network,visits:es.map((e,i)=>[i,i+1,e,reverse?1:0])}});
 assert.equal(endpoint.network.terminalBuffers.filter(b=>b.node===12).length,3);
 assert.equal(endpoint.terminalLayouts.get(12).actual,'triple');
 const stop=endpoint.stops.find(st=>st.id===12);
 assert(model.sceneAt(endpoint,stop.s).platformEntries.length>0);
 if(reverse)assert(model.turnbackDeparture(endpoint,0)>0,'Departing consist starts clear of the buffer');
}


const tz=twinOps.terminals.find(z=>z.st.id===12),other={s:at,speed:0,doors:true,doorAnim:1,dwell:13,target:3,active:true,turnbackPending:2,turnbackDelay:2};
assert.equal(tz.count,2);
const following={s:tz.enter-12,speed:0,berths:{}};
trafficOps.dispatch(twinOps,following,other);
assert.equal(following.berths[at],1,'Dispatch chooses the unused terminal track');
assert(trafficOps.authority(twinOps,following.s,other,following).stop>=at,'A second berth receives an arrival authority');
const alternate={s:at,speed:0,berths:{[at]:1}},opposite=model.vehiclePoseAt(twin,at-length/2,at,alternate.berths);
assert(Math.hypot(p.x-opposite.x,p.z-opposite.z)>8,'Separate terminal berth centres');
assert(!trafficOps.physicalOverlap(twin,alternate,other),'Both trains fit side by side');
assert(trafficOps.physicalOverlap(twin,{s:at,speed:0,berths:{}},other),'Physical footprint detects a second train on the same track');
const reversed=model.vehiclePoseAt(twin,depart-length/2,depart,alternate.berths);
assert(Math.hypot(reversed.x-opposite.x,reversed.z-opposite.z)<.01,'Alternate berth keeps the same consist through a cab change');
run('configureRoute({...terminalLoop,terminalTracks:2});buildSignAtlas();trafficEnabled=true;let tz=ops.terminals.find(z=>z.st.id===12);state.s=tz.enter-12;state.target=2;state.auto=true;lead={s:stopD[2],speed:0,accel:0,target:3,doors:true,doorAnim:1,dwell:13,active:true,turnbackPending:2,turnbackDelay:2};');
assert(run('(()=>{for(let n=0;n<14000&&!state.ended;n++){update(.05);if(BNSDriveOps.physicalOverlap(route,state,lead))return false;}return state.ended&&state.turnbacks===1&&state.missed===0&&state.berths[stopD[2]]===1})()'),'Automatic alternate berth arrival, turnback and departure complete without overlapping');

// Changing the terminal selector must never replace the live player/AI
// session. Exercise the real control handler in both directions.
run(`configureRoute({...terminalLoop,terminalTracks:2});buildSignAtlas();trafficEnabled=true;
route.terrain='surface';$('terrain').value='surface';cameraMode('orbit');
state.s=stopD[1]+10;state.target=2;state.speed=8;state.accel=.4;state.notch=2;state.auto=true;state.paused=true;state.served=1;state.elapsed=85;state.accuracy=.6;
lead={s:stopD[1]+120,speed:5,accel:.1,target:2,doors:false,doorAnim:0,dwell:0,active:true,berths:{}};
var livePlayer=state,liveLead=lead,liveStateJSON=JSON.stringify(state),liveLeadJSON=JSON.stringify(lead),liveStopD=JSON.stringify(stopD),liveTotal=total;
$('terminal-tracks').value='1';$('terminal-tracks').onchange();`);
assert(run('terminalTrackMode===1&&pendingTerminalTrackMode===null&&route.network.terminalBuffers.length===2'),'Switch safely to single track during a run');
assert(run('state===livePlayer&&lead===liveLead&&JSON.stringify(state)===liveStateJSON&&JSON.stringify(lead)===liveLeadJSON'),'Player and AI progress, speed, doors and controller are unchanged');
assert(run("JSON.stringify(stopD)===liveStopD&&total===liveTotal&&route.terrain==='surface'&&camera==='orbit'&&$('start').value==='0'"));
run(`state.paused=false;liveStateJSON=JSON.stringify(state);$('terminal-tracks').value='2';$('terminal-tracks').onchange();`);
assert(run('terminalTrackMode===2&&pendingTerminalTrackMode===null&&route.network.terminalBuffers.length===4&&JSON.stringify(state)===liveStateJSON&&JSON.stringify(lead)===liveLeadJSON'),'Switch back to two tracks without resetting a running train');
// Removing an occupied alternate berth must wait; it must not teleport
// either consist. Cancellation and automatic application use the UI.
run(`state.s=stopD[2];state.berths={[stopD[2]]:1};state.speed=0;state.doors=true;state.paused=true;
lead.s=stopD[2];lead.speed=0;lead.doors=true;lead.target=3;
liveStateJSON=JSON.stringify(state);liveLeadJSON=JSON.stringify(lead);
$('terminal-tracks').value='1';$('terminal-tracks').onchange();tick(0);`);
assert(run('terminalTrackMode===2&&pendingTerminalTrackMode===1&&route.network.terminalBuffers.length===4&&JSON.stringify(state)===liveStateJSON&&JSON.stringify(lead)===liveLeadJSON'),'Occupied berth queues the change intact');
assert.match(elem('terminal-track-status').textContent,/queued/);
run("$('terminal-tracks').value='2';$('terminal-tracks').onchange()");
assert(run('pendingTerminalTrackMode===null&&terminalTrackMode===2'),'Choose the current mode to cancel');
run(`$('terminal-tracks').value='1';$('terminal-tracks').onchange();
state.s=stopD[3];state.doors=false;state.target=4;lead.s=stopD[3]+110;lead.doors=false;lead.target=4;tick(0);`);
assert(run('terminalTrackMode===1&&pendingTerminalTrackMode===null&&state===livePlayer&&lead===liveLead&&state.s===stopD[3]&&lead.s===stopD[3]+110&&state.elapsed===85&&state.paused&&state.target===4&&Object.keys(state.berths).length===0'),'Queued layout applies after both trains clear, without a restart');
assert.equal(elem('terminal-track-status').textContent,'');
// An unoccupied, fresh primary departure can choose its layout immediately.
run(`trafficEnabled=false;configureRoute({...terminalLoop,terminalTracks:2});buildSignAtlas();var freshPlayer=state;for(let i=0;i<120;i++)update(.025);
$('terminal-tracks').value='1';$('terminal-tracks').onchange();`);
assert(run('terminalTrackMode===1&&pendingTerminalTrackMode===null&&state===freshPlayer&&state.elapsed>2'),'Fresh departure does not wait for movement');
// Keep rotated departures and handle a rebuild exception with the last
// valid route intact rather than restarting or letting the exception escape.
run(`configureRoute({...terminalLoop,terminalTracks:2,departureIndex:1});buildSignAtlas();
state.s=stopD[2];state.target=3;state.elapsed=71;state.paused=true;var rotatedPlayer=state,rotatedRoute=route,rotatedStops=JSON.stringify(stopD);
var savedBuild=BNSDriveRoute.build;
BNSDriveRoute.build=()=>{throw Error('Synthetic rebuild failure')};
try{$('terminal-tracks').value='1';$('terminal-tracks').onchange()}finally{BNSDriveRoute.build=savedBuild;}`);
assert(run('terminalTrackMode===2&&pendingTerminalTrackMode===null&&route===rotatedRoute&&state===rotatedPlayer&&state.elapsed===71'),'Failed layout rebuild retains the active run');
assert.match(elem('terminal-track-status').textContent,/unchanged/);
run("$('terminal-tracks').value='1';$('terminal-tracks').onchange()");
assert(run("terminalTrackMode===1&&state===rotatedPlayer&&state.elapsed===71&&JSON.stringify(stopD)===rotatedStops&&$('start').value==='1'"),'Rotated departure keeps the same itinerary');

}
// A four-track corridor is inferred from actual stopping patterns on
// common directed edges, including the fan BEFORE the platform.
{
const points={1:[40.740,-73.981],2:[40.744,-73.981],3:[40.748,-73.980],4:[40.752,-73.980],5:[40.756,-73.980],6:[40.760,-73.980],9:[40.764,-73.978],10:[40.768,-73.978],11:[40.772,-73.978],7:[40.743,-73.987],8:[40.747,-73.985]};
const st=id=>({active:true,name:'Station '+id,marker:{getLatLng:()=>({lat:points[id][0],lng:points[id][1]})}});
const defs=[[1,[1,2,3,4,5,6,9,10,11],[1,2,3,4,5,6,9,10,11]],[2,[1,2,3,4,5,6,9,10,11],[1,2,3,6,9,11]],[3,[7,8,3,4,5,6,9,10,11],[7,8,3,4,5,6,9,10,11]],[4,[7,8,3,4,5,6,9,10,11],[7,8,3,6,9,11]]];
const lines=defs.map(([id,draw_map,stations])=>({id,name:'Service '+id,html:String(id),category:'subway',draw_map,stations,tracks:draw_map.slice(1).map(()=>({})),track_reversed:draw_map.slice(1).map(()=>false)}));
const ctx=vm.createContext({N_lines:lines,N_stations:points,get_track_point:st,trip_trace_station:st,trip_trace_distance:()=>440,get_route_category:r=>r.category,bullet_text:s=>s,is_diamond_bullet:()=>false,track_edge_key:(a,b)=>[a,b].sort().join(':'),$:()=>{},window:{addEventListener(){}}});
for(const file of ['track-standard.js','subway-loop.js','subway-trip-trace.js','subway-drive.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',file),'utf8'),ctx);
ctx.trip_trace_station=st;ctx.trip_trace_distance=()=>440;
ctx.drive3d_part_sampler=p=>({length:440,position:t=>({lat:points[p.from][0]+(points[p.to][0]-points[p.from][0])*t,lng:points[p.from][1]+(points[p.to][1]-points[p.from][1])*t})});
for(const line of lines){
 ctx.line=line;const snapshot=JSON.parse(vm.runInContext('JSON.stringify(drive3d_snapshot(line,false))',ctx)),r=model.build(snapshot);
 const junction=r.stops.find(s=>s.id===3),after=model.networkVisit(r,junction.s+12);
 assert.equal(r.network.edges[after.lane.edge].lanes.length,4,'Two locals and two expresses use four distinct tracks');
 assert.equal(after.lane.slot,line.id%2===0?1:0);
 assert.equal(model.trackGeometryAt(r,junction.s+12).layout,'four');
 const plans=r.platformPlans.get(junction.s);assert.equal(plans.length,2,'Two island platforms');
 for(const p of plans)for(let s=p.lo;s<=p.hi;s+=2)assert(model.platformClear(r,s,model.platformOffsetAt(r,s,p)),'Platforms stay clear of each running rail');
 const edge=r.network.edges[after.lane.edge],centres=edge.lanes.map(l=>model.lanePose(l,l.from===3?10:l.length-10));
 for(let j=0;j<centres.length;j++)for(let k=j+1;k<centres.length;k++)assert(Math.hypot(centres[j].x-centres[k].x,centres[j].z-centres[k].z)>3.9,'Trunk lanes remain distinct');
 for(const direction of [false,true]){
    ctx.reverse=direction;
    const through=model.build(JSON.parse(vm.runInContext('JSON.stringify(drive3d_snapshot(line,reverse))',ctx)));
    for(const id of [6,9]){
        const st=through.stops.find(s=>s.id===id),ps=through.platformPlans.get(st.s);
        assert.equal(ps.length,2,'Consecutive express stations keep both island platforms');
        for(let at=st.s-80;at<=st.s+80;at+=4){
            const g=model.sceneAt(through,at);
            assert.equal(g.layout,'four');assert.equal(g.platforms.length,2);
            for(let j=1;j<g.rails.length;j++)assert(g.rails[j].x-g.rails[j-1].x>3.8,'Four separated lanes throughout the station');
            for(const p of g.platformEntries)assert(model.platformClear(through,at,p.x));
        }
    }
 }
 if(line.id===2){sandbox.fourTrack=snapshot;run('configureRoute(fourTrack);buildSignAtlas();trafficEnabled=false;lead=null;state.s=route.stops.find(s=>s.id===3).s-21;buildScene();cameraMode("front");for(let i=0;i<12;i++)render()');assert(run('sceneProfile(state.s).layout==="four"'));}
}
}
// An independent line crossing a shared transfer station ID is not a
// turnout. Preserve the platform on the selected level, with the other
// through corridor safely below it.
{
const snap=JSON.parse(JSON.stringify(sandbox.fourTrack)),st=snap.stops.find(s=>s.id===6),n=snap.network.edges.length;
snap.network.edges.push({a:900,b:6,path:[[st.lat,st.lng-.008],[st.lat,st.lng]],services:[[99],[99]]},
 {a:6,b:901,path:[[st.lat,st.lng],[st.lat,st.lng+.008]],services:[[99],[99]]});
snap.network.links.push([n,0,n+1,0],[n+1,1,n,1]);
const r=model.build(snap),stop=r.stops.find(s=>s.id===6),branch=r.network.edges[n].lanes[0];
assert.equal(r.platformPlans.get(stop.s).length,2,'Independent transfer corridor cannot erase the main island platforms');
assert(model.networkGrade(r,branch,branch.length)<model.elevation(r,stop.s)-6,'Independent transfer corridor sits on another level');
assert(!r.network.junctions.has(6),'No nonexistent switch between those station levels');
}
// A local/express partial terminal keeps four lanes through the
// station, even when the selected route uses the two-track continuation.
{
const path=[[40.800,-73.90],[40.808,-73.90],[40.816,-73.899]];
const stops=path.map(([lat,lng],i)=>({id:600+i,name:'Partial terminal '+i,pointIndex:i,lat,lng}));
const edges=[{a:600,b:601,path:path.slice(0,2),services:[[10,20],[10,20]],express:[[20],[20]]},
 {a:601,b:602,path:path.slice(1),services:[[10],[10]]}];
const network={edges,links:[[0,0,1,0],[1,1,0,1]],stationServices:[[600,[10,20]],[601,[10,20]],[602,[10]]],complexNodes:[[601,601,0,'mixed']]};
for(const express of [false,true])for(const reverse of [false,true]){
 const pp=express?path.slice(0,2):path.slice(),ss=(express?stops.slice(0,2):stops.slice());
 if(reverse){pp.reverse();ss.reverse();}
 const visits=express?[[0,1,0,reverse?1:0,1]]:reverse?[[0,1,1,1],[1,2,0,1]]:[[0,1,0,0],[1,2,1,0]];
 const snapshot={version:1,service:{id:express?20:10,name:'Partial test',bullet:'P',category:'subway',reverse},path:pp,stops:ss.map((st,i)=>({...st,pointIndex:i})),
 terminalEnds:{start:!express||!reverse,end:!express||reverse},network:{...network,visits}};
 // The terminating pair does not make the through corridor a true stub.
 if(express){snapshot.terminalEnds={start:!reverse,end:reverse};if(reverse)snapshot.terminalEnds.start=false;else snapshot.terminalEnds.end=false;}
 const r=model.build(snapshot),st=r.stops.find(s=>s.id===601),term=r.network.partialTerminals.get(601);
 assert(term,'A genuine paired partial terminal is inferred');
 assert.equal(r.terminalLayouts.get(601).actual,'mixed');
 assert.equal(r.network.partialBuffers.length,2);
 assert(r.network.partialBuffers.every(b=>b.lane.slot===1));
 assert.equal(r.platformPlans.get(st.s).length,2);
 for(let at=st.s-82;at<=st.s+82;at+=4){
    const g=model.sceneAt(r,at);
    assert.equal(g.layout,'four');assert.equal(g.platforms.length,2);
    for(let i=1;i<4;i++)assert(g.rails[i].x-g.rails[i-1].x>3.8);
 }
 if(!express){
    const after=st.s+(reverse?-1:1)*(term.reach+20);
    assert.equal(model.trackGeometryAt(r,after).layout,'double');
 }else{assert((reverse?r.partialStart:r.partialEnd)?.node===601);if(!reverse)assert(r.terminalReturn,'Inner terminating pair receives safe return crossover');}
 // Actual volume test: a wall across a running line, an underside
 // below the rail, and a high ceiling above the train.
 const at=st.s,p=model.networkPoseAt(r,at),y=model.elevation(r,at);
 const quad=h=>[[-3,-.2],[3,-.2],[3,.2],[-3,.2]].map(([x,z])=>[p.x+p.rx*x+p.fx*z,y+h,p.z+p.rz*x+p.fz*z]);
 assert(!model.structureClear(r,quad(-.4),quad(5)),'Transverse wall rejected');
 assert(model.structureClear(r,quad(-.9),quad(-.1)),'Rail bed retained');
 assert(model.structureClear(r,quad(5),quad(5.4)),'Ceiling above train retained');
 if(express&&!reverse){sandbox.partialSnap=snapshot;run('configureRoute(partialSnap);buildSignAtlas();trafficEnabled=false;lead=null;state.s=route.total-50;buildScene();cameraMode("front");for(let i=0;i<4;i++)render()');
    assert(run('route.partialEnd&&route.network.partialBuffers.length===2'));
    assert(run('(()=>{const saved=scene;scene=[];const at=route.total;box(at,0,-.4,6,5,.4,[.4,.4,.4],false,16);const ok=scene.length===0;scene=saved;return ok})()'),'Mesh builder rejects sideways wall');
 }
}
// Both track groups are linked through: this is a merge, not a terminal.
const merged=model.build({version:1,service:{name:'Local',bullet:'L',category:'subway'},path,stops,network:{...network,visits:[[0,1,0,0],[1,2,1,0]],links:[...network.links,[0,0,1,0,1,0],[1,1,0,1,0,1]]}});
assert.equal(merged.network.partialBuffers.length,0);
}
// A real endpoint with a sufficiently long two-track approach has a
// scissors crossover. Retain the same physical AI consist, change cabs,
// release the route only when the last car clears, then serve reverse stops.
{
const path=[[40.800,-73.90],[40.805,-73.90],[40.811,-73.90]];
const stops=path.map(([lat,lng],i)=>({id:500+i,name:'Terminal test '+i,pointIndex:i,lat,lng}));
const base={version:1,service:{name:'Terminal test',bullet:'T',category:'subway'},path,stops,terminalEnds:{start:true,end:true}};
const network={edges:[{a:500,b:501,path:path.slice(0,2),services:[[1],[1]]},{a:501,b:502,path:path.slice(1),services:[[1],[1]]}],
 visits:[[0,1,0,0],[1,2,1,0]],links:[[0,0,1,0],[1,1,0,1]],stationServices:stops.map(st=>[st.id,[1]])};
const Ops=require('../drive3d/operations');
for(const snapshot of [base,{...base,network}]){
 const r=model.build(snapshot),op=Ops.build(r),c=r.terminalReturn,T=r.total;
 assert(c,'A paired dead-end earns a crossover');
 const player={s:c.lo-11,speed:0},lead={s:T,speed:0,accel:0,active:true,doors:true,doorAnim:1,dwell:.1,target:3,finishing:true};
 assert(Ops.authority(op,player.s,lead,player).stop<=c.lo-10);
 const old=model.trafficPoseAt(r,lead,T-c.length/2);
 for(let i=0;i<250&&!lead.returning;i++)Ops.updateLead(op,lead,.025,player);
 assert(lead.active&&lead.returning,'The AI is not removed at the terminal');
 const now=model.trafficPoseAt(r,lead,lead.s-c.length/2);
 assert(Math.hypot(old.x-now.x,old.z-now.z)<.01,'The same train stays in the same berth at its cab change');
 assert(old.fx*now.fx+old.fz*now.fz<-.99,'Cab direction reverses');
 assert(Ops.authority(op,player.s,lead,player).stop<=c.lo-10,'Scissors locked during return');
 let cleared=false;
 for(let i=0;i<10000&&!lead.returnParked;i++){
    Ops.updateLead(op,lead,.05,player);
    assert(!Ops.physicalOverlap(r,player,lead),'The reversing train never overlaps the held arrival');
    if(!Number.isFinite(Ops.authority(op,player.s,lead,player).stop))cleared=true;
 }
 assert(cleared&&lead.active&&lead.returnParked,'Return service clears the switch and remains live after reaching its return endpoint');
 assert.equal(model.trafficTrackS(r,lead),0);
 for(const at of [c.lo,c.hi]){
    const p=model.terminalCrossoverPose(r,at,false),q=model.terminalCrossoverPose(r,at,true);
    assert(Math.hypot(p.x-q.x,p.z-q.z)>3.9);
 }
 const p=model.terminalCrossoverPose(r,(c.lo+c.hi)/2,false),q=model.terminalCrossoverPose(r,(c.lo+c.hi)/2,true);
 assert(Math.hypot(p.x-q.x,p.z-q.z)<.01,'Both diagonals meet at the actual scissors crossing');
 sandbox.endTerminal=snapshot;
 run('configureRoute(endTerminal);buildSignAtlas();state.s=route.terminalReturn.lo-25;state.target=route.stops.length-1;lead={s:route.total+route.terminalReturn.length,speed:0,active:true,returning:true,doorAnim:0};buildScene();cameraMode("front");for(let i=0;i<12;i++)render()');
 assert(run('lead.active&&leadCount>0'),'Returning traffic actually uploads a train mesh');
 run('configureRoute(endTerminal);trafficEnabled=true;state.s=route.terminalReturn.lo-80;state.target=route.stops.length-1;state.auto=true;lead={s:route.total,speed:0,accel:0,active:true,doors:true,doorAnim:1,dwell:4,target:3,finishing:true};');
 assert(run('(()=>{for(let i=0;i<25000&&!state.ended;i++){update(.05);if(BNSDriveOps.physicalOverlap(route,state,lead))return false;}return state.ended&&state.missed===0&&lead.active&&lead.returning})()'),'Player automatically waits for the return, then safely serves the terminal');

}
assert.equal(model.build({...base,terminalEnds:{end:false}}).terminalReturn,null,'Shared through stations receive no invented scissors');
}
require('./test-drive3d-platform-fans')(run,sandbox);
require('./test-drive3d-track-standard')(run,sandbox);
require('./test-drive3d-station-junctions')(run,sandbox);
require('./test-station-design');
require('./test-drive3d-platform-height')(run,sandbox);
require('./test-drive3d-continuous-terrain')(run,sandbox);
require('./test-drive3d-terrain-transitions')(run,sandbox);
require('./test-drive3d-mixed-terminals')(run,sandbox);
require('./test-drive3d-advanced-tracks')(run,sandbox);
// Exercise the actual mesh renderer for representative new families,
 // not just data definitions. The mock WebGL buffer rejects nonfinite vertices.
for(const [id,category,name] of [['r160-10','subway','Test Subway'],['r211t-5','subway','Test Gangway'],
    ['pa5-9','subway','Test PATH'],['hblr-5','light_rail','Test LRV'],['nlr-3','light_rail','Test Newark'],
    ['m8-8','commuter_rail','Test M8'],['alp46-multi','commuter_rail','Test Multilevel'],
    ['dm30-c3','commuter_rail','Test C3'],['jfk-airtrain-1','airtrain','AirTrain JFK'],
    ['jfk-airtrain-4','airtrain','AirTrain JFK'],['ewr-airtrain-6','airtrain','AirTrain EWR']]){
    sandbox.fleetFixture={...fixture,service:{...fixture.service,fleet:id,category,name}};
    run('configureRoute(fleetFixture);buildSignAtlas();buildScene();cameraMode("side");render()');
    assert.equal(run('route.fleet.id'),id);
    assert(run('trainMesh(state.s,0).length>0&&trainMesh(state.s,1).every(Number.isFinite)'),'Valid fleet mesh '+id);
    assert(run('(()=>{state.consistReversed=true;const v=trainMesh(state.s,0);state.consistReversed=false;return v.every(Number.isFinite)})()'),'Reverse mesh '+id);
    assert(elem('fleet-summary').textContent.includes('Detailed model'));
    run('cameraMode("interior");render()');
    assert.equal(run('camera'),'interior');
    assert(run('cameraPose(state.s).eye.every(Number.isFinite) && cameraPose(state.s).target.every(Number.isFinite)'));
    assert(elem('interior-car').children.length>0);
    if(id==='alp46-multi')assert(elem('interior-car').children.some(o=>o.text.includes('Upper')));
    if(category==='airtrain'){
        assert(elem('interior-car').children.some(o=>o.text.includes('Panorama')));
        run('interiorKey=$("interior-car").children.find(o=>o.text.includes("Panorama")).value;render()');
        assert(run('cameraPose(state.s).eye.every(Number.isFinite)'));
    }
    assert(run('(()=>{const m=trainMesh(state.s);return m.opaqueCount>0&&m.opaqueCount<m.length/STRIDE})()'),'Glass pass '+id);
    assert(run('fleetCacheBytes<=24*1024*1024&&fleetDetailCache.size>0'),'Bounded detail cache '+id);
    assert(run('(()=>{const before=interiorKey;state.consistReversed=true;const p=cameraPose(state.s);state.consistReversed=false;return before===interiorKey&&p.eye.every(Number.isFinite)})()'),'Interior remains on selected physical car after reversal '+id);
}
// Actual network rail mesh: the monorail corridor omits steel rails and
// ties, whereas JFK adds its centre reaction rail. Other lanes remain rail.
for(const id of ['jfk-airtrain-2','ewr-airtrain-6']){
    sandbox.airportShared={...shared,service:{...shared.service,fleet:id}};
    run('configureRoute(airportShared);buildSignAtlas();buildScene();cameraMode("side");render()');
    assert(run('route.useNetwork'));
    const geometry=run('(()=>{const calls=[];airportGuideway((...a)=>calls.push(a),route.fleet.guideway);return JSON.stringify(calls)})()');
    assert.equal(JSON.parse(geometry).length,id==='ewr-airtrain-6'?3:1);
    assert(run('(()=>{const lane=[...route.network.lanes.values()].find(l=>l.selected);scene=[];networkRailPiece({lane,lo:0,hi:4});return scene.length>0&&scene.every(Number.isFinite)})()'));
    if(id==='ewr-airtrain-6')assert(run('(()=>{const lane=[...route.network.lanes.values()].find(l=>l.selected);scene=[];networkRailPiece({lane,lo:10,hi:14});return scene.length===3*30*STRIDE})()'),'Beam-only selected lane excludes conventional rails/ties');
}
require('./test-drive3d-fleet');

require('./test-drive3d-shared-light-rail');
events.keydown({key:'Escape',preventDefault(){}});
assert.equal(messages.at(-1).data.type,'bns-drive3d-close');
console.log('Drive 3D engine: handshake, 7 cameras, controller drag, moving lead train, red-signal protection and release, door and emergency interlocks, auto run from every departure, 5 terrain modes, long-loop streaming, invalid snapshot checks, A-line scenic geometry, graded junctions, terminal ends, SIR open cuts, NLR physical balloon branches, complete circuits from arbitrary departures, shared directed network rail meshes, paired independent station approaches, grounded station props, marked-terminal buffers, player and AI cab turnbacks, two-berth dispatch, local/express four-track station fan, consecutive express stops, partial terminals, swept train clearance, terminal scissors and persistent returning trains, physical collision protection and skipped-station door checks passed.');
