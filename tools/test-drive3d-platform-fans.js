'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const model=require('../drive3d/route');

// Synthetic network, not an exported user map. Four distinct approaches
// share one configured platform, two services terminate on another, and
// a third station is both a service endpoint and a physical through stop.
module.exports=function testPlatformFans(run,sandbox){
    const xy={0:[-1400,-430],1:[0,0],2:[900,0],3:[1500,-850],4:[3000,-1650],
        5:[1600,250],6:[1150,-1900],7:[2800,-1700],8:[1800,20],9:[230,-820],10:[2800,-820]};
    const points=Object.fromEntries(Object.entries(xy).map(([id,[x,z]])=>[id,[40.7-z/111132,-74+x/(111320*Math.cos(40.7*Math.PI/180))]]));
    const station=id=>({active:true,name:'Synthetic station '+id,marker:{getLatLng:()=>({lat:points[id][0],lng:points[id][1]})}});
    const paths=[[1,2,3,4],[5,3,6],[6,7],[0,1,2,8],[9,3,10]];
    const lines=paths.map((p,i)=>({id:i+1,name:'Synthetic branch '+(i+1),html:'T',category:'subway',draw_map:p,stations:p,
        tracks:p.slice(1).map(()=>({})),track_reversed:p.slice(1).map(()=>false)}));
    const topology={node:(id,service)=>id===3?service===5?1001:1000:id===6?1002:id,
        info:new Map([[1000,{station:3,level:0}],[1001,{station:3,level:-1}],[1002,{station:6,level:0}]])};
    const ctx=vm.createContext({N_lines:lines,N_stations:points,get_track_point:station,trip_trace_station:station,
        trip_trace_distance:(a,b)=>Math.hypot(xy[a][0]-xy[b][0],xy[a][1]-xy[b][1]),
        get_route_category:r=>r.category,bullet_text:()=> 'T',is_diamond_bullet:()=>false,
        track_edge_key:(a,b)=>[a,b].sort().join(':'),station_complex_topology:()=>topology,$:()=>{},window:{addEventListener(){}}});
    for(const file of ['track-standard.js','subway-loop.js','subway-trip-trace.js','subway-drive.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',file),'utf8'),ctx);
    ctx.trip_trace_station=station;
    ctx.trip_trace_distance=(a,b)=>Math.hypot(xy[a][0]-xy[b][0],xy[a][1]-xy[b][1]);
    ctx.drive3d_part_sampler=p=>({length:ctx.trip_trace_distance(p.from,p.to),position:t=>({lat:points[p.from][0]+(points[p.to][0]-points[p.from][0])*t,lng:points[p.from][1]+(points[p.to][1]-points[p.from][1])*t})});
    const snap=(id,reverse)=>{
        ctx.line=lines[id-1];ctx.reverse=reverse;
        return JSON.parse(vm.runInContext('JSON.stringify(drive3d_snapshot(line,reverse))',ctx));
    };
    const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
    const pieces=net=>[...net.cells.values()].flatMap(c=>c.pieces);
    const stationLanes=(net,node)=>[...net.nodes.get(node)].flatMap(i=>net.edges[i].lanes.map(l=>[l,l.to===node?1:0]));
    const at=(lane,side,d)=>model.lanePose(lane,side?lane.length-d:d);
    for(const id of [1,2])for(const reverse of [false,true]){
        const snapshot=snap(id,reverse),r=model.build(snapshot),n=r.network,st=r.stops.find(s=>s.id===3);
        assert(n.sharedStationFans.has(1000),'Explicitly shared platforms are joined across nonidentical map edges');
        assert.equal(n.nodes.get(1000).size,4);
        assert(!n.edges.some(e=>e.services.flat().includes(5)),'The independent platform group is not connected');
        const rails=stationLanes(n,1000),centres=[];
        for(const [lane,side] of rails){
            const lead=lane.leads[side];assert(lead?.curve,'Paired fan receives a tangent-matched turnout');
            const p=at(lane,side,0);if(!centres.some(q=>dist(p,q)<.01))centres.push(p);
            if(lead.owner!==lane){
                for(const d of [0,35,lead.length])assert(dist(at(lane,side,d),at(lead.owner,side,d))<.0001,'Exact shared throat geometry');
                assert(!pieces(n).some(p=>p.lane===lane&&(side?p.hi>lane.length-lead.length+.0001:p.lo<lead.length-.0001)),'No duplicate rail mesh through the platform');
            }
            const opp=n.edges[lane.edge].lanes.find(l=>l.dir!==lane.dir);
            for(let d=0;d<lead.reach;d+=8)assert(Math.abs(dist(at(lane,side,d),at(opp,1-side,d))-4)<.01,'Opposing rails stay at proper separation on the curve');
        }
        assert.equal(centres.length,2,'One pair of physical running lanes through the platform');
        assert(Math.abs(dist(...centres)-4)<.001);
        assert(![...n.nodes.get(1000)].some(i=>n.edges[i].separateLevels?.has(1000)));
        const plans=r.platformPlans.get(st.s);assert.equal(plans.length,2);
        for(const p of plans)assert(p.hi-p.lo>=150,'Two usable long platform ranges');
    }
    // A sharp branch from a shared two-track trunk: no hook from directly
    // interpolating between mismatched headings at the end of the lead.
    {
        const r=model.build(snap(1,false)),n=r.network,st=r.stops.find(s=>s.id===2),v=model.networkVisit(r,st.s+120),lane=v.lane,lead=lane.leads[0];
        assert(lead?.curve&&lead.reach>220,'Curved turnout has a longer transition');
        let last=at(lane,0,0);
        for(let d=5;d<=lead.reach;d+=5){
            const p=at(lane,0,d);
            assert(last.fx*p.fx+last.fz*p.fz>Math.cos(14*Math.PI/180),'No abrupt 5 m heading reversal');
            last=p;
        }
    }
    // True multi-approach terminal. Both directions and both routes use
    // exactly the same two physical buffer tips; departures fit the train.
    for(const id of [2,3])for(const reverse of [false,true]){
        const snapshot=snap(id,reverse),r=model.build(snapshot),n=r.network;
        const start=r.stops[0].id===6,st=start?r.stops[0]:r.stops.at(-1),fan=start?r.fanStart:r.fanEnd;
        assert(r.terminalEnds[start?'start':'end']&&fan,'Shared destination is a physical terminal');
        assert.equal(n.nodes.get(1002).size,2);
        const buffers=n.fanBuffers.filter(b=>b.node===1002);
        assert.equal(buffers.length,2);assert(Math.abs(dist(...buffers.map(b=>model.lanePose(b.lane,b.at)))-4)<.001);
        const cellBuffers=[...n.cells.values()].flatMap(c=>c.bumpers||[]).filter(b=>b.node===1002);
        assert.equal(cellBuffers.length,2,'The two buffers appear once in the spatial meshes');
        if(start){
            const nose=model.turnbackDeparture(r,0),scale=n.visits[0].lane.length/(n.visits[0].hi-n.visits[0].lo);
            assert(nose>0&&(nose-r.trackStart)*scale>r.carCount*16.65,'Spawn the entire departing train inside the terminal');
        }else{
            assert.equal(Math.round(r.trackEnd-r.total),26);
            assert(r.terminalReturn,'A sufficiently long clear approach supports returning traffic');
        }
        for(const p of r.platformPlans.get(st.s)){
            assert(p.lo>=r.trackStart+3&&p.hi<=r.trackEnd-3,'Platform ends before the buffers');
        }
        if(id===2&&!reverse){
            sandbox.fanTerminal=snapshot;
            run('configureRoute(fanTerminal);buildSignAtlas();trafficEnabled=false;lead=null;state.s=route.total;state.target=route.stops.length-1;buildScene();cameraMode("front");for(let i=0;i<12;i++)render()');
            assert(run('[...networkCache.values()].reduce((sum,c)=>sum+c.bumpers,0)===2'),'Both buffer blocks are streamed into the actual scene');
        }
    }
    // A terminating service does not end a through pair of rails. Beyond
    // the selected itinerary, the scenery follows the real linked branch,
    // and the renderer must not also invent a second extension.
    for(const reverse of [false,true]){
        const snapshot=snap(1,reverse),r=model.build(snapshot),n=r.network,start=!reverse;
        assert(!r.terminalEnds[start?'start':'end']);
        const extension=n[start?'before':'after'];assert(extension.length,'Real continuation outside the itinerary');
        const s=start?-60:r.total+60,v=extension[0],p=model.networkPoseAt(r,s);
        assert(dist(p,model.lanePose(v.lane,(s-v.lo)/(v.hi-v.lo)*v.lane.length))<.0001);
        assert(!n.fanBuffers.some(b=>b.node===1));
        if(reverse){
            sandbox.throughEnd=snapshot;
            run(`configureRoute(throughEnd);buildSignAtlas();trafficEnabled=false;lead=null;state.s=route.total;state.target=route.stops.length-1;
              var fallbackCount=0,savedDriveRail=driveRail;
              driveRail=function(a,b,...rest){if(a>=route.total-.0001)fallbackCount++;return savedDriveRail(a,b,...rest)};
              try{buildScene();cameraMode("front");for(let i=0;i<8;i++)render()}finally{driveRail=savedDriveRail}`);
            assert.equal(run('fallbackCount'),0,'No phantom rails beyond a through station');
        }
    }
    console.log('Configured shared station fans, tangent-matched curves, buffered terminal pairs and real through-end scenery passed.');
};
