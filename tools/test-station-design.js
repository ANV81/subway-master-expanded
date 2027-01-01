'use strict';
const assert=require('node:assert/strict'),model=require('../drive3d/route');
const point=(x,z)=>[40.7-z/111132,-74+x/(111320*Math.cos(40.7*Math.PI/180))];
const coords=[point(0,1000),point(0,0),point(0,-1000),point(60,-1000),point(0,0)];
const edge=(a,b,id)=>({a,b,path:[coords[a],coords[b]],services:[[id],[id]]});
const d=(platform,offset,labels)=>({platform,tracks:2,labels,bearing:0,offset,length:120});
const design=d('island',-12,['7','8']),other=d('island',12,['5','6']);
const edges=[edge(0,1,1),edge(1,2,1),edge(3,4,2)],links=[[0,0,1,0],[1,1,0,1]];
function snap(reverse,platform='island'){
 const ids=reverse?[2,1,0]:[0,1,2];
 return {version:1,service:{id:1,name:'Island test',bullet:'T',category:'subway'},
  path:ids.map(id=>coords[id]),stops:ids.map((id,i)=>({id,name:'Station '+id,pointIndex:i,lat:coords[id][0],lng:coords[id][1]})),
  terminalEnds:{start:true,end:true},network:{edges,links,visits:reverse?[[0,1,1,1],[1,2,0,1]]:[[0,1,0,0],[1,2,1,0]],
   stationServices:[[0,[1]],[1,[1]],[2,[1]],[3,[2]],[4,[2]]],complexNodes:[[1,1,0,'through',{...design,platform}],[4,1,0,'open',other]]}};
}
for(const reverse of [false,true]){
 const r=model.build(snap(reverse)),st=r.stops[1],n=r.network;
 assert(n.designs.get(1).placed&&n.designs.get(4).placed,'Parallel platform groups placed independently');
 assert.equal(n.designs.get(1).actualTracks,2);
 assert.equal(n.designs.get(1).actualPlatform,'island');
 assert.equal(r.trackLabels.get(st.s),reverse?'7':'8');
 const rails=model.trackGeometryAt(r,st.s).rails;
 assert(Math.abs(rails[1].x-rails[0].x-8.24)<.001,'Island platform widens actual pair');
 const plans=r.platformPlans.get(st.s);assert.equal(plans.length,1);
 assert.equal(plans[0].railSide,'island');
 assert.equal(plans[0].hi-plans[0].lo,120);
 for(let at=plans[0].lo;at<=plans[0].hi;at+=4)assert(model.platformClear(r,at,model.platformOffsetAt(r,at,plans[0])));
 const end=(lane,node)=>model.lanePose(lane,lane.to===node?lane.length:0);
 const a=n.edges[0].lanes.map(l=>end(l,1)),b=n.edges[2].lanes.map(l=>end(l,4));
 assert(Math.abs((b[0].x+b[1].x-a[0].x-a[1].x)/2-24)<.01);
 assert(!n.fanBuffers.some(b=>b.node===4),'Unbuffered group has no fictitious buffer');
 assert(n.designedEnds.has(4));
 assert(n.stitched.every(([u,v])=>n.lanes.get(u).to===n.lanes.get(v).from),'No physical services joined merely by passenger station');
 const side=model.build(snap(reverse,'side'));
 assert.equal(side.network.designs.get(1).actualPlatform,'side');
 assert.equal(side.platformPlans.get(side.stops[1].s).length,2);
}
const constrained=snap(false);constrained.network.complexNodes[0][4]={...design,tracks:4,labels:['1','2','3','4']};
const r=model.build(constrained);
assert.equal(r.network.designs.get(1).actualTracks,2,'Requested count cannot invent connections');
assert.equal(r.network.designs.get(1).placed,false);
console.log('Station designs: two independently positioned groups, measured island/side platforms, reverse direction, track labels and bounded physical fallback passed.');
// Coney-like four independent pairs at one passenger station. The two
// approaches from the south are intentionally oblique, and two tracks
// in each group use the same geographic station marker.
const station=point(0,0),approaches=[point(-220,-1250),point(450,450),point(550,450),point(250,-1600)];
const allEdges=approaches.map((p,i)=>({a:i+10,b:i+20,path:[p,station],services:[[i+1],[i+1]]}));
const allDesigns=approaches.map((_,i)=>[i+20,99,0,i===0?'double':'open',{...d('island',[-19.5,-6.5,6.5,19.5][i],[String(8-i*2),String(7-i*2)]),length:160}]);
for(let i=0;i<4;i++)for(const reverse of [false,true]){
 const edge=allEdges[i],path=reverse?edge.path.slice().reverse():edge.path,ids=reverse?[edge.b,edge.a]:[edge.a,edge.b];
 const r=model.build({version:1,service:{id:i+1,name:'Complex '+i,bullet:'T',category:'subway'},path,
   stops:ids.map((id,k)=>({id:id===edge.b?99:id,node:id,name:'Station '+id,pointIndex:k,lat:path[k][0],lng:path[k][1]})),
   terminalEnds:{start:!reverse||i===0,end:reverse||i===0},
   network:{edges:allEdges,links:[],visits:[[0,1,i,Number(reverse)]],stationServices:allEdges.flatMap((e,k)=>[[e.a,[k+1]],[e.b,[k+1]]]),complexNodes:allDesigns}});
 assert.equal([...r.network.designs.values()].filter(g=>g.placed).length,4);
 const centres=allEdges.flatMap((e,k)=>r.network.edges[k].lanes.map(l=>model.lanePose(l,l.to===e.b?l.length:0).x)).sort((a,b)=>a-b);
 for(let j=1;j<centres.length;j++)assert(centres[j]-centres[j-1]>=3.99,'All eight tracks stay separated on the common footprint');
 assert.equal(r.network.fanBuffers.length,2,'Only buffered terminal pair has buffers');
 const node=edge.b,st=r.stops.find(s=>s.node===node),plans=r.platformPlans.get(st.s);
 assert(plans.some(p=>p.railSide==='island'&&p.hi-p.lo>=80));
}
console.log('Four-group, eight-track terminal: shared footprint, both approach sides, independent rails and only one buffered pair passed.');
