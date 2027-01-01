'use strict';
const assert=require('node:assert/strict'),model=require('../drive3d/route');
const point=(x,z)=>[40.7-z/111132,-74+x/(111320*Math.cos(40.7*Math.PI/180))];
const coords=[point(0,700),point(0,0),point(0,-700),point(60,-700),point(0,0)];
const edges=[[0,1,1],[1,2,1],[3,4,2]].map(([a,b,id])=>({a,b,path:[coords[a],coords[b]],services:[[id],[id]]}));
const design=(platform,height,offset=0)=>({platform,height,tracks:2,labels:[],bearing:0,offset,length:100});
const fixture=(category='light_rail',height='auto',platform='side',reverse=false,network=true)=>{
 const ids=reverse?[2,1,0]:[0,1,2];
 const stops=ids.map((id,i)=>({id,name:'Curb test '+id,pointIndex:i,lat:coords[id][0],lng:coords[id][1],...(id===1&&height!=='auto'?{platformHeight:height}:{})}));
 return {version:1,service:{id:1,name:'Height test',bullet:'H',category,reverse,closed:false},path:ids.map(id=>coords[id]),stops,
  terminalEnds:{start:true,end:true},...(network?{network:{edges,links:[[0,0,1,0],[1,1,0,1]],visits:reverse?[[0,1,1,1],[1,2,0,1]]:[[0,1,0,0],[1,2,1,0]],stationServices:[[0,[1]],[1,[1]],[2,[1]],[3,[2]],[4,[2]]],
   complexNodes:[[1,1,0,'through',design(platform,height,-12)],[4,1,0,'open',design('island','low',12)]]}}:{})};
};
function profile(r){return model.sceneAt(r,r.stops[1].s);}
for(const category of ['light_rail','commuter_rail','subway','airtrain'])for(const height of ['auto','low','high'])for(const reverse of [false,true])for(const network of [false,true]){
 const route=model.build(fixture(category,height,'side',reverse,network)),p=profile(route);
 const expected=height==='auto'?(category==='light_rail'?'low':'high'):height;
 assert(p.platformEntries.length,'A clear station deck exists');
 assert(p.platformEntries.every(e=>e.height.type===expected&&e.height.deck===(expected==='low'?.59:1.14)));
 assert.equal(route.stops.length,3);
 assert.deepEqual(model.platformHeight(route,route.stops[1]),model.trackStandard.platformHeights[expected]);
 if(network)assert.equal(model.platformHeight(route,{node:4}).type,'low','The neighboring group keeps its own elevation choice');
}
for(const reverse of [false,true]){
 const a=model.build(fixture('subway','low','island',reverse)),b=model.build(fixture('subway','high','island',reverse));
 assert(profile(a).platformEntries.some(p=>p.plan.railSide==='island'));
 assert(profile(a).platformEntries.every(p=>p.height.type==='low'));
 assert.deepEqual(a.stopD,b.stopD);
 assert.deepEqual(model.trackGeometryAt(a,a.stops[1].s),model.trackGeometryAt(b,b.stops[1].s),'Platform height never changes rail geometry');
}
const bad=fixture('light_rail','auto','side',false,true);
bad.network.complexNodes[0][4].height='bogus';
assert.equal(profile(model.build(bad)).platformEntries[0].height.type,'low');
console.log('Platform height model: automatic light rail curbs, high default for other modes, explicit side/island heights, both directions, fallback and independent groups passed.');
module.exports=function(run,sandbox){
 // Ordinary at-grade/forced-surface geometry. Inspect actual vertex data,
 // not just a requested height setting. Tactile strips use material 11.
 for(const [mode,deck,top] of [['auto',.59,.61],['high',1.14,1.19]]){
  sandbox.heightSnapshot=fixture('light_rail',mode,'side',false,false);
  run('configureRoute(heightSnapshot);buildSignAtlas();state.s=stopD[1];state.target=1;lead=null;buildScene();cameraMode("front");render();updateUI()');
  assert(run('Array.from(chunkCache.values()).some(ch=>[...ch.platformDecks.values()].flat().some(r=>Math.abs(r.height-'+deck+')<.001))'));
  assert(run('Array.from(chunkCache.values()).some(ch=>{let a=ch.buffer.data;for(let i=9;i<a.length;i+=STRIDE)if(a[i]===11&&Math.abs(a[i-8]-'+top+')<.001)return true;return false})'),'The rendered tactile surface has the chosen height');
  assert(run('Array.from(chunkCache.values()).some(ch=>ch.platformObjects.some(p=>p.kind==="person"&&Math.abs(p.height-'+deck+')<.001))'));
  assert(run('Array.from(chunkCache.values()).some(ch=>ch.platformObjects.some(p=>p.kind==="sign"&&Math.abs(p.height-'+deck+')<.001))'));
  assert(run('(()=>{let old=scene;scene=[];person(state.s,4.12,1,'+deck+');let y=Infinity;for(let i=1;i<scene.length;i+=STRIDE)y=Math.min(y,scene[i]);scene=old;return Math.abs(y-('+deck+'+.02))<.001})()'),'Passenger feet are grounded on the chosen deck');
  assert.match(run("$('env').textContent"),mode==='auto'?/Low curb platform/:/High platform/);
 }
 // Other physical groups are rendered from their own height, not the
 // selected train's (high) platform. Directly inspect the neighbor mesh.
 sandbox.heightSnapshot=fixture('subway','high','island',false,true);
 run('configureRoute(heightSnapshot);buildSignAtlas();route.terrain="surface";');
 assert(run('route.network.designs.get(4).placed'));
 assert(run(`(()=>{const lane=route.network.edges[2].lanes.find(l=>l.designApproaches?.some(a=>a?.node===4&&Number.isFinite(a.platformOffset)));
  if(!lane)return false;const side=lane.designApproaches.findIndex(a=>a?.node===4&&Number.isFinite(a.platformOffset)),lo=side?lane.length-8:4,hi=lo+4;
  const old=scene;scene=[];networkRailPiece({lane,lo,hi});let top=-Infinity;
  for(let i=9;i<scene.length;i+=STRIDE)if(scene[i]===11)top=Math.max(top,scene[i-8]);scene=old;return Math.abs(top-.61)<.001})()`),'Neighboring low island tactile top is rendered at its own height');
 console.log('Platform height renderer: low/high tactile meshes, deck-grounded people and signs, and adjacent low island beside the higher group passed.');
};
