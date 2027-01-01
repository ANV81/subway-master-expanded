'use strict';
const assert=require('node:assert/strict'),model=require('../drive3d/route');
const point=(x,z)=>[40.7-z/111132,-74+x/(111320*Math.cos(40.7*Math.PI/180))];
// Two separately mapped through routes with a configured common platform.
const points=[point(-160,650),point(0,0),point(140,-650),point(220,650),point(-180,-650)];
const edges=[[0,1,1],[1,2,1],[3,1,2],[1,4,2]].map(([a,b,id])=>({a,b,path:[points[a],points[b]],services:[[id],[id]]}));
for(const id of [1,2])for(const reverse of [false,true]){
 const ids=id===1?[0,1,2]:[3,1,4],es=id===1?[0,1]:[2,3];
 if(reverse){ids.reverse();es.reverse();}
 const snap={version:1,service:{id,name:'Shared light rail '+id,category:'light_rail',reverse},path:ids.map(i=>points[i]),
  stops:ids.map((i,n)=>({id:i,name:'Stop '+i,pointIndex:n,lat:points[i][0],lng:points[i][1]})),
  network:{edges,visits:es.map((e,i)=>[i,i+1,e,reverse?1:0]),links:[[0,0,1,0],[1,1,0,1],[2,0,3,0],[3,1,2,1]],stationServices:[[1,[1,2]]],complexNodes:[[1,1,0,'through']]},terminalEnds:{start:true,end:true}};
 const r=model.build(snap),net=r.network,at=r.stopD[1];
 assert(net.sharedStationFans.has(1),'Independent approach pairs have a single shared station throat');
 const arms=[...net.nodes.get(1)].flatMap(i=>net.edges[i].lanes);
 assert(arms.every(l=>l.leads[l.to===1?1:0]?.length>=12));
 const noses=arms.map(l=>model.lanePose(l,l.to===1?l.length:0));
 // Exactly two track centers at the common station even with four mapped edges.
 const distinct=[];for(const p of noses)if(!distinct.some(q=>Math.hypot(p.x-q.x,p.z-q.z)<.01))distinct.push(p);
 assert.equal(distinct.length,2);
 assert(Math.abs(Math.hypot(distinct[0].x-distinct[1].x,distinct[0].z-distinct[1].z)-4)<.01);
 const plans=r.platformPlans.get(at);
 assert(plans.length>0);
 for(const p of plans)for(let s=p.lo;s<=p.hi;s+=2)assert(model.platformClear(r,s,model.platformOffsetAt(r,s,p)));
}
console.log('Configured light rail: shared platform throat, two distinct rail centers and clear platform decks in both directions passed.');
