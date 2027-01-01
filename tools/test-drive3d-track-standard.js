'use strict';
const assert=require('node:assert/strict');
const model=require('../drive3d/route');
const point=(x,z)=>[40.7-z/111132,-74+x/(111320*Math.cos(40.7*Math.PI/180))];
const positions=[point(0,1000),point(0,0),point(-350,-1000),point(350,-1000)];
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const edge=(a,b,services)=>({a,b,path:[positions[a],positions[b]],services:[services,services]});
const snapshot=(ids,visits,network,category='airtrain')=>({
    version:1,service:{id:1,name:'Geometry test',bullet:'T',category},
    path:ids.map(id=>positions[id]),stops:ids.map((id,i)=>({id,name:'Station '+id,pointIndex:i,lat:positions[id][0],lng:positions[id][1]})),
    terminalEnds:{start:true,end:true},network:{...network,visits}
});
module.exports=function testTrackStandard(run,sandbox){
    // A reciprocal airport Y: the stem and each branch are connected,
    // but a train cannot travel directly from one branch to the other.
    const network={edges:[edge(0,1,[1,2]),edge(1,2,[1]),edge(1,3,[2])],
        links:[[0,0,1,0],[1,1,0,1],[0,0,2,0],[2,1,0,1]],
        stationServices:[[0,[1,2]],[1,[1,2]],[2,[1]],[3,[2]]]};
    for(const branch of [2,3])for(const reverse of [false,true]){
        const ids=reverse?[branch,1,0]:[0,1,branch],visits=reverse?[[0,1,branch-1,1],[1,2,0,1]]:[[0,1,0,0],[1,2,branch-1,0]];
        const snap=snapshot(ids,visits,network),r=model.build(snap),n=r.network,st=r.stops[1],centres=[];
        assert(n.straightStations.has(1)&&n.sharedStationFans.has(1),'Airport Y has a joint straight station throat');
        const pieces=[...n.cells.values()].flatMap(c=>c.pieces);
        for(const i of n.nodes.get(1))for(const lane of n.edges[i].lanes){
            const side=lane.to===1?1:0,at=(l,d)=>model.lanePose(l,l.to===1?l.length-d:d);
            const lead=lane.leads[side],p=at(lane,0),opp=n.edges[i].lanes.find(l=>l!==lane);
            assert(lead.length>=42&&lead.curve);
            if(!centres.some(q=>distance(p,q)<.001))centres.push(p);
            if(lead.owner!==lane){
                assert(distance(at(lane,35),at(lead.owner,35))<.001);
                assert(!pieces.some(p=>p.lane===lane&&(side?p.hi>lane.length-lead.length+.0001:p.lo<lead.length-.0001)));
            }
            let last=p;
            for(let d=5;d<lead.reach;d+=5){
                const current=at(lane,d);
                assert(Math.abs(distance(current,at(opp,d))-4)<.01);
                assert(last.fx*current.fx+last.fz*current.fz>Math.cos(8*Math.PI/180),'No abrupt heading change');
                last=current;
            }
        }
        assert.equal(centres.length,2);
        assert(Math.abs(distance(...centres)-4)<.001);
        const plans=r.platformPlans.get(st.s);
        assert.equal(plans.length,2);
        for(const p of plans){assert(p.hi-p.lo>=80);for(let s=p.lo;s<=p.hi;s+=2)assert(model.platformClear(r,s,model.platformOffsetAt(r,s,p)));}
        if(branch===2&&!reverse){
            sandbox.airportStandard=snap;
            run('configureRoute(airportStandard);buildSignAtlas();trafficEnabled=false;lead=null;state.s=route.stopD[1]-19.5;state.target=1;buildScene();cameraMode("front");for(let i=0;i<8;i++)render()');
            assert(run('route.network.sharedStationFans.has(1)&&staticCount>0'));
        }
    }
    // Fictional reciprocal light-rail network: two opposite-side arms
    // share a station with two branching arms. No configured platform
    // group or line-name exception is needed.
    const arms=[point(0,0),point(-160,-420),point(300,-420),point(-300,480),point(150,480)];
    const edgeAt=(a,b,services)=>({a,b,path:[arms[a],arms[b]],services:[services,services]});
    const fanNet={edges:[edgeAt(1,0,[1,2]),edgeAt(2,0,[3]),edgeAt(0,3,[1,3]),edgeAt(0,4,[2])],
        links:[[0,0,2,0],[2,1,0,1],[0,0,3,0],[3,1,0,1],[1,0,2,0],[2,1,1,1]],
        stationServices:[[0,[1,2,3]],[1,[1,2]],[2,[3]],[3,[1,3]],[4,[2]]]};
    for(const reverse of [false,true]){
        const ids=reverse?[3,0,1]:[1,0,3],visits=reverse?[[0,1,2,1],[1,2,0,1]]:[[0,1,0,0],[1,2,2,0]];
        const snap={...snapshot(ids,visits,fanNet,'light_rail'),path:ids.map(i=>arms[i]),
            stops:ids.map((id,i)=>({id,name:'Light rail '+id,pointIndex:i,lat:arms[id][0],lng:arms[id][1]}))};
        const r=model.build(snap),n=r.network,st=r.stops[1];
        assert(n.sharedStationFans.has(0),'Reciprocal light-rail services share a physical station throat');
        for(const e of n.edges){
            const [a,b]=e.lanes;
            const side=a.to===0?1:0,lead=a.leads[side];
            assert(lead?.curve);
            for(let d=0;d<=lead.reach;d+=2){
                const x=model.lanePose(a,side?a.length-d:d),y=model.lanePose(b,side?d:b.length-d);
                assert(Math.abs(distance(x,y)-model.trackStandard.trackSpacing)<.01,'Exact pair spacing in light-rail fan');
                if(d>=2){
                    const prev=model.lanePose(a,side?a.length-d+2:d-2);
                    assert(x.fx*prev.fx+x.fz*prev.fz>Math.cos(12*Math.PI/180),'Continuous physical heading');
                }
            }
        }
        assert(r.platformPlans.get(st.s).length>=1);
        assert(r.platformPlans.get(st.s).every(p=>p.hi-p.lo>=r.carCount*16.65));
        const ops=require('../drive3d/operations').build(r);
        assert(ops.limits.every(Number.isFinite)&&ops.envelope.every((v,i)=>v<=ops.limits[i]+1e-5));
    }
    // Separate two-arm terminal: both services end here, no legal
    // through link exists, so the shared throat has two actual buffers.
    const terminalNet={edges:[edgeAt(0,3,[1]),edgeAt(0,4,[2])],links:[],
        terminalFans:[0],stationServices:[[0,[1,2]],[3,[1]],[4,[2]]]};
    for(const reverse of [false,true]){
        const ids=reverse?[3,0]:[0,3],snap={...snapshot(ids,[[0,1,0,Number(reverse)]],terminalNet,'light_rail'),
            path:ids.map(i=>arms[i]),stops:ids.map((id,i)=>({id,name:'End '+id,pointIndex:i,lat:arms[id][0],lng:arms[id][1]}))};
        const r=model.build(snap);
        assert(r.network.terminalFans.has(0));
        assert.equal(r.network.fanBuffers.filter(b=>b.node===0).length,2);
        assert(reverse?r.fanEnd:r.fanStart);
    }
    // A two-track subway branch approaches a four-track corridor across
    // a pronounced turn. Both directions join the inner pair while the outer
    // local tracks continue on the trunk. The branch needs much more room
    // than a generic 70 m lateral blend (not tied to any real/custom map).
    const mergePoints=[point(2000,600),point(0,0),point(460,-815),point(-450,800)];
    const branchEdge=(a,b,services,express)=>({a,b,path:[mergePoints[a],mergePoints[b]],
        services:[services,services],...(express?{express:[express,express]}:{})});
    const mergeNet={edges:[branchEdge(0,1,[1]),branchEdge(2,1,[2,3],[2]),branchEdge(1,3,[1,2,3],[1,2])],
        links:[[0,0,2,0,0,1],[2,1,0,1,1,0],[1,0,2,0,0,0],[2,1,1,1,0,0],
            [1,0,2,0,1,1],[2,1,1,1,1,1]],
        stationServices:[[0,[1]],[1,[1,2,3]],[2,[2,3]],[3,[1,2,3]]]};
    for(const reverse of [false,true]){
        const ids=reverse?[3,1,0]:[0,1,3],
            visits=reverse?[[0,1,2,1,1],[1,2,0,1,0]]:[[0,1,0,0,0],[1,2,2,0,1]];
        const snap={...snapshot(ids,visits,mergeNet,'subway'),path:ids.map(i=>mergePoints[i]),
            stops:ids.map((id,i)=>({id,name:'Merge station '+id,pointIndex:i,lat:mergePoints[id][0],lng:mergePoints[id][1]}))};
        const r=model.build(snap),n=r.network,at=r.stopD[1],ops=require('../drive3d/operations').build(r);
        const [branchIn,branchOut]=[n.edges[0].lanes.find(l=>l.to===1),n.edges[0].lanes.find(l=>l.from===1)],
            [a,b]=[branchIn.leads[1],branchOut.leads[0]];
        assert(a?.curve&&b?.curve,'Mixed fan receives a fitted physical centreline');
        assert(a.reach>a.length+70&&a.reach===b.reach,'Long branch gets sufficient transition distance');
        assert.equal(a.curve,b.curve,'Opposite running directions share a single centre curve');
        assert.equal(n.edges[2].lanes.length,4,'Four-track trunk remains four-track');
        assert.equal(n.edges[0].lanes.length,2,'Branch remains two-track');
        let prev=model.lanePose(branchOut,0);
        for(let d=2;d<=a.reach+4;d+=2){
            const p=model.lanePose(branchOut,d),q=model.lanePose(branchIn,branchIn.length-d);
            assert(Math.abs(distance(p,q)-model.trackStandard.trackSpacing)<.01,'Mixed approach maintains exact pair spacing');
            assert(prev.fx*p.fx+prev.fz*p.fz>Math.cos(5*Math.PI/180),'No sudden hook at a paired mixed-fan transition');
            prev=p;
        }
        const atBranch=d=>reverse?at+d:at-d;
        for(let d=100;d<a.reach;d+=10)
            assert(require('../drive3d/operations').limitAt(ops,atBranch(d))>=10*.44704-1e-4,'Fitted approach avoids artificial 5 mph restriction');
        assert.equal(n.stitched.length,6,'No new travel movement invented');
        const pieces=[...n.cells.values()].flatMap(c=>c.pieces);
        for(const l of n.edges[1].lanes.filter(l=>l.slot===1)){
            const side=l.to===1?1:0,lead=l.leads[side];
            assert(lead?.curve);
            if(lead.owner!==l)assert(!pieces.some(p=>p.lane===l&&(side?p.hi>l.length-lead.length+.0001:p.lo<lead.length-.0001)),
                'Shared lead still renders only once');
        }
        sandbox.mixedTrackMerge=snap;
        run('configureRoute(mixedTrackMerge);buildSignAtlas();trafficEnabled=false;lead=null;state.s=route.stopD[1]'+
            (reverse?'+110;state.target=2':'-110;state.target=1')+';buildScene();cameraMode("cab");for(let i=0;i<4;i++)render()');
        assert(run('staticCount>0'),'Mixed junction generates a renderable 3D scene');
    }
    assert.equal(model.trackStandard.gauge,1.435);
    // An unshared route still tries a straight station and smooth
    // tangent transitions without changing stop distances.
    const raw=snapshot([0,1,2],[],network);
    delete raw.network;
    const fallback=model.build(raw),at=fallback.stopD[1],zone=fallback.stationCurves.find(z=>z.at===at);
    assert(zone&&zone.flat>=42);
    const a=model.samplesAt(fallback,at-40),b=model.samplesAt(fallback,at),c=model.samplesAt(fallback,at+40);
    assert(Math.abs((b.x-a.x)*(c.z-b.z)-(b.z-a.z)*(c.x-b.x))<.0001);
    // An explicit one-track terminal uses one real shared track and one
    // buffer, not a dead-end copy of the opposite rail.
    for(const reverse of [false,true]){
        const ids=reverse?[1,0]:[0,1],net={edges:[edge(0,1,[1])],links:[],stationServices:[[0,[1]],[1,[1]]],complexNodes:[[1,1,0,'single']]};
        const r=model.build(snapshot(ids,[[0,1,0,Number(reverse)]],net,'subway'));
        assert.equal(r.terminalLayouts.get(1).actual,'single');
        assert.equal(r.network.terminalBuffers.filter(b=>b.node===1).length,1);
        assert.equal(r.network.openSingleEnds.size,1);
        assert.equal(model.trackGeometryAt(r,reverse?0:r.total).layout,'single');
        if(reverse){
            assert(r.fanStart);
            assert(model.turnbackDeparture(r,0)-r.trackStart>r.carCount*16.65);
        }else{
            assert(r.fanEnd);
            assert.equal(r.trackEnd-r.total,12);
        }
        const double=model.build(snapshot(ids,[[0,1,0,Number(reverse)]],{...net,complexNodes:[[1,1,0,'double']]},'subway'));
        assert.equal(double.terminalLayouts.get(1).actual,'double');
        assert.equal(model.trackGeometryAt(double,reverse?0:double.total).layout,'double');
    }
    console.log('Track design standard: two-direction airport Y, reciprocal light-rail junction/terminal, gauge, platform clearance, smooth fallback stations and selectable open terminal layouts passed.');
};
