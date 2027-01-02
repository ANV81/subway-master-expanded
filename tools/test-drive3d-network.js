'use strict';
const assert = require('node:assert/strict');
const model = require('../drive3d/route.js');
const opsModel = require('../drive3d/operations.js');

module.exports = function testDriveNetwork(run, window, label) {
    const json = source => JSON.parse(run('JSON.stringify('+source+')'));
    const before = json('serialize_game()');
    let runs = 0, loops = 0, connectors = 0, express = 0, matched=0, eligible=0;
    for (const line of before.lines.filter(l=>l.stations.length>=2)) {
        for (const reverse of [false,true]) {
            const args = 'N_lines['+line.id+'],'+reverse;
            const edges = json('trip_trace_service_route('+args+')?.map(e=>[e.from,e.to])||null');
            const snapshot = json('drive3d_snapshot('+args+')');
            if (!edges) { assert.equal(snapshot,null,line.name+' direction restriction'); continue; }
            assert(snapshot, line.name+' has a drivable snapshot');
            assert.deepEqual(snapshot.stops.map(s=>s.id),[edges[0][0],...edges.map(e=>e[1])],line.name+' served visits');
            assert.equal(snapshot.service.name,line.name);
            assert.equal(snapshot.service.category,line.category);
            assert.equal(snapshot.service.reverse,reverse);
            assert.equal(snapshot.service.diamond,run('is_diamond_bullet(N_lines['+line.id+'].css)'));
            const route = model.build(snapshot);
            assert.equal(route.stops.length,snapshot.stops.length);
            assert.equal(route.visualStations.length,route.stops.length+route.landmarks.length);
            for(const st of route.landmarks){
                assert(!snapshot.stops.some(stop=>stop.pointIndex===st.pointIndex),'Landmark is not a served visit');
                assert.equal(st.served,false);
                assert(!route.stopD.includes(st.s),'No extra dwell target');
            }
            assert.equal(route.terminalEnds.start,snapshot.terminalEnds.start);
            assert.equal(route.terminalEnds.end,snapshot.terminalEnds.end);
            if(route.closed)assert(!route.terminalEnds.start&&!route.terminalEnds.end);
            if(route.useNetwork){
                const net=route.network,keys=net.edges.map(e=>JSON.stringify([e.a,e.b].sort()));
                assert.equal(new Set(keys).size,keys.length,'One edge per shared physical alignment');
                assert.equal(net.lanes.size,net.edges.reduce((n,e)=>n+e.lanes.length,0));
                for(const e of net.edges)for(const dir of [0,1]){
                    const ids=e.lanes.filter(l=>l.dir===dir).flatMap(l=>l.services);
                    assert.deepEqual(ids.slice().sort((a,b)=>a-b),e.services[dir].slice().sort((a,b)=>a-b),'Each directional service is assigned once to a physical track group');
                }
                for(const [a,b] of net.stitched){
                    const from=net.lanes.get(a),to=net.lanes.get(b),p=model.lanePose(from,from.length),q=model.lanePose(to,0);
                    assert(Math.hypot(p.x-q.x,p.z-q.z)<.0001,'Connected lanes meet at a common rail center');
                    assert.equal(from.to,to.from);
                }
                for(const v of net.visits){
                    const p=model.samplesAt(route,(v.lo+v.hi)/2),q=model.lanePose(v.lane,v.lane.length/2);
                    assert(Math.hypot(p.x-q.x,p.z-q.z)<.0001,'Train follows its physical lane');
                }
            }
            if(/^AirTrain JFK(?:-Howard|-Archer)?$/.test(route.name)){
                assert(route.useNetwork,route.name+' shared-network scenery');
                const net=route.network,ports=[...net.junctions].filter(id=>typeof id==='string'&&id.startsWith('@track:'));
                assert.equal(ports.length,3,'All three expanded wye ports');
                const triangle=net.edges.filter(e=>ports.includes(e.a)&&ports.includes(e.b));
                assert.equal(triangle.length,3,'Three independently connected sides of JFK wye');
                assert(triangle.every(e=>e.lanes.length===1),'Distinct directional wye paths');
                assert(net.edges.some(e=>e.lanes.length===2&&new Set(e.services.flat()).size===3),'Inner and outer services share two opposite-direction rails');
                assert(net.edges.some(e=>e.lanes.some(l=>!l.selected)),'An actual branch outside the selected itinerary');
                for(const [a,b] of net.stitched){
                    const from=net.lanes.get(a),to=net.lanes.get(b);
                    assert(Math.abs(model.networkGrade(route,from,from.length)-model.networkGrade(route,to,0))<.01,'Continuous elevated guideway');
                }
                const rot=model.build(model.rotateSnapshot(snapshot,1));
                assert(rot.useNetwork&&rot.network.lanes.size===net.lanes.size,'Departure rotation preserves the complete local network');
                assert.equal(rot.stops[0].id,route.stops[1].id);
            }
            if(route.name==='NLR'){
                const d=route.stopD;
                assert.equal(route.singleZones.length,1,'One-way balloon loop; two-way stem');
                assert.equal(model.sceneAt(route,(d[0]+d[1])/2).layout,'double');
                assert.equal(model.sceneAt(route,(d[1]+d[2])/2).layout,'single');
                assert.equal(model.sceneAt(route,(d.at(-2)+d.at(-1))/2).layout,'double');
                assert.equal(model.sceneAt(route,(d[1]+d[2])/2).tracks.length,1);
                assert(route.separateLoop,'NLR uses two physically separated traversals, not a synthetic turnout');
                assert.equal(route.pairedZones.length,2);
                assert.equal(route.trackJunctions.length,0);
                const a=model.samplesAt(route,100),b=model.samplesAt(route,route.total-100);
                assert(Math.abs(Math.hypot(a.x-b.x,a.z-b.z)-4)<.15,'Two distinct stem rails');
                for(const j of [1,2,3,4,5,6]){
                    const rotated=model.rotateSnapshot(snapshot,j),r=model.build(rotated);
                    assert.equal(r.stops[0].id,route.stops[j].id);
                    assert.equal(r.stops.at(-1).id,route.stops[j].id);
                    assert.equal(r.stops.length,route.stops.length);
                    assert.equal(r.separateLoop,true);
                    assert.equal(r.wrapLoop,true);
                    assert.equal(r.trackStart,0);assert.equal(r.trackEnd,r.total);
                    const a=model.samplesAt(r,-10),b=model.samplesAt(r,r.total-10);
                    assert(Math.hypot(a.x-b.x,a.z-b.z)<1e-6);
                    const c=model.samplesAt(r,0),d=model.samplesAt(r,r.total);
                    assert(Math.hypot(c.x-d.x,c.z-d.z)<.05,'Physical track at the selected loop seam');
                    assert(Math.abs(r.total-route.total)<.5);
                }
            }
            if(route.name==='SIRR'){
                for(const st of route.stops.filter(st=>st.structure==='Open Cut')){
                    assert.equal(model.sceneAt(route,st.s).kind,'cut');
                    assert(!model.isUnderground(route,st.s));
                    assert(model.elevation(route,st.s)<-3);
                }
            }
            if(route.name==='A'){
                const station=(name)=>route.visualStations.find(st=>st.name.trim()===name);
                const waters=route.waterZones;
                assert.equal(waters.length,2,'A has both Jamaica Bay crossing spans');
                for(const z of waters){
                    const at=(z.lo+z.hi)/2,view=model.sceneAt(route,at);
                    assert.equal(view.kind,'water');
                    assert(model.elevation(route,at)>=4.1);
                    assert(!view.station);
                }
                const local=station('Shepherd Av'),cpw=station('72 St'),elevated=station('88 St'),midtown=station('23 St');
                for(const st of [local,cpw,midtown])assert(st&&st.served===false);
                assert.equal(model.sceneAt(route,local.s).layout,'four');
                assert.deepEqual(model.sceneAt(route,local.s).platforms,[-15.7,11.7]);
                assert.equal(model.sceneAt(route,midtown.s).layout,'four');
                assert.equal(model.sceneAt(route,cpw.s).layout,'stacked');
                const stacked=model.sceneAt(route,cpw.s);
                assert.equal(stacked.platforms.length,1);
                assert.equal(Math.sign(stacked.platforms[0]),Math.sign(stacked.tracks[1]));
                assert.equal(model.sceneAt(route,elevated.s).layout,'three');
                const heights155=station('155 St'),heights163=station('163 St - Amsterdam Av'),upper168=route.stops.find(st=>st.structureId==='A09');
                for(const st of [heights155,heights163]){
                    assert(st&&!st.served);
                    assert.equal(model.sceneAt(route,st.s).layout,'lower-express');
                    assert.equal(model.sceneAt(route,st.s).platforms.length,0);
                    assert(model.elevation(route,st.s)<-12);
                }
                assert.equal(model.sceneAt(route,upper168.s).layout,'outside-express');
                assert.deepEqual(model.sceneAt(route,upper168.s).tracks,[-19,-11.5,-7.5,0]);
                assert.deepEqual(model.sceneAt(route,upper168.s).platforms,[-15.25,-3.75]);
                assert.equal(model.separatorColumns(route,local.s-220).length,3,'All three column rows');
                assert(route.trackJunctions.some(j=>j.to.layout==='lower-express'||j.from.layout==='lower-express'));
                for(const j of route.trackJunctions){
                    const a=model.trackGeometryAt(route,j.at-1),b=model.trackGeometryAt(route,j.at+1);
                    for(const rail of a.rails){const next=b.rails.find(r=>r.id===rail.id);assert(next&&Math.hypot(next.x-rail.x,next.y-rail.y)<2);}
                    assert(a.rails.some(r=>r.id==='main'&&r.x===0&&r.y===0));
                }
                const broad=station('Broad Channel');
                assert.equal(model.sceneAt(route,broad.s).kind,'coastal');
                assert.equal(model.elevation(route,broad.s),0);
                route.terrain='surface';
                assert.equal(model.sceneAt(route,(waters[0].lo+waters[0].hi)/2).kind,'surface');
                assert.equal(model.elevation(route,(waters[0].lo+waters[0].hi)/2),0);
                route.terrain='auto';
            }
            if(route.category==='subway'||route.name==='SIRR'){matched+=route.structureMatches;eligible+=route.stops.length;}
            const ops=opsModel.build(route);
            assert(ops.limits.every(v=>Number.isFinite(v)&&v>0));
            assert(ops.envelope.every((v,i)=>Number.isFinite(v)&&v<=ops.limits[i]+1e-5));
            if(!reverse && (route.name==='1'||route.name==='7')){
                assert(route.structureMatches>route.stops.length*.7,route.name+' MTA coverage');
                assert(route.stops.some(st=>st.structure==='Subway'),route.name+' underground');
                assert(route.stops.some(st=>st.structure==='Elevated'||st.structure==='Viaduct'),route.name+' elevated');
            }
            assert(route.total>0 && route.stopD.every((s,i)=>i===0||s>route.stopD[i-1]),line.name+' route distances');
            for (const stop of snapshot.stops) {
                const p=snapshot.path[stop.pointIndex];
                assert(Math.abs(p[0]-stop.lat)<1e-7&&Math.abs(p[1]-stop.lng)<1e-7,line.name+' stop at correct coordinates: '+stop.name);
            }
            if (snapshot.service.closed) { loops++; assert.equal(snapshot.stops[0].id,snapshot.stops.at(-1).id); }
            if (line.is_connector) connectors++;
            if (snapshot.service.diamond) express++;
            runs++;
        }
    }
    // The route should use actual horizontal geometry independent of map zoom.
    const line=before.lines.find(l=>l.stations.length>=2&&!l.loop_path);
    const n=line.id, initial=json('drive3d_snapshot(N_lines['+n+'],false)');
    const oldZoom=run('map.getZoom()');
    run('map.setZoom('+ (oldZoom===13?14:13) +',{animate:false});');
    assert.deepEqual(json('drive3d_snapshot(N_lines['+n+'],false)'),initial);
    run('map.setZoom('+oldZoom+',{animate:false});');
    // Genuine reverse-direction track path, including every cubic sample.
    const reverse=json('drive3d_snapshot(N_lines['+n+'],true)');
    assert.equal(reverse.path.length,initial.path.length);
    reverse.path.forEach((p,i)=>{const q=initial.path.at(-1-i);assert(Math.abs(p[0]-q[0])+Math.abs(p[1]-q[1])<1e-10)});
    const loop=before.lines.find(l=>l.loop_path);
    if(loop) {
        const a=json('drive3d_snapshot(N_lines['+loop.id+'],false)');
        const start=a.stops.find(s=>s.id!==a.stops[0].id).id;
        const b=json('drive3d_snapshot(N_lines['+loop.id+'],false,'+start+')');
        assert.equal(b.stops[0].id,start);
        assert.equal(b.stops.at(-1).id,start);
        assert.equal(b.stops.length,a.stops.length);
    }

    // Launch via the actual game control, verify the modal/message lifecycle
    // without loading child graphics in jsdom, and confirm non-mutation.
    assert.equal(run("$('#drive3d-toggle').prop('disabled')"),false);
    run("$('#drive3d-toggle').trigger('click')");
    assert(run("trip_trace.open && trip_trace_service_mode()"));
    run("$('#trip-trace-service').val('"+n+"').trigger('change')");
    assert.equal(run("$('#trip-trace-drive').prop('disabled')"),false);
    assert.equal(run("$('#trip-trace-drive-start option').length"),initial.stops.length-1);
    const candidate=before.lines.find(l=>!l.loop_path&&l.stations.length>3);
    if(candidate){
        run("$('#trip-trace-service').val('"+candidate.id+"').trigger('change');$('#trip-trace-drive-start').val('1')");
        const station=run("$('#trip-trace-drive-start option:selected').attr('data-station')");
        run("$('#trip-trace-direction').val('reverse').trigger('change')");
        assert.equal(run("$('#trip-trace-drive-start option:selected').attr('data-station')"),station,'preserve departure across directions');
        run("$('#trip-trace-drive').trigger('click')");
        const chosen=json('drive3d_session.snapshot');
        assert.equal(chosen.service.reverse,true);
        assert.equal(String(chosen.stops[chosen.departureIndex].id),station);
        run("drive3d_close();$('#trip-trace-service').val('"+n+"').trigger('change')");
    }
    run("$('#trip-trace-drive')[0].focus();$('#trip-trace-drive').trigger('click')");
    assert(run("!!drive3d_session && $('#drive3d-dialog').prop('open')"));
    assert.equal(run('drive3d_session.snapshot.service.id'),n);
    const frame=window.document.querySelector('#drive3d-frame-host iframe');
    const viewerHtml = require('node:fs').readFileSync(require('node:path').join(__dirname, '../drive3d/index.html'), 'utf8');
    const viewerVersion = viewerHtml.match(/NETWORK DRIVE · ([\d.]+)/)?.[1];
    assert(viewerVersion, 'Viewer release must be declared');
    assert(frame, 'Drive 3D viewer iframe must exist');
    assert.equal(frame.getAttribute('src'), 'drive3d/index.html?v=' + viewerVersion, 'Viewer iframe must use its matching release URL');
    const issue=(type,origin,source)=>window.dispatchEvent(new window.MessageEvent('message',{origin,source,data:{type}}));
    issue('bns-drive3d-close','https://invalid.example',frame.contentWindow);
    assert(run('!!drive3d_session'));
    issue('bns-drive3d-close',window.location.origin,window);
    assert(run('!!drive3d_session'));
    issue('bns-drive3d-ready',window.location.origin,frame.contentWindow);
    assert(run('drive3d_session.ready'));
    issue('bns-drive3d-close',window.location.origin,frame.contentWindow);
    assert(run("!drive3d_session && !$('#drive3d-dialog').prop('open') && trip_trace.open"));
    assert.equal(window.document.querySelector('#drive3d-frame-host iframe'),null);
    assert.equal(window.document.activeElement.id,'trip-trace-drive');
    run('trip_trace_close()');
    assert.deepEqual(json('serialize_game()'),before,'Driving must not alter the save');
    console.log(label+' 3D: '+runs+' directional services ('+connectors+' connectors, '+express+' express, '+loops+' loop runs), modal and read-only save verified');
    console.log(label+' structure matching: '+matched+' / '+eligible+' subway/SIR directional station visits');
};
