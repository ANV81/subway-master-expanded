// Drive 3D is an isolated, read-only view of a selected service. Reuse the
// trip tracer's ordered rail parts rather than inventing a parallel router.
var drive3d_session = null;
var DRIVE3D_PROTOCOL = 1;
var DRIVE3D_SAMPLE_METRES = BNSTrackStandard.mapSampleMetres;

function drive3d_safe_color(value, fallback) {
    return /^#[0-9a-f]{6}$/i.test(String(value)) ? String(value) : fallback;
}

// Use the same cubic controls as the 2D route, but not the zoom-dependent
// pixel rounding and colored-line offsets used to draw the map. These are
// cartographic styling, not railway distance or lateral track positions.
function drive3d_part_sampler(part) {
    var coords = typeof part.track.getPath === 'function' ? part.track.getPath() : null;
    if (coords && coords.length === 6 && coords[0] === 'M' && coords[2] === 'C') {
        var locations = [coords[1], coords[3], coords[4], coords[5]].map(function (p) { return L.latLng(p); });
        var p = locations.map(function (ll) { return map.project(ll, 18); });
        var length = locations.slice(1).reduce(function (sum, ll, i) { return sum + ll.distanceTo(locations[i]); }, 0);
        return {length: length, position: function (fraction) {
            var t = part.reverse ? 1 - fraction : fraction, a = 1 - t;
            if (t === 0) return locations[0];
            if (t === 1) return locations[3];
            return map.unproject(L.point(
                a*a*a*p[0].x + 3*a*a*t*p[1].x + 3*a*t*t*p[2].x + t*t*t*p[3].x,
                a*a*a*p[0].y + 3*a*a*t*p[1].y + 3*a*t*t*p[2].y + t*t*t*p[3].y), 18);
        }};
    }
    var from = get_track_point(part.from).marker.getLatLng(), to = get_track_point(part.to).marker.getLatLng();
    return {length: from.distanceTo(to), position: function (t) {
        return L.latLng(from.lat + t*(to.lat-from.lat), from.lng + t*(to.lng-from.lng));
    }};
}

// Infer visual track direction from the authored network, not service names.
// A one-way balloon's retraced stem (or another shared bidirectional
// service) retains two tracks. The map does not contain surveyed track counts.
function drive3d_network_geometry(topology,category) {
    topology=topology||{node:id=>id};
    var directions = new Set(), neighbours = new Map(), interior = new Set();
    var modeNeighbours=new Map(),modeInterior=new Set();
    function key(a,b) {return JSON.stringify([a,b]);}
    function addNeighbour(a,b) {
        if(!neighbours.has(a))neighbours.set(a,new Set());
        neighbours.get(a).add(b);
    }
    N_lines.forEach(function(route) {
        if(!route || route.name==='N/A' || !Array.isArray(route.draw_map))return;
        var path=route.draw_map.map(id=>topology.node(id,route.id));
        var sameMode=get_route_category(route)===category;
        if(sameMode){
            for(var i=1;i<path.length;i++){
                var a=path[i-1],b=path[i];if(a===b)continue;
                if(!modeNeighbours.has(a))modeNeighbours.set(a,new Set());
                if(!modeNeighbours.has(b))modeNeighbours.set(b,new Set());
                modeNeighbours.get(a).add(b);modeNeighbours.get(b).add(a);
            }
            for(var i=1;i<path.length-1;i++)modeInterior.add(path[i]);
            if(loop_is_closed(route))modeInterior.add(path[0]);
        }
        // A shared station group can be a true terminal even when two
        // different approaches arrive there. Distinct before/after
        // physical edges prove a through movement. Keep internal
        // reversing visits on the established loop-terminal model.
        for(var i=1;i<path.length-1;i++)interior.add(path[i]);
        if(loop_is_closed(route)&&path.length>2&&path[0]===path.at(-1))interior.add(path[0]);
        for(var i=1;i<route.draw_map.length;i++){
            var a=route.draw_map[i-1],b=route.draw_map[i];
            if(a===b||!get_track_point(a)||!get_track_point(b))continue;
            a=topology.node(a,route.id);b=topology.node(b,route.id);
            if(loop_allows(route,false))directions.add(key(a,b));
            if(loop_allows(route,true))directions.add(key(b,a));
            addNeighbour(a,b);addNeighbour(b,a);
        }
    });
    function terminalFan(id){return category==='light_rail'?modeNeighbours.get(id)?.size>1&&!modeInterior.has(id):
        !!topology.info?.has(id)&&neighbours.get(id)?.size>1&&!interior.has(id); }
    return {
        opposite: function(a,b){return directions.has(key(b,a));},
        terminalFan,
        degree: id=>(modeNeighbours.get(id)||neighbours.get(id))?.size||0,
        stub: function(id){return (modeNeighbours.get(id)||neighbours.get(id))?.size===1;}
    };
}

