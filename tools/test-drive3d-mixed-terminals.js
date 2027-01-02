'use strict';
const assert=require('node:assert/strict'),R=require('../drive3d/route'),Ops=require('../drive3d/operations');
const pt=(x,z)=>[40.71-z/111132,-74+x/(111320*Math.cos(40.71*Math.PI/180))];
const P=[pt(0,-900),pt(0,0),pt(0,900),pt(-140,-900),pt(-140,-1800)];
const baseDesign={platform:'auto',tracks:3,labels:['1','2','3'],bearing:null,offset:0,length:0,terminalPosition:'center',terminalContinuation:'buffered'};
function mixedSnapshot({tracks=3,position='center',continuation='buffered',service=2,reverse=false,shared=false,fleet='r160-10'}={}){
 const d={...baseDesign,tracks,labels:Array.from({length:tracks},(_,i)=>String(i+1)),terminalPosition:position,terminalContinuation:continuation};
 const edges=[
  {a:0,b:1,path:[P[0],P[1]],services:shared?[[1,2],[1,2]]:[[1],[1]],...(shared?{express:[[2],[2]]}:{})},
  {a:1,b:2,path:[P[1],P[2]],services:[[1],[1]]},
  {a:3,b:1,path:[P[3],P[1]],services:shared?[[3],[3]]:[[2],[2]]},
  {a:4,b:3,path:[P[4],P[3]],services:shared?[[3],[3]]:[[2],[2]]}
 ];
 // Shared approach case: the ending service uses the dedicated slot on
 // the same edge as the through service; no independent branch needed.
 if(shared)edges.splice(2);
 let ids=service===1?[0,1,2]:shared?[0,1]:[4,3,1];
 let visits=service===1?[[0,1,0,0],[1,2,1,0]]:shared?[[0,1,0,0,1]]:[[0,1,3,0],[1,2,2,0]];
 if(reverse){ids=ids.slice().reverse();visits=visits.slice().reverse().map((v,i)=>[i,i+1,v[2],1,...v.slice(4)]);}
 return {version:1,service:{id:service,name:service===1?'Through':'Ends here',category:'subway',fleet,reverse,returns:true},
  path:ids.map(i=>P[i]),stops:ids.map((id,i)=>({id,name:'Station '+id,pointIndex:i,lat:P[id][0],lng:P[id][1],terminalLayout:id===1?'mixed':undefined})),
  terminalEnds:{start:ids[0]!==1,end:ids.at(-1)!==1},network:{explicitSharing:true,edges,visits,
  links:[[0,0,1,0],[1,1,0,1],...(!shared?[[3,0,2,0],[2,1,3,1]]:[])],
  stationServices:P.map((p,i)=>[i,i===1?[1,2]:i===0||i===2?[1]:[2]]),
  complexNodes:[[1,1,0,'mixed',d]],mixedTerminals:[[1,[2],[1]]],stationLengths:[[1,190]]}};
}
for(const settings of [{tracks:3,position:'center',continuation:'buffered'},{tracks:3,position:'outer',continuation:'buffered'},
 {tracks:4,position:'center',continuation:'buffered'},{tracks:4,position:'outer',continuation:'merge'}]){
 for(const shared of [false,true])for(const service of [1,2])for(const reverse of [false,true]){
  const snap=mixedSnapshot({...settings,shared,service,reverse}),r=R.build(snap),station=r.stops.find(st=>st.id===1),m=r.network.mixedStations.get(1);
  assert(m,'Mixed station fits '+JSON.stringify({settings,shared,service,reverse}));
  assert.equal(m.tracks.length,settings.tracks);
  const cross=R.trackGeometryAt(r,station.s);
  assert.equal(cross.rails.length,settings.tracks);
  assert(cross.rails.some(p=>Math.abs(p.x)<.1),'Selected rail is on the physical platform');
  assert(cross.rails.every((p,i)=>!i||p.x-cross.rails[i-1].x>=8.20),'Parallel rails remain spaced, not crossed or compressed');
  const plans=r.platformPlans.get(station.s);
  assert(plans.length>=2);
  assert(Math.max(...plans.map(p=>p.hi-p.lo))>=r.trainLength,'Deck fits entire selected consist');
  assert.equal(r.network.mixedBuffers.length,settings.continuation==='buffered'?settings.tracks-2:0);
  for(const ext of m.extensions.values())if(settings.continuation==='merge'){
      const owner=r.network.lanes.get(ext.mergeInto);
      const side=owner.to===1?1:0;
      const joined=R.lanePose(owner,side?owner.length-ext.length:ext.length);
      const tip=ext.curve.at(-1);
      assert(Math.hypot(tip.x-joined.x,tip.z-joined.z)<.03,'Unbuffered rail connects to the actual through track');
  }
  if(service===2){
      const p=R.networkPoseAt(r,station.s),x=-(p.x-m.origin.x)*m.dz+(p.z-m.origin.z)*m.dx;
      assert(Math.abs(x-m.primary)<.03,'Ending service uses selected center/outer berth');
      if(settings.position==='center')assert(Math.abs(x)<=4.13);
      else assert(Math.abs(x)>=12.35);
      if(!reverse){
          assert.equal(r.terminalReturn.kind,'native','No invented crossover at a shared terminal berth');
          const o=Ops.build(r),lead={s:r.runEnd,speed:0,accel:0,active:true,doors:true,doorAnim:1,dwell:.1,target:r.stops.length,finishing:true};
          const old=R.trafficPoseAt(r,lead,lead.s-r.terminalReturn.length/2);
          const player={s:r.terminalReturn.lo-20,speed:0};
          for(let i=0;i<150&&!lead.returning;i++)Ops.updateLead(o,lead,.05,player);
          assert(lead.active&&lead.returning);
          const now=R.trafficPoseAt(r,lead,lead.s-r.terminalReturn.length/2);
          assert(Math.hypot(old.x-now.x,old.z-now.z)<.05,'Cab change preserves occupied berth');
          assert(old.fx*now.fx+old.fz*now.fz<-.99);
          // Wait until return clears the native turnout and check that
          // the returning train never overlaps the next arrival.
          let released=false;
          for(let i=0;i<14000&&!lead.returnParked;i++){
            Ops.updateLead(o,lead,.05,player);
            assert(!Ops.physicalOverlap(r,player,lead));
            if(!Number.isFinite(Ops.authority(o,player.s,lead,player).stop))released=true;
            if(released)break;
          }
          assert(released,'Return clears the entrance lock');
      }
  }
 }
}
const deadEnd={version:1,service:{id:2,category:'commuter_rail',name:'Stub test',fleet:'m7-8',returns:true},
 path:[P[4],P[3],P[1]],stops:[4,3,1].map((id,i)=>({id,name:'Station '+id,pointIndex:i,lat:P[id][0],lng:P[id][1],terminalLayout:id===1?'triple':undefined})),
 terminalEnds:{start:true,end:true},network:{edges:[{a:4,b:3,path:[P[4],P[3]],services:[[2],[2]]},{a:3,b:1,path:[P[3],P[1]],services:[[2],[2]]}],
 visits:[[0,1,0,0],[1,2,1,0]],links:[[0,0,1,0],[1,1,0,1]],stationServices:[[1,[2]],[3,[2]],[4,[2]]],
 complexNodes:[[1,1,0,'triple',{...baseDesign,terminalPosition:undefined,terminalContinuation:undefined}]],stationLengths:[[1,220]]}};
