'use strict';
const assert=require('node:assert/strict');
const model=require('../drive3d/route');
const point=(x,z)=>[40.7-z/111132,-74+x/(111320*Math.cos(40.7*Math.PI/180))];
// A four-track trunk separates into two real double-track branches at a
// station. Unlike a partial terminal, all four tracks have legal through
// movements; the station footprint must not depend on the selected edge.
module.exports=function testStationJunctions(run,sandbox){
    const points=[point(0,1000),point(0,0),point(-350,-1000),point(350,-1000)];
    const edge=(a,b,ids,express)=>({a,b,path:[points[a],points[b]],services:[ids,ids],...(express?{express:[express,express]}:{})});
    const network={edges:[edge(0,1,[1,2],[2]),edge(1,2,[1]),edge(1,3,[2])],
        links:[[0,0,1,0,0,0],[1,1,0,1,0,0],[0,0,2,0,1,0],[2,1,0,1,0,1]],
        stationServices:[[0,[1,2]],[1,[1,2]],[2,[1]],[3,[2]]]};
    const build=(branch,reverse,configured=false)=>{
        const service=branch-1,slot=service-1,ids=reverse?[branch,1,0]:[0,1,branch];
        const visits=reverse?[[0,1,branch-1,1,0],[1,2,0,1,slot]]:[[0,1,0,0,slot],[1,2,branch-1,0,0]];
        return {version:1,service:{id:service,name:'Synthetic station branch '+service,bullet:'T',category:'subway',reverse},
            path:ids.map(i=>points[i]),stops:ids.map((id,i)=>({id,pointIndex:i,name:'Synthetic stop '+id,lat:points[id][0],lng:points[id][1]})),
            terminalEnds:{start:true,end:true},network:{...network,visits,...(configured?{complexNodes:[[1,1,0,'through',{platform:'side',tracks:4,labels:['1','2','3','4'],bearing:null,offset:0,length:120}]]}:{})}};
    };
    for(const branch of [2,3])for(const reverse of [false,true]){
        const snapshot=build(branch,reverse),r=model.build(snapshot),st=r.stops[1],net=r.network,throat=net.stationThroats.get(1);
        assert(throat&&throat.length>=90,'Physical platform throat reserved before the switches');
        assert.deepEqual(net.edges.map(e=>e.lanes.length),[4,2,2],'No new physical edge or phantom running lane');
        assert.equal(net.stitched.length,4,'No additional service movements');
        const plans=r.platformPlans.get(st.s);
        assert.equal(plans.length,2,'Both directional platforms exist');
        for(const p of plans){
            assert(p.hi-p.lo>=170,'Full through platform length');
            assert(Math.abs((p.lo+p.hi)/2-st.s)<.01,'Platform is centered on the station');
            for(let at=p.lo;at<=p.hi;at+=2)assert(model.platformClear(r,at,model.platformOffsetAt(r,at,p)));
        }
        for(let s=st.s-84;s<=st.s+84;s+=4){
            const geo=model.trackGeometryAt(r,s);
            assert.equal(geo.layout,'four','All four real lanes remain in the station section');
            const gaps=geo.rails.slice(1).map((q,i)=>q.x-geo.rails[i].x);
            gaps.forEach((gap,i)=>assert(Math.abs(gap-[7,4,7][i])<.03,'Stable four-track cross-section'));
        }
        const far=st.s+(reverse?-1:1)*150;
        assert.equal(model.trackGeometryAt(r,far).layout,'double','Two-track branch remains two-track beyond the station');
        for(const [a,b] of net.stitched){
            const u=net.lanes.get(a),v=net.lanes.get(b),x=model.lanePose(u,u.length),y=model.lanePose(v,0);
            assert(Math.hypot(x.x-y.x,x.z-y.z)<.001,'Joined rail endpoints remain continuous');
        }
        if(branch===2&&!reverse){
            sandbox.stationJunction=snapshot;
            run(`configureRoute(stationJunction);buildSignAtlas();trafficEnabled=false;lead=null;state.s=stopD[1];
              var stationWalls=0,stationColumns=0,oldSweep=sweptPrism,oldBox=box;
              sweptPrism=function(s,e,a,b,...rest){const before=scene.length;oldSweep(s,e,a,b,...rest);
                if(Math.abs((s+e)/2-stopD[1])<60&&rest[2]===16&&a[2]<0&&a[3]>5&&a[1]-a[0]<.5&&scene.length>before)stationWalls++;};
              box=function(s,x,y,w,h,d,...rest){const before=scene.length;oldBox(s,x,y,w,h,d,...rest);
                if(Math.abs(s-stopD[1])<60&&y===-.08&&w===.18&&h>4&&scene.length>before)stationColumns++;};
              try{buildScene();render();}finally{sweptPrism=oldSweep;box=oldBox;}`);
            assert(run('stationWalls>0&&stationColumns>0'),'Actual renderer produces walls and separator supports inside the junction');
        }
    }
    const configured=model.build(build(2,false,true));
    assert(!configured.network.stationThroats.has(1),'Explicit platform group not overwritten by auto throat');
    assert.equal(configured.network.designs.get(1).requested.length,120);
    console.log('Station junctions: centered mixed four-track platforms on both branches and directions, real track count, safe walls/supports, unchanged authored designs passed.');
};