// Build the physical graph from the same rendered track objects used by
// Trip Trace. A shared edge occurs once, irrespective of service count.
// Include directly sharing services, then only their connected approaches
// within a bounded distance of the selected itinerary.
function drive3d_shared_network(line, partSpans, physicalTurnbacks, topology, geometry) {
    topology=topology||{node:id=>id,info:new Map()};
    var configuredNodes=new Set(partSpans.flatMap(p=>[p.from,p.to]).filter(id=>topology.info.has(id)));
    var placedStations=new Set([...configuredNodes].map(id=>topology.info.get(id)).filter(v=>v.design?.bearing!==null&&v.design?.bearing!==undefined).map(v=>v.station));
    var displayedNodes=new Set([...topology.info].filter(([id,v])=>placedStations.has(v.station)&&v.design?.bearing!==null&&v.design?.bearing!==undefined).map(([id])=>id));
    var configuredNetwork=configuredNodes.size>0;
    var terminalNetwork=physicalTurnbacks.length>0;
    var category=get_route_category(line), selected=new Set(partSpans.map(p=>track_edge_key(p.from,p.to)));
    var candidates=N_lines.filter(function(r){return r&&r.id!==line.id&&r.name!=='N/A'&&
        get_route_category(r)===category&&Array.isArray(r.draw_map);});
    var related=candidates.filter(function(r){
        return r.draw_map.some((p,i)=>(configuredNodes.has(topology.node(p,r.id))||displayedNodes.has(topology.node(p,r.id)))||
            i&&selected.has(track_edge_key(topology.node(r.draw_map[i-1],r.id),topology.node(p,r.id))));
    });
    if(category==='light_rail'){
        // A branching light-rail system is a connected physical network,
        // not just the selected service and its immediate neighbors.
        // Include transitive shared edges and proved all-ending hubs;
        // the existing 720 m neighbourhood filter still limits rendering.
        var knownEdges=new Set(selected),knownTerminals=new Set(),included=new Set([line.id,...related.map(r=>r.id)]);
        function collect(r){r.draw_map.forEach((p,i)=>{
            var node=topology.node(p,r.id);
            if(geometry?.terminalFan(node))knownTerminals.add(node);
            if(i)knownEdges.add(track_edge_key(topology.node(r.draw_map[i-1],r.id),node));
        });}
        [line,...related].forEach(collect);
        var changed=true;
        while(changed){
            changed=false;
            for(var r of candidates){
                if(included.has(r.id))continue;
                if(!r.draw_map.some((p,i)=>knownTerminals.has(topology.node(p,r.id))||
                    i&&knownEdges.has(track_edge_key(topology.node(r.draw_map[i-1],r.id),topology.node(p,r.id)))))continue;
                included.add(r.id);related.push(r);collect(r);changed=true;
            }
        }
    }
    if(!related.length&&!terminalNetwork&&!configuredNetwork)return null;
    var graph=new Map(),nodes=new Map(),journeys=[];
    function incident(id,edge){if(!nodes.has(id))nodes.set(id,new Set());nodes.get(id).add(edge);}
    function addJourney(r,reverse){
        if(!loop_allows(r,reverse))return;
        var parts=[],path=r.draw_map;
        if(!path.every((id,i)=>get_track_point(id)?.active&&(!i||id!==path[i-1]&&r.tracks[i-1])))return;
        for(var i=1;i<path.length;i++){
            var rawA=path[i-1],rawB=path[i],track=r.tracks[i-1];
            if(rawA===rawB||!track||!get_track_point(rawA)?.active||!get_track_point(rawB)?.active)return;
            var a=topology.node(rawA,r.id),b=topology.node(rawB,r.id),key=track_edge_key(a,b);
            var edge=graph.get(key);
            if(!edge){
                edge={key,a,b,part:{from:rawA,to:rawB,track,reverse:!!r.track_reversed[i-1]},length:trip_trace_distance(rawA,rawB),services:[new Set(),new Set()],express:[new Set(),new Set()]};
                graph.set(key,edge);incident(a,key);incident(b,key);
            }
            var dir=Number((reverse?b:a)!==edge.a);
            edge.services[dir].add(r.id);parts.push({key,dir});
        }
        if(reverse)parts.reverse();
        if(parts.length)journeys.push({parts,reverse:!!reverse,closed:loop_is_closed(r),service:r.id,stops:new Set((r.stations||[]).map(id=>topology.node(id,r.id)))});
    }
    [line,...related].forEach(r=>{addJourney(r,false);addJourney(r,true);});
    // Infer express/local groups only between common served stations on
    // an actually shared, continuous directed corridor. A service identity
    // is not itself a track: the distinction requires a real skipped stop.
    if(category==='subway'){
        for(var j of journeys)for(var k of journeys){
            if(j.service===k.service)continue;
            var positions=new Map(k.parts.map((p,i)=>[p.key+':'+p.dir,i]));
            var common=-1,skipped=false,otherSkipped=false,prev=-2;
            for(var i=0;i<j.parts.length;i++){
                var p=j.parts[i],idx=positions.get(p.key+':'+p.dir),e=graph.get(p.key),from=p.dir?e.b:e.a,to=p.dir?e.a:e.b;
                if(idx===undefined||idx!==prev+1){common=-1;skipped=false;otherSkipped=false;}
                if(idx!==undefined){
                    if(j.stops.has(from)&&k.stops.has(from)){common=i;skipped=false;otherSkipped=false;}
                    if(common>=0){
                        if(k.stops.has(to)&&!j.stops.has(to))skipped=true;
                        if(j.stops.has(to)&&!k.stops.has(to))otherSkipped=true;
                        if(j.stops.has(to)&&k.stops.has(to)){
                            if(skipped&&!otherSkipped)for(var n=common;n<=i;n++)graph.get(j.parts[n].key).express[j.parts[n].dir].add(j.service);
                            common=-1;skipped=false;otherSkipped=false;
                        }
                    }
                }
                prev=idx===undefined?-2:idx;
            }
        }
        // A pair of adjacent express stops does not imply that the four
        // running tracks merge and then split again. Carry a proven partition
        // across shared directed edges with exactly the same service set.
        // Stop at changes in service membership or actual branch points;
        // do not invent extra tracks on an unshared route.
        function samePartition(a,b){return a.size===b.size&&[...a].every(id=>b.has(id));}
        var neighbours=new Map();
        for(var journey of journeys)for(var i=1;i<journey.parts.length;i++){
            var a=journey.parts[i-1],b=journey.parts[i];
            for(var [from,to] of [[a,b],[b,a]]){
                var key=from.key+':'+from.dir;
                if(!neighbours.has(key))neighbours.set(key,new Map());
                neighbours.get(key).set(to.key+':'+to.dir,to);
            }
        }
        // Fill only a common-stop gap bounded by matching evidence
        // in both directions. Do not extrapolate a four-track layout
        // indefinitely along an otherwise identical stopping pattern.
        var additions=[];
        for(var e of graph.values())for(var d=0;d<2;d++){
            if(e.express[d].size||e.services[d].size<2)continue;
            var origin=e.key+':'+d,services=e.services[d];
            var sameNeighbours=key=>[...(neighbours.get(key)?.entries()||[])].filter(([k,p])=>samePartition(services,graph.get(p.key).services[p.dir]));
            var arms=sameNeighbours(origin);
            if(arms.length!==2)continue;
            function evidence(arm){
                var previous=origin,seen=new Set([origin]);
                for(var n=0;n<24&&arm;n++){
                    var [key,p]=arm;
                    if(seen.has(key))return null;
                    seen.add(key);
                    var g=graph.get(p.key).express[p.dir];
                    if(g.size)return g.size<services.size?g:null;
                    var onward=sameNeighbours(key).filter(([k])=>k!==previous);
                    if(onward.length!==1)return null;
                    previous=key;arm=onward[0];
                }
                return null;
            }
            var first=evidence(arms[0]),last=evidence(arms[1]);
            if(first&&last&&samePartition(first,last))additions.push([e,d,first]);
        }
        for(var [e,d,g] of additions)for(var id of g)e.express[d].add(id);
        // At a four-track station fan, keep service groups separate through
        // the platform on all incident approaches. A two-track branch is
        // allowed to split into local/express just outside the station.
        for(var [node,incident] of nodes){
            if(incident.size<3||!Number.isInteger(node))continue;
            var es=[...incident].map(key=>graph.get(key));
            for(var dir=0;dir<2;dir++){
                var expressServices=new Set(),localServices=new Set();
                for(var e of es)for(var d=0;d<2;d++){
                    if(Number((d?e.a:e.b)===node)!==dir||!e.express[d].size||e.express[d].size===e.services[d].size)continue;
                    for(var id of e.services[d])(e.express[d].has(id)?expressServices:localServices).add(id);
                }
                if(!expressServices.size||!localServices.size)continue;
                // Apply only to edges sharing both actual service groups.
                for(var e of es)for(var d=0;d<2;d++){
                    if(Number((d?e.a:e.b)===node)===dir)continue;
                    var ex=[...e.services[d]].filter(id=>expressServices.has(id)),loc=[...e.services[d]].filter(id=>localServices.has(id));
                    if(ex.length&&loc.length)for(var id of ex)e.express[d].add(id);
                }
            }
        }
    }
    // An explicit sharing request is stronger than skip-stop inference.
    // Resolve connected target/reference groups per physical edge and
    // travel direction, after automatic express and station-fan inference.
    // Existing independent physical platform groups keep separate edges.
    var sharingByEdge=new Map();
    for(var r of [line,...related])for(var [i,lock] of (r.track_alignments||[]).entries()){
        if(lock.running_tracks!=='shared'||r.track_alignment_status?.[i]!==null)continue;
        for(var pair of track_alignment_shared_edges(r,lock,topology).edges){
            if(!graph.has(pair.key))continue;
            if(!sharingByEdge.has(pair.key))sharingByEdge.set(pair.key,[]);
            sharingByEdge.get(pair.key).push(pair);
        }
    }
    for(var [key,pairs] of sharingByEdge){
        var edge=graph.get(key);
        for(var d=0;d<2;d++){
            var links=new Map(),targets=new Set();
            function connect(a,b){if(!links.has(a))links.set(a,new Set());links.get(a).add(b);}
            for(var pair of pairs){
                if(!edge.services[d].has(pair.target)||!edge.services[d].has(pair.reference))continue;
                connect(pair.target,pair.reference);connect(pair.reference,pair.target);targets.add(pair.target);
            }
            var seen=new Set();
            for(var id of links.keys()){
                if(seen.has(id))continue;
                var group=[id];seen.add(id);
                for(var n=0;n<group.length;n++)for(var peer of links.get(group[n]))if(!seen.has(peer)){seen.add(peer);group.push(peer);}
                var root=group.filter(id=>!targets.has(id)).sort((a,b)=>a-b)[0]??group[0];
                var express=edge.express[d].has(root);
                for(var member of group)if(express)edge.express[d].add(member);else edge.express[d].delete(member);
            }
        }
    }
    // Mixed terminals reserve a physical berth for ending services even
    // when the approaching map edge is shared with a through service.
    // Only partition incident edges; the ordered service itineraries are
    // unchanged and will merge back into shared running tracks away from
    // the station. Explicit terminal design is stronger than auto inference.
    var mixedTerminals=[];
    for(var [node,info] of topology.info){
        var d=info.design;
        if(info.terminalLayout!=='mixed'||!d||!(d.terminalPosition||d.terminalContinuation||d.tracks>=3)||!nodes.has(node))continue;
        var ending=new Set(),through=new Set();
        for(var j of journeys){
            var visits=j.parts.map(p=>{var e=graph.get(p.key);return p.dir?e.b:e.a;});
            var last=j.parts.at(-1),e=graph.get(last.key);visits.push(last.dir?e.a:e.b);
            if(visits.slice(1,-1).includes(node)||j.closed&&visits.includes(node))through.add(j.service);
            else if(visits[0]===node||visits.at(-1)===node)ending.add(j.service);
        }
        for(var id of through)ending.delete(id);
        if(!ending.size||!through.size)continue;
        mixedTerminals.push([node,[...ending],[...through]]);
        for(var key of nodes.get(node)){
            var e=graph.get(key);
            for(var dir=0;dir<2;dir++){
                var members=[...e.services[dir]],ends=members.filter(id=>ending.has(id));
                if(ends.length&&members.some(id=>through.has(id))){
                    e.express[dir]=new Set(ends);
                }
            }
        }
    }
    var sharingNetwork=[...selected].some(key=>sharingByEdge.has(key));
    const advancedNodes=new Map([...topology.info].filter(([node,info])=>nodes.has(node)&&info.terminalLayout==='advanced'&&info.design?.advanced));
    const journeyDirections=new Map();
    if(advancedNodes.size){
        for(const j of journeys)for(const p of j.parts){
            const key=p.key+':'+p.dir+':'+j.service,dir=Number(j.reverse);
            if(journeyDirections.has(key)&&journeyDirections.get(key)!==dir)journeyDirections.set(key,-1);
            else journeyDirections.set(key,dir);
        }
    }
    const baseSlot=(edge,dir,service)=>edge.express[dir].size>0&&edge.express[dir].size<edge.services[dir].size&&edge.express[dir].has(service)?1:0;
    // Distinguish trains only where their assigned berth requires it. Away
    // from the station they retain the existing shared local/express rail.
    // The exporter never adds stops or changes the passenger itinerary.
    for(const e of graph.values()){
        if(!advancedNodes.has(e.a)&&!advancedNodes.has(e.b))continue;
        e.advancedSlots=[0,1].map(dir=>{
            const from=dir?e.b:e.a,to=dir?e.a:e.b,parts=new Map();
            for(const id of [...e.services[dir]].sort((a,b)=>a-b)){
                const direction=journeyDirections.get(e.key+':'+dir+':'+id);
                const track=node=>{const row=advancedNodes.get(node)?.assignments?.find(a=>a[0]===id);return direction===0||direction===1?row?.[direction+1]||0:0;};
                const base=baseSlot(e,dir,id),tracks=[track(from),track(to)],key=base+':'+tracks.join(':');
                if(!parts.has(key))parts.set(key,{base,tracks,services:[]});parts.get(key).services.push(id);
            }
            return [...parts.values()].sort((a,b)=>a.base-b.base||a.tracks[0]-b.tracks[0]||a.tracks[1]-b.tracks[1]);
        });
    }
    function slot(edge,dir,service){return edge.advancedSlots?edge.advancedSlots[dir].findIndex(g=>g.services.includes(service)):baseSlot(edge,dir,service);}
    // Directly shared routes can also run identically end-to-end. There
    // is no new branch mesh to draw in that case.
    var expressNetwork=[...selected].some(key=>graph.get(key)?.express.some((g,i)=>g.size>0&&g.size<graph.get(key).services[i].size));
    if(!configuredNetwork&&!terminalNetwork&&!expressNetwork&&!sharingNetwork&&!Array.from(nodes.values()).some(es=>es.size>2))return null;
    var distance=new Map(),queue=[],keep=new Set(selected);
    selected.forEach(key=>{var e=graph.get(key);if(e)for(var id of [e.a,e.b])if(!distance.has(id)){distance.set(id,0);queue.push([id,0]);}});
    for(var id of displayedNodes)if(nodes.has(id)&&!distance.has(id)){distance.set(id,0);queue.push([id,0]);}
    // The bounded relaxation is independent of map zoom and does not
    // bring unrelated crossings or entire distant suburban routes in.
    for(var q=0;q<queue.length;q++){
        var [id,d]=queue[q];
        if(d!==distance.get(id)||d>720)continue;
        for(var key of nodes.get(id)||[]){
            var e=graph.get(key),next=e.a===id?e.b:e.a,nd=d+e.length;
            keep.add(key);
            if(nd<=720&&(!distance.has(next)||nd<distance.get(next))){distance.set(next,nd);queue.push([next,nd]);}
        }
    }
    if(keep.size>2400||!configuredNetwork&&!terminalNetwork&&!expressNetwork&&!sharingNetwork&&!Array.from(keep).some(k=>!selected.has(k)))return null;
    var edges=[],index=new Map();
    for(var key of keep){
        var e=graph.get(key);if(!e)return null;
        var sampler=drive3d_part_sampler(e.part),n=Math.max(2,Math.min(4096,Math.ceil(Math.max(1,sampler.length)/DRIVE3D_SAMPLE_METRES))),path=[];
        for(var j=0;j<=n;j++){var p=sampler.position(j/n);path.push([p.lat,p.lng]);}
        index.set(key,edges.length);edges.push({a:e.a,b:e.b,path,services:e.services.map(s=>Array.from(s).sort((a,b)=>a-b)),express:e.express.map(s=>Array.from(s).sort((a,b)=>a-b)),...(e.advancedSlots?{advancedSlots:e.advancedSlots}:{})});
    }
    var visits=partSpans.map(p=>{
        var key=track_edge_key(p.from,p.to),edge=graph.get(key);
        var d=Number(p.from!==edge.a),g=slot(edge,d,line.id);
        return g?[p.lo,p.hi,index.get(key),d,g]:[p.lo,p.hi,index.get(key),d];
    });
    var links=[],seen=new Set();
    journeys.forEach(function(journey){
        var parts=journey.parts,n=parts.length,limit=journey.closed?n:n-1;
        for(var i=0;i<limit;i++){
            var a=parts[i],b=parts[(i+1)%n];
            if(a.key===b.key||!index.has(a.key)||!index.has(b.key))continue;
            var ga=slot(graph.get(a.key),a.dir,journey.service),gb=slot(graph.get(b.key),b.dir,journey.service);
            var link=ga||gb?[index.get(a.key),a.dir,index.get(b.key),b.dir,ga,gb]:[index.get(a.key),a.dir,index.get(b.key),b.dir],key=JSON.stringify(link);
            if(!seen.has(key)){seen.add(key);links.push(link);}
        }
    });
    var stationServices=new Map();
    for(var r of [line,...related])for(var raw of r.stations||[]){var id=topology.node(raw,r.id);if(!stationServices.has(id))stationServices.set(id,[]);stationServices.get(id).push(r.id);}
    return {edges,visits,links,...(sharingNetwork||mixedTerminals.length||advancedNodes.size||[...topology.info].some(([id,v])=>nodes.has(id)&&v.terminalLayout==='triple')?{explicitSharing:true}:{}),stationServices:[...stationServices],mixedTerminals,
        ...(advancedNodes.size?{advancedNodes:[...advancedNodes].map(([id,v])=>[id,v.assignments,v.advancedError||''])}:{}),
        stationLengths:[...stationServices].filter(([id])=>topology.info.has(id)).map(([id,services])=>[id,Math.max(0,...services.map(s=>drive3d_service_length(N_lines[s])))]),
        terminalFans:[...nodes.keys()].filter(id=>(['subway','light_rail'].includes(category)||topology.info.get(id)?.terminalLayout==='double')&&geometry?.terminalFan(id)&&geometry.degree(id)===nodes.get(id).size&&[...nodes.get(id)].every(key=>index.has(key))),
        complexNodes:[...topology.info].filter(([id])=>nodes.has(id)).map(([id,v])=>[id,v.station,v.level,...(v.design?[v.terminalLayout||'auto',v.design]:v.terminalLayout?[v.terminalLayout]:[])])};
}