const ordinary=R.build({...deadEnd,network:undefined,stops:deadEnd.stops.map(st=>({...st,terminalLayout:undefined}))});
assert(ordinary.trackEnd-ordinary.total>=ordinary.platformHalf+10,'Long commuter terminal has rail room beyond the station anchor');
assert(R.sceneAt(ordinary,ordinary.runEnd-ordinary.trainLength+2).platformEntries.length>0,'Rear of a long commuter consist remains alongside its platform');
const stub=R.build(deadEnd);
assert.equal(stub.network.terminals.get(1).count,3);
assert.equal(stub.network.terminalBuffers.filter(x=>x.node===1).length,3);
assert.equal(stub.terminalReturn.kind,'native','Three-track stub does not need a scissors crossover');
const st=stub.stops.at(-1),stubPlans=stub.platformPlans.get(st.s);
assert(Math.max(...stubPlans.map(p=>p.hi-p.lo))>=220,'Terminal deck fits the longest configured consist');
assert(R.sceneAt(stub,st.s-200).platformEntries.length>0,'Long berth is not clipped by the scene radius');
// A one-track line with no crossover turns back on its own rail and
// protects the following train, rather than disappearing or teleporting.
const singlePath=[pt(0,0),pt(0,280),pt(0,520)];
const single=R.build({version:1,service:{name:'Short single track',category:'light_rail',returns:true},path:singlePath,
 stops:singlePath.map(([lat,lng],i)=>({id:i,name:'Station '+i,pointIndex:i,lat,lng})),singleSpans:[[0,2]],terminalEnds:{start:true,end:true}});
assert.equal(single.terminalReturn.kind,'same-track');
const singleOps=Ops.build(single),lead={s:single.runEnd,speed:0,accel:0,active:true,doors:true,doorAnim:1,dwell:.1,target:3,finishing:true},player={s:220,speed:0};
for(let i=0;i<200&&!lead.returning;i++)Ops.updateLead(singleOps,lead,.05,player);
assert(lead.active&&lead.returning);
const first=R.trafficTrackS(single,lead);
for(let i=0;i<2500;i++){Ops.updateLead(singleOps,lead,.05,player);assert(!Ops.physicalOverlap(single,player,lead));}
assert(R.trafficTrackS(single,lead)<first&&R.trafficTrackS(single,lead)>=player.s+24);
assert(Ops.authority(singleOps,player.s,lead,player).stop>=player.s-.01);
console.log('Mixed terminals: 3/4 track, center/outer, buffered/merging, separate/shared approaches, both services/directions, full-length deck, native and protected single-track turnbacks passed.');

module.exports=(run,sandbox)=>{
 for(const setting of [{tracks:3,position:'center',continuation:'buffered'},{tracks:4,position:'outer',continuation:'merge'}]){
  sandbox.mixedSnap=mixedSnapshot({...setting,fleet:'legacy'});
  run('configureRoute(mixedSnap);buildSignAtlas();trafficEnabled=false;lead=null;state.s=route.total-5;state.target=route.stops.length-1;buildScene();cameraMode("front");render();updateUI()');
  assert.equal(run('route.terminalReturn.kind'),'native');
  assert.equal(run('Array.from(networkCache.values()).reduce((n,c)=>n+c.bumpers,0)'),setting.continuation==='buffered'?1:0);
  assert.match(run("$('env').textContent"),new RegExp(setting.tracks+' tracks'));
  assert(run('sceneProfile(state.s).platformEntries.length>=2'));
 }
 console.log('Mixed terminal renderer: 3/4 tracks, actual bumpers/no bumpers, decks and HUD passed.');
};
