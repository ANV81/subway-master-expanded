'use strict';
const assert=require('node:assert/strict'),model=require('../drive3d/route'),Ops=require('../drive3d/operations');
const station=100,center=[40.71,-74],coords=new Map([[station,center]]);
const labels=n=>Array.from({length:n},(_,i)=>String(i+1));
function fixture({n=6,gaps=[1,3,5],ends=Array.from({length:n},()=>['auto','auto']),assignments,arms,selected,reverse=false,level=0,bearing=90}){
    const edges=[],links=[],itineraries=new Map(),services=new Map([[station,assignments.map(a=>a[0])]]);
    for(const [id,offset,stopSide] of arms){
        const a=station+id*2,b=a+1;
        const west=[center[0]+offset,center[1]-.015],east=[center[0]+offset,center[1]+.015];
        coords.set(a,west);coords.set(b,east);
        const [_,f,r]=assignments.find(x=>x[0]===id);
        const add=(a,b,atA,atB)=>{
            const i=edges.length;edges.push({a,b,path:[coords.get(a),coords.get(b)],services:[[id],[id]],advancedSlots:[
                [{base:0,tracks:[atA?f:0,atB?f:0],services:[id]}],
                [{base:0,tracks:[atB?r:0,atA?r:0],services:[id]}]
            ]});return i;
        };
        const westEdge=stopSide==='west'?null:add(a,station,false,true),eastEdge=stopSide==='east'?null:add(station,b,true,false);
        if(westEdge!==null&&eastEdge!==null)links.push([westEdge,0,eastEdge,0],[eastEdge,1,westEdge,1]);
        const nodes=[...(westEdge!==null?[a]:[]),station,...(eastEdge!==null?[b]:[])];
        for(const node of nodes)if(node!==station)services.set(node,[id]);
        itineraries.set(id,{nodes,edges:[westEdge,eastEdge].filter(i=>i!==null)});
    }
    const it=itineraries.get(selected),nodes=reverse?it.nodes.slice().reverse():it.nodes,legs=reverse?it.edges.slice().reverse():it.edges;
    return {version:1,service:{id:selected,name:'Advanced test',bullet:'T',category:'subway',reverse,returns:true},
        path:nodes.map(i=>coords.get(i)),stops:nodes.map((id,pointIndex)=>({id,node:id,name:'Station '+id,pointIndex,lat:coords.get(id)[0],lng:coords.get(id)[1],...(id===station?{terminalLayout:'advanced',level}: {})})),
        terminalEnds:{start:nodes[0]!==station,end:nodes.at(-1)!==station},
        network:{explicitSharing:true,edges,links,visits:legs.map((i,k)=>[k,k+1,i,reverse?1:0,0]),stationServices:[...services],stationLengths:[[station,160]],
            advancedNodes:[[station,assignments,'']],complexNodes:[[station,station,level,'advanced',{platform:'auto',tracks:n,labels:labels(n),bearing,offset:0,length:0,advanced:{gaps,ends}}]]}};
}
const hoyt={assignments:[[1,1,6],[2,2,5],[3,3,4]],arms:[[1,.002],[2,0],[3,-.002]]};
for(const [id,f,r] of hoyt.assignments)for(const reverse of [false,true]){
    const route=model.build(fixture({...hoyt,selected:id,reverse}));
    const st=route.stops.find(s=>s.id===station),term=route.network.advancedStations.get(station);
    assert(term);assert.equal(term.tracks.length,6);
    const section=model.trackGeometryAt(route,st.s);
    assert.equal(section.rails.length,6);assert.equal(section.rails.find(x=>Math.abs(x.x)<.01).track,reverse?r:f);
    assert.equal(route.trackLabels.get(st.s),String(reverse?r:f));
    assert.equal(route.platformPlans.get(st.s).length,3);
    assert(route.platformPlans.get(st.s).some(p=>Math.abs(p.x)<5&&p.hi-p.lo>=route.trainLength-4));
    assert.equal(route.network.mixedBuffers.filter(b=>b.node===station).length,0);
    assert.equal(route.stops.length,3);
}
const hemp={assignments:[[1,3,4],[2,1,1],[3,2,2],[4,5,5],[5,6,6]],arms:[[1,0],[2,.003,'west'],[3,.0015,'west'],[4,-.0015,'east'],[5,-.003,'east']],
    ends:[['buffer','auto'],['buffer','auto'],['auto','auto'],['auto','auto'],['auto','buffer'],['auto','buffer']]};
