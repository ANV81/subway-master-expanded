'use strict';
const assert=require('node:assert/strict');
const model=require('../drive3d/route.js');
const close=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)<.0001;

// Read-only geometry smoke test for user-supplied saves. It deliberately
// does not assume that starter-map names, stop counts or alignments match.
module.exports=function testCustomDriveNetwork(run){
    const json=source=>JSON.parse(run('JSON.stringify('+source+')'));
    const before=json('serialize_game()');
    let runs=0,networks=0,leads=0,departures=0,platforms=0,pairedStations=0;
    function check(route){
        assert(Number.isFinite(route.total)&&route.total>0);
        if(!route.useNetwork)return;
        networks++;
        const net=route.network;
        const pieces=[...net.cells.values()].flatMap(c=>c.pieces);
        assert.equal(net.lanes.size,net.edges.reduce((n,e)=>n+e.lanes.length,0));
                for(const e of net.edges)for(const dir of [0,1]){
                    const ids=e.lanes.filter(l=>l.dir===dir).flatMap(l=>l.services);
                    assert.deepEqual(ids.slice().sort((a,b)=>a-b),e.services[dir].slice().sort((a,b)=>a-b),'Each directional service is assigned once to a physical track group');
                }
        for(const [a,b] of net.stitched){
            const u=net.lanes.get(a),v=net.lanes.get(b);
            assert(close(model.lanePose(u,u.length),model.lanePose(v,0)),route.name+' joined rail centers');
        }
        for(const lane of net.lanes.values())for(const side of [0,1]){
            const lead=lane.leads[side];
            if(!lead||lead.owner===lane)continue;
            leads++;
            for(const d of [0,lead.length*.5,lead.length]){
                const p=model.lanePose(lane,side?lane.length-d:d),q=model.lanePose(lead.owner,side?lead.owner.length-d:d);
                assert(close(p,q),route.name+' physical through lead');
            }
            assert(!pieces.some(p=>p.lane===lane&&(side?p.hi>lane.length-lead.length+1e-5:p.lo<lead.length-1e-5)),
                route.name+' duplicated shared lead mesh');
        }
        for(const st of route.turnbackStops.filter(st=>st.bufferStop)){
            assert(net.terminalBuffers.some(b=>b.node===(st.node??st.id)),route.name+' marked physical terminal buffer');
            const i=route.stops.indexOf(st);
            if(i<route.stops.length-1)assert(model.turnbackDeparture(route,i)>st.s,route.name+' cab change');
        }
        for(const node of net.pairedStationJunctions){
            pairedStations++;
            const lanes=[...net.nodes.get(node)].flatMap(i=>net.edges[i].lanes).filter(l=>l.pairedApproaches[l.from===node?0:1]);
            assert.equal(lanes.length,2,route.name+' independent station throat');
            const [a,b]=lanes,sa=a.from===node?0:1,sb=b.from===node?0:1,length=a.pairedApproaches[sa].length;
            assert.equal(length,b.pairedApproaches[sb].length);
            for(const d of [0,length/2,length]){
                const p=model.lanePose(a,sa?a.length-d:d),q=model.lanePose(b,sb?b.length-d:d);
                assert(Math.abs(Math.hypot(p.x-q.x,p.z-q.z)-4)<.005,route.name+' distinct paired tracks');
            }
            for(const st of route.visualStations.filter(s=>(s.node??s.id)===node))for(const p of route.platformPlans.get(st.s)||[]){
                for(let s=p.lo;s<=p.hi;s+=2)assert.equal(model.trackGeometryAt(route,s).layout,'double',route.name+' platforms within paired throat');
            }
        }
        if(route.platformPlans)for(const ranges of route.platformPlans.values())for(const p of ranges){
            platforms++;
            for(let s=p.lo;s<=p.hi;s+=2)assert(model.platformClear(route,s,model.platformOffsetAt(route,s,p)),route.name+' platform clearance');
        }
    }
    for(const line of before.lines.filter(l=>l.stations.length>=2)){
        for(const reverse of [false,true]){
            const args='N_lines['+line.id+'],'+reverse;
            const edges=json('trip_trace_service_route('+args+')?.map(e=>[e.from,e.to])||null');
            const snapshot=json('drive3d_snapshot('+args+')');
            if(!edges){assert.equal(snapshot,null,line.name+' unavailable direction');continue;}
            assert(snapshot,line.name+' snapshot');
            assert.deepEqual(snapshot.stops.map(s=>s.id),[edges[0][0],...edges.map(e=>e[1])]);
            const r=model.build(snapshot);check(r);runs++;
            if(r.closed){
                // Full departure coverage for complex light-rail loops;
                // sample start/middle/end of other closed services.
                const count=snapshot.stops.length-1;
                const visits=r.category==='light_rail'?Array.from({length:count},(_,i)=>i):
                    [...new Set([0,Math.floor(count/2),count-1])];
                for(const i of visits){
                    const rot=model.build(model.rotateSnapshot(snapshot,i));check(rot);departures++;
                    assert.equal(rot.stops[0].id,snapshot.stops[i].id);
                    assert.equal(rot.stops.at(-1).id,snapshot.stops[i].id);
                    assert.equal(rot.stops.length,snapshot.stops.length);
                    assert(Math.abs(rot.total-r.total)<r.total*.001+1);
                }
            }
        }
    }
    // Exercise suggested complexes in memory, never write the user's file.
    const audit=json('station_complex_audit().filter(r=>r.suggested.length>1&&!r.configured).map(r=>({id:r.id,groups:r.suggested}))');
    let reviewed=0;
    for(const entry of audit.slice(0,12)){
        run('N_stations['+entry.id+'].platform_groups='+JSON.stringify(entry.groups));
        try{
            const aliases=json('Array.from(station_complex_topology().info).filter(([id,v])=>v.station==='+entry.id+').map(([id])=>id)');
            assert.equal(aliases.length,entry.groups.length);
            for(const g of entry.groups){
                const id=g.services[0].id;
                const snap=json('drive3d_snapshot(N_lines['+id+'],false)||drive3d_snapshot(N_lines['+id+'],true)');
                if(!snap)continue;
                const visits=[...snap.stops,...snap.landmarks].filter(s=>s.id===entry.id);
                assert(visits.length&&visits.every(s=>aliases.includes(s.node)));
                model.build(snap);reviewed++;
            }
        }finally{run('delete N_stations['+entry.id+'].platform_groups');}
    }
    console.log('Custom map station complexes:',audit.length,'unconfigured multi-corridor candidates;',reviewed,'grouped service builds. PASS');
    assert.deepEqual(json('serialize_game()'),before,'Custom drive tests must not mutate saved network');
    console.log('Custom map:',runs,'directional runs;',departures,'loop departures;',networks,'shared network builds;',leads,'deduplicated leads;',pairedStations,'paired station throat checks;',platforms,'clear platform ranges. PASS');
};