// Terminal markings are tied to actual served itinerary visits, not just
// the first/last array elements. Returns the physical one-edge stubs.
function drive3d_mark_terminal_visits(line,stops,partSpans,network){
    // A designated terminal can be an INTERIOR visit of a closed path.
    // Preserve the authored label, distinguish a genuine retraced visit
    // from a through stop, and never put a bumper across a shared through
    // track. The same first/last visit represents the circuit seam.
    var physicalTurnbacks=[];
    if(line.loop_path && loop_is_closed(line)){
        var incoming=new Map(partSpans.map(p=>[p.hi,p])),outgoing=new Map(partSpans.map(p=>[p.lo,p]));
        stops.forEach(function(st,i){
            if(!loop_station_is_terminal(line,st.id))return;
            st.terminal=true;
            var before=i===0?partSpans[partSpans.length-1]:incoming.get(st.pointIndex),
                after=i===stops.length-1?partSpans[0]:outgoing.get(st.pointIndex);
            if(before&&after&&before.to===(st.node??st.id)&&after.from===(st.node??st.id)&&before.from===after.to){
                st.turnback=true;
                if(network.stub(st.node??st.id)){
                    st.bufferStop=true;
                    if(!physicalTurnbacks.includes(st.node??st.id))physicalTurnbacks.push(st.node??st.id);
                }
            }
        });
    }

    return physicalTurnbacks;
}