for(const [id,f,r] of hemp.assignments)for(const reverse of [false,true]){
    const route=model.build(fixture({...hemp,selected:id,reverse})),st=route.stops.find(s=>s.id===station);
    assert.equal(route.trackLabels.get(st.s),String(reverse?r:f));
    assert.equal(route.network.mixedBuffers.filter(b=>b.node===station).length,4);
    assert.equal(route.platformPlans.get(st.s).length,3);
    if(id!==1){
        const start=route.stops[0].id===station;
        assert.equal((start?route.advancedStart:route.advancedEnd).track,f);
        if(!start){
            const c=route.terminalReturn;assert(c,'Advanced terminal needs a live return plan');assert.equal(c.kind,'native');
            const op=Ops.build(route),player={s:c.lo-11,speed:0},lead={s:route.total,speed:0,accel:0,active:true,doors:true,doorAnim:1,dwell:.1,target:2,finishing:true};
            const old=model.trafficPoseAt(route,lead,lead.s-c.length/2);
            for(let i=0;i<250&&!lead.returning;i++)Ops.updateLead(op,lead,.025,player);
            assert(lead.active&&lead.returning);
            const now=model.trafficPoseAt(route,lead,lead.s-c.length/2);
            assert(Math.hypot(old.x-now.x,old.z-now.z)<.03,'Same berth on cab change');
            assert(old.fx*now.fx+old.fz*now.fz<-.99);
            for(let i=0;i<10000&&!lead.returnParked;i++){
                Ops.updateLead(op,lead,.05,player);assert(!Ops.physicalOverlap(route,player,lead));
            }
            assert(lead.active&&lead.returnParked,'Train stays live on its return journey');
        }
    }
}
const merged=structuredClone(hemp);merged.ends[0][0]='merge:3';
const mergeRoute=model.build(fixture({...merged,selected:1}));
assert(mergeRoute.network.advancedStations.get(station).ends.get('1:-1').mergeInto);
assert.equal(mergeRoute.network.mixedBuffers.filter(b=>b.node===station).length,3);
const twelve=model.build(fixture({n:12,gaps:[1,3,5,7,9,11],assignments:[[1,2,11]],arms:[[1,0]],selected:1}));
assert.equal(twelve.network.advancedStations.get(station).tracks.length,12);
assert.equal(twelve.network.mixedBuffers.filter(b=>b.node===station).length,20);
// Two independent corridors at the same passenger station, with four tracks on each level.
const upper=fixture({n:4,gaps:[1,3],assignments:[[1,1,4],[2,2,3]],arms:[[1,.001],[2,-.001]],selected:1});
const lower=fixture({n:4,gaps:[1,3],assignments:[[4,1,4],[5,2,3]],arms:[[4,.001],[5,-.001]],selected:4,level:-1});
const peer=200,remap=x=>x===station?peer:x,offset=upper.network.edges.length;
upper.network.edges.push(...lower.network.edges.map(e=>({...e,a:remap(e.a),b:remap(e.b)})));
upper.network.links.push(...lower.network.links.map(([a,d,b,f,...rest])=>[a+offset,d,b+offset,f,...rest]));
upper.network.advancedNodes.push([peer,lower.network.advancedNodes[0][1],'']);
upper.network.complexNodes.push([peer,station,-1,'advanced',{...lower.network.complexNodes[0][4],bearing:90}]);
upper.network.stationServices.push(...lower.network.stationServices.map(([id,s])=>[remap(id),s]));
upper.network.stationLengths.push([peer,160]);
const stacked=model.build(upper),upperStop=stacked.stops.find(s=>s.id===station),peerLane=stacked.network.edges[offset].lanes[0];
assert.equal(stacked.network.advancedStations.size,2);
assert.equal(stacked.network.advancedStations.get(peer).tracks.length,4);
assert(model.networkGrade(stacked,peerLane,peerLane.length)<model.elevation(stacked,upperStop.s)-6,'Lower track level stays below upper level');
const invalid=structuredClone(hoyt);invalid.ends=Array.from({length:6},()=>['auto','auto']);invalid.ends[0][0]='buffer';
assert.throws(()=>model.build(fixture({...invalid,selected:1})),/conflicts with a service approach/);
console.log('Advanced directional assignments, platforms, opposite-end stubs, merged tracks and 12-track station passed.');
// Two routes along the same mapped corridor fan out to their separate
// station tracks, then rejoin the base running rails outside the station.
const share=fixture({assignments:[[1,1,6]],arms:[[1,0]],selected:1});
share.network.advancedNodes[0][1].push([2,2,5]);
share.network.stationServices=share.network.stationServices.map(([id])=>[id,[1,2]]);
for(const e of share.network.edges){
    e.services=[[1,2],[1,2]];
    e.advancedSlots[0].push({base:0,tracks:e.a===station?[2,0]:[0,2],services:[2]});
    e.advancedSlots[1].push({base:0,tracks:e.b===station?[5,0]:[0,5],services:[2]});
}
share.network.links.push([0,0,1,0,1,1],[1,1,0,1,1,1]);
for(const id of [1,2]){
    const snap=structuredClone(share);snap.service.id=id;snap.network.visits=snap.network.visits.map(v=>[...v.slice(0,4),id-1]);
    const r=model.build(snap),st=r.stops[1];
    assert.equal(r.trackLabels.get(st.s),String(id));
    assert.equal(model.trackGeometryAt(r,st.s).rails.length,6);
}
module.exports=(run,sandbox)=>{
    sandbox.advancedFixture=fixture({...hemp,selected:2,reverse:true});
    run('configureRoute(advancedFixture);buildSignAtlas();state.s=route.stops.at(-1).s-50;buildScene();cameraMode("front");render()');
    assert(run('route.advancedEnd&&route.network.advancedStations.size===1&&route.terminalReturn.kind==="native"'));
};