function drive3d_snapshot(line, reverse, loopStart) {
    var edges = trip_trace_service_route(line, !!reverse, loopStart);
    if (!edges || !edges.length) return null;
    var topology=typeof station_complex_topology==='function'?station_complex_topology():{node:id=>id,info:new Map()};
    var path = [], stops = [], landmarks = [], singleSpans = [], partSpans = [], network = drive3d_network_geometry(topology,get_route_category(line));
    function physical(id){var node=topology.node(id,line.id);var info=topology.info.get(node);return node===id?{}:{node,level:info.level,...(info.terminalLayout?{terminalLayout:info.terminalLayout}:{}),...(['low','high'].includes(info.design?.height)?{platformHeight:info.design.height}:{}),...(info.design?.environment&&info.design.environment!=='auto'?{environment:info.design.environment}:{})};}
    var oneWay = !!line.loop_path && line.loop_path.direction!=='both';
    function pushPosition(position) {
        var lat = Number(position.lat), lng = Number(position.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
            throw new Error('A rail path contains an invalid coordinate.');
        var last = path[path.length - 1];
        // Keep an index at each distinct geometry point. Duplicate endpoint
        // samples are expected between adjacent rendered track parts.
        if (!last || Math.abs(last[0] - lat) > 1e-10 || Math.abs(last[1] - lng) > 1e-10)
            path.push([lat, lng]);
        return path.length - 1;
    }
    function addStop(id, at) {
        var station = trip_trace_station(id);
        if (!station) throw new Error('A served station no longer exists.');
        var position = station.marker.getLatLng();
        stops.push({id: id, ...physical(id), name: String(station.name), pointIndex: at,
            lat: Number(position.lat), lng: Number(position.lng)});
    }

    try {
        edges.forEach(function (edge, i) {
            if (!edge.line || !edge.parts.length) throw new Error('Only continuous rail services can be driven.');
            edge.parts.forEach(function (part, j) {
                // Never treat a draw_map pass-through or virtual junction
                // as a station stop. Sample each existing curve directly.
                var sampler = drive3d_part_sampler(part);
                var startIndex = path.length ? path.length-1 : 0;
                var samples = Math.max(2, Math.min(4096, Math.ceil(Math.max(1, sampler.length) / DRIVE3D_SAMPLE_METRES)));
                for (var k = 0; k <= samples; k++) {
                    var index = pushPosition(sampler.position(k / samples));
                    if (i === 0 && j === 0 && k === 0) addStop(edge.from, index);
                }
                var from=topology.node(part.from,line.id),to=topology.node(part.to,line.id);
                partSpans.push({from,to,lo:startIndex,hi:path.length-1});
                if(oneWay && !network.opposite(from,to) && path.length-1>startIndex){
                    var previous=singleSpans[singleSpans.length-1];
                    if(previous && previous[1]===startIndex)previous[1]=path.length-1;
                    else singleSpans.push([startIndex,path.length-1]);
                }
                // Only actual active station endpoints, never virtual track
                // points. These are visual-only visits; not boarding stops.
                if (j < edge.parts.length - 1 && Number.isInteger(part.to)) {
                    var pass = trip_trace_station(part.to);
                    if (pass) {
                        var pos = pass.marker.getLatLng();
                        landmarks.push({id: part.to, ...physical(part.to), name: String(pass.name),
                            pointIndex: path.length - 1, lat: Number(pos.lat), lng: Number(pos.lng)});
                    }
                }
            });
            addStop(edge.to, path.length - 1);
        });
    } catch (error) {
        return null;
    }

    if (path.length < 2 || stops.some(function (stop, i) {
        return i > 0 && stop.pointIndex <= stops[i - 1].pointIndex;
    })) return null;

    // Preserve both separately traveled branches of a balloon loop. The
    // opposing stem is another real visit, not a decorative switch rail.
    var pairedSpans = [];
    if(oneWay && loop_is_closed(line) && singleSpans.length){
        var keys = new Set(partSpans.map(function(p){return JSON.stringify([p.from,p.to]);}));
        partSpans.forEach(function(p){
            if(p.hi<=p.lo||!keys.has(JSON.stringify([p.to,p.from])))return;
            var last=pairedSpans[pairedSpans.length-1];
            if(last&&last[1]===p.lo)last[1]=p.hi;
            else pairedSpans.push([p.lo,p.hi]);
        });
    }

    var physicalTurnbacks=drive3d_mark_terminal_visits(line,stops,partSpans,network);

    function physicalTerminal(st){var id=st.node??st.id,mode=topology.info.get(id)?.terminalLayout;return mode!=='through'&&mode!=='mixed'&&mode!=='open'&&(network.stub(id)||(['subway','light_rail'].includes(get_route_category(line))||mode==='double')&&network.terminalFan(id));}

    // Copy only plain serializable values. The simulator receives no Line,
    // Station, Leaflet objects, demand data, or access to game mutations.
    return {
        version: DRIVE3D_PROTOCOL,
        service: {
            id: line.id,
            name: String(line.name),
            bullet: bullet_text(line.html) || String(line.name),
            color: drive3d_safe_color(line.color_bg, '#476b87'),
            textColor: drive3d_safe_color(line.color_text, '#ffffff'),
            diamond: is_diamond_bullet(line.css),
            category: get_route_category(line),
            ...(typeof BNSDriveFleet!=='undefined'&&drive3d_fleet_id(line)!=='legacy'?{fleet:drive3d_fleet_id(line)}:{}),
            closed: loop_is_closed(line),
            returns: !loop_is_closed(line)&&loop_allows(line,false)&&loop_allows(line,true),
            reverse: !!reverse
        },
        path: path,
        stops: stops,
        landmarks: landmarks,
        singleSpans: singleSpans,
        pairedSpans: pairedSpans,
        ...(line.terrain_transitions?.length?{terrainTransitions:line.terrain_transitions.map(t=>({...t}))}:{}),
        network: drive3d_shared_network(line,partSpans,physicalTurnbacks,topology,network),
        terminalEnds: {
            start: !loop_is_closed(line) && physicalTerminal(stops[0]),
            end: !loop_is_closed(line) && physicalTerminal(stops[stops.length-1])
        }
    };
}

// Fleet choices are per saved service, not map geometry or cartographic color.
function drive3d_fleet_id(line,visited){
    if(!line)return 'legacy';
    visited=visited||new Set();
    if(visited.has(line))return 'legacy';
    visited.add(line);
    var sir=BNSDriveFleet.isSir(line.name,bullet_text(line.html)),category=get_route_category(line);
    if(BNSDriveFleet.matches(line.drive_fleet,category,sir))return line.drive_fleet;
    var parent=typeof route_category_parent==='function'?route_category_parent(line):null;
    var inherited=parent?drive3d_fleet_id(parent,visited):'legacy';
    return BNSDriveFleet.matches(inherited,category,sir)?inherited:'legacy';
}

function drive3d_service_length(line){
    if(!line||typeof BNSDriveFleet==='undefined')return 0;
    var category=get_route_category(line),sir=BNSDriveFleet.isSir(line.name,bullet_text(line.html));
    var count=sir?4:category==='airtrain'||category==='light_rail'?2:5;
    return BNSDriveFleet.consist(BNSDriveFleet.resolve(drive3d_fleet_id(line),category,sir,count)).length;
}

function drive3d_fleet_controls(){
    if(typeof BNSDriveFleet==='undefined')return;
    var field=$('#trip-trace-fleet-fields'),select=$('#trip-trace-fleet'),info=$('#trip-trace-fleet-info');
    var line=trip_trace_service_mode()?trip_trace_selected_service():null;
    field.prop('hidden',!line);select.empty().prop('disabled',!line);
    if(!line){info.text('');return;}
    var parent=route_category_parent(line),sir=BNSDriveFleet.isSir(line.name,bullet_text(line.html)),category=get_route_category(line);
    select.append($('<option>').val('').text(parent?'Inherit main line fleet':'Classic train (default)'));
    if(parent)select.append($('<option>').val('legacy').text('Classic train (override)'));
    BNSDriveFleet.options(category,sir).forEach(function(f){
        select.append($('<option>').val(f.id).text(f.label));
    });
    select.val(BNSDriveFleet.matches(line.drive_fleet,category,sir)?line.drive_fleet==='legacy'&&!parent?'':line.drive_fleet:'');
    var id=drive3d_fleet_id(line),f=BNSDriveFleet.catalog[id];
    info.text(f?BNSDriveFleet.consist(f).length.toFixed(1)+' m · '+f.vehicles+' vehicles · Detailed model preview (saved with map)':'Classic simulator train · Saved with map');
}

// This choice is for 3D only. Keep the full 2D trace itinerary unchanged.
function drive3d_departures(reset) {
    var field=$('#trip-trace-drive-departure'),select=$('#trip-trace-drive-start');
    var line=trip_trace_selected_service(), oldId=select.find('option:selected').attr('data-station'), oldIndex=select.val();
    var reverse=$('#trip-trace-direction').val()==='reverse',edges=line&&trip_trace_service_mode()?trip_trace_service_route(line,reverse):null;
    field.prop('hidden',!trip_trace_service_mode()||!edges);
    select.empty().prop('disabled',!edges);
    if(!edges)return;
    var visits=edges.map(function(edge){return edge.from;}),counts=new Map(),seen=new Map();
    visits.forEach(function(id){counts.set(id,(counts.get(id)||0)+1);});
    visits.forEach(function(id,i){
        var n=(seen.get(id)||0)+1;seen.set(id,n);
        var edge=edges[i],name=trip_trace_station(id).name;
        if(counts.get(id)>1)name+=' → '+trip_trace_station(edge.to).name;
        select.append($('<option>').val(i).attr('data-station',id).text(name));
    });
    if(!reset&&oldId!==undefined){
        var same=select.find('option').filter(function(){return $(this).attr('data-station')===oldId;});
        if(same.filter(function(){return this.value===oldIndex;}).length)select.val(oldIndex);
        else if(same.length)select.val(same.first().val());
    }
}

function drive3d_update_button() {
    drive3d_fleet_controls();
    drive3d_terrain_controls();
    var serviceMode = trip_trace_service_mode();
    $('#trip-trace-drive').prop('hidden', !serviceMode)
        .prop('disabled', !serviceMode || !trip_trace_selected_service());
}

function drive3d_show_planner() {
    if (!can_start_game() || !N_game_started) return;
    if (!trip_trace.open) trip_trace_open();
    if (!trip_trace_service_mode()) $('#trip-trace-mode').val('service').trigger('change');
    if (!trip_trace_selected_service() && N_active_line &&
        $('#trip-trace-service option').filter(function () { return this.value === String(N_active_line.id); }).length)
        $('#trip-trace-service').val(String(N_active_line.id)).trigger('change');
    drive3d_update_button();
    trip_trace_status(trip_trace_selected_service() ?
        'Select Drive in 3D to operate this service.' : trip_trace_prompt());
    document.getElementById('trip-trace-service').focus();
}

function drive3d_close(restoreFocus) {
    var session = drive3d_session;
    if (!session) return;
    // Clear the session before closing the dialog (its close event may
    // re-enter). Removing the frame stops all simulation and GPU work.
    drive3d_session = null;
    if (session.timeout !== null) clearTimeout(session.timeout);
    if (session.frame.parentNode) session.frame.parentNode.removeChild(session.frame);
    var dialog = document.getElementById('drive3d-dialog');
    if (dialog.open && typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
    document.getElementById('drive3d-load-status').textContent = '';
    if (restoreFocus !== false && session.focus && session.focus.isConnected) session.focus.focus();
}

function drive3d_open() {
    if (drive3d_session || !trip_trace.open || !trip_trace_service_mode() || !can_start_game() || !N_game_started) return;
    var line = trip_trace_selected_service();
    if (!line) { trip_trace_status('Choose a line or connector.'); return; }
    var snapshot = drive3d_snapshot(line, $('#trip-trace-direction').val() === 'reverse');
    if(snapshot){
        var choice=Number($('#trip-trace-drive-start').val());
        snapshot.departureIndex=Number.isInteger(choice)&&choice>=0&&choice<snapshot.stops.length-1?choice:0;
    }
    if (!snapshot) {
        trip_trace_status('This service does not have a complete drivable rail path.');
        return;
    }

    // Pause the existing 2D animation, if any. Preserve the marker, selected
    // service, elapsed position, map camera and all saved/build state.
    if (trip_trace.frame !== null) trip_trace_toggle_play();
    var dialog = document.getElementById('drive3d-dialog');
    var host = document.getElementById('drive3d-frame-host');
    var status = document.getElementById('drive3d-load-status');
    var frame = document.createElement('iframe');
    frame.title = 'BNS Drive 3D train simulator';
    // Keep the viewer HTML and its script graph on the same release.
    frame.src = 'drive3d/index.html?v=0.8.9';
    frame.setAttribute('allow', 'fullscreen');
    var session = {frame: frame, snapshot: snapshot, ready: false, focus: document.activeElement, timeout: null};
    drive3d_terrain_close();
    drive3d_session = session;
    status.textContent = 'Preparing 3D scenery…';
    frame.addEventListener('load', function () {
        if (drive3d_session !== session) return;
        frame.contentWindow.postMessage({type: 'bns-drive3d-load', snapshot: snapshot}, window.location.origin);
    });
    frame.addEventListener('error', function () {
        if (drive3d_session === session) status.textContent = 'The 3D viewer could not load. Return to the map and try again.';
    });
    host.appendChild(frame);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    document.getElementById('drive3d-back').focus();
    session.timeout = setTimeout(function () {
        if (drive3d_session === session && !session.ready)
            status.textContent = '3D startup is taking longer than expected. You can return to the map at any time.';
    }, 15000);
}

function initialize_drive3d() {
    var dialog = document.getElementById('drive3d-dialog');
    L.DomEvent.disableClickPropagation(dialog);
    L.DomEvent.disableScrollPropagation(dialog);
    $('#drive3d-toggle').on('click', drive3d_show_planner);
    $('#trip-trace-drive').on('click', drive3d_open);
    initialize_drive3d_terrain();
    $('#trip-trace-fleet').on('change',function(){
        var line=trip_trace_selected_service(),id=this.value;
        if(!line)return;
        if(!id)delete line.drive_fleet;
        else if(BNSDriveFleet.matches(id,get_route_category(line),BNSDriveFleet.isSir(line.name,bullet_text(line.html))))line.drive_fleet=id;
        drive3d_fleet_controls();
    });
    $('#drive3d-back').on('click', function () { drive3d_close(); });
    dialog.addEventListener('cancel', function (event) { event.preventDefault(); drive3d_close(); });
    dialog.addEventListener('close', function () { drive3d_close(); });
    window.addEventListener('message', function (event) {
        var session = drive3d_session;
        if (!session || event.origin !== window.location.origin || event.source !== session.frame.contentWindow ||
            !event.data || typeof event.data !== 'object') return;
        if (event.data.type === 'bns-drive3d-ready') {
            session.ready = true;
            if (session.timeout !== null) clearTimeout(session.timeout);
            session.timeout = null;
            document.getElementById('drive3d-load-status').textContent = '';
            session.frame.focus();
        } else if (event.data.type === 'bns-drive3d-error') {
            if (session.timeout !== null) clearTimeout(session.timeout);
            session.timeout = null;
            document.getElementById('drive3d-load-status').textContent =
                typeof event.data.message === 'string' && event.data.message
                    ? '3D could not start: ' + event.data.message
                    : '3D could not start. Return to the map and reload the game.';
        } else if (event.data.type === 'bns-drive3d-close') {
            drive3d_close();
        }
    });
}
