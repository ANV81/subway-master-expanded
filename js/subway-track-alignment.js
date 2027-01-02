// Manual track alignment is geometry only. Real station IDs remain the sole
// source of service stops, demand, transfers and passenger boarding.
var N_track_points = new Map();
var track_alignment_base_maps = [];
var track_alignment_editor = {open: false, picking: null, points: [], entry: [], exit: [], chain: null, preview: null, stale_pending: null};

function get_track_point(id) {
    return N_track_points.get(id) || N_stations[id];
}

function valid_alignment_coordinate(p) {
    return p && Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
        Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
}

function virtual_track_point(p) {
    // Coordinates are keyed consistently so explicitly following another
    // route shares its exact geometry and offsets, even after a reload.
    var lat = Number(p.lat.toFixed(7)), lng = Number(p.lng.toFixed(7));
    var id = '@track:' + lat + ',' + lng;
    if (!N_track_points.has(id)) {
        var latlng = L.latLng(lat, lng);
        N_track_points.set(id, {id: id, active: true, lines: [],
            marker: {getLatLng: function () { return latlng; }, setRadius: function () {}},
            set_marker_style: function () {},
            drawmaps: function () {
                return N_lines.filter(function (line) { return line.draw_map.includes(id); })
                    .map(function (line) { return line.id; });
            }});
    }
    return id;
}

function valid_track_alignment(lock) {
    if (!lock || !Number.isInteger(lock.from) || !Number.isInteger(lock.to) ||
        lock.from < 0 || lock.to < 0 || lock.from === lock.to) return false;
    if (lock.running_tracks !== undefined && lock.running_tracks !== 'shared') return false;
    if (lock.mode === 'custom') {
        if(lock.running_tracks) return false;
        return Array.isArray(lock.waypoints) && lock.waypoints.every(valid_alignment_coordinate);
    }
    if (lock.mode === 'chain') {
        return Array.isArray(lock.sections) && lock.sections.length>0 &&
            lock.sections.every(function(section) {
                return valid_alignment_reference(section) && valid_alignment_junctions(section);
            }) && Array.isArray(lock.connectors) && lock.connectors.length===lock.sections.length+1 &&
            lock.connectors.every(function(points){return Array.isArray(points) && points.every(valid_alignment_coordinate);});
    }
    if (lock.mode !== 'follow' || !valid_alignment_reference(lock)) return false;
    // Older follow locks use the target anchors as reference anchors.
    if (!alignment_is_branch(lock)) {
        return lock.entry_waypoints === undefined && lock.exit_waypoints === undefined;
    }
    return valid_alignment_junctions(lock) &&
        Array.isArray(lock.entry_waypoints) && lock.entry_waypoints.every(valid_alignment_coordinate) &&
        Array.isArray(lock.exit_waypoints) && lock.exit_waypoints.every(valid_alignment_coordinate);
}

function valid_alignment_reference(section) {
    return section && (Number.isInteger(section.reference_id) || section.reference_id === null) &&
        typeof section.reference_name === 'string';
}

function valid_alignment_junctions(section) {
    return Number.isInteger(section.reference_from) && section.reference_from>=0 &&
        Number.isInteger(section.reference_to) && section.reference_to>=0 &&
        section.reference_from!==section.reference_to;
}

function alignment_reference_entries(lock) {
    return lock.mode==='chain' ? lock.sections : lock.mode==='follow' ? [lock] : [];
}

function alignment_is_branch(lock) {
    return lock.mode === 'follow' &&
        (lock.reference_from !== undefined || lock.reference_to !== undefined);
}

function alignment_reference_endpoints(lock) {
    return lock.reference_from !== undefined ? [lock.reference_from, lock.reference_to] : [lock.from, lock.to];
}

// Return the followed part in the user's chosen direction, regardless of
// the reference line's stored travel order. Endpoints may be stations the
// target does not visit, even if they were absent from its automatic map.
function alignment_reference_section(lock, reference_path) {
    var endpoints = alignment_reference_endpoints(lock);
    var span = reference_path && alignment_span(reference_path, endpoints[0], endpoints[1]);
    if (!span) return null;
    return span.reverse ? span.points.slice().reverse() : span.points.slice();
}

// Assemble target-to-reference approach, shared trunk and reference-to-target
// exit. The converter lets the resolver use virtual IDs and the preview use
// coordinates without mutating the network.
function alignment_follow_points(lock, reference_path, station_point, via_point) {
    var section = alignment_reference_section(lock, reference_path);
    if (!section) return null;
    var endpoints = alignment_reference_endpoints(lock);
    var entry = alignment_is_branch(lock) ? lock.entry_waypoints : [];
    var exit = alignment_is_branch(lock) ? lock.exit_waypoints : [];
    var result = section.map(station_point);
    if (lock.from !== endpoints[0]) {
        result = [station_point(lock.from)].concat(entry.map(via_point),result);
    }
    if (lock.to !== endpoints[1]) {
        result = result.concat(exit.map(via_point),[station_point(lock.to)]);
    }
    return result;
}

// One atomic replacement can follow any number of reference corridors.
// Connectors between them (and at the ends) are direct curves unless the
// user supplies geometry-only waypoints. Identical adjoining anchors are
// emitted once, not twice.
function alignment_chain_points(lock, reference_paths, station_point, via_point) {
    var result=[station_point(lock.from)], previous=lock.from;
    for(var i=0;i<lock.sections.length;i++) {
        var section=lock.sections[i], endpoints=alignment_reference_endpoints(section);
        if(endpoints.some(function(id){return !N_stations[id] || !N_stations[id].active;})) {
            return {error:'A chain junction station no longer exists.'};
        }
        var part=alignment_reference_section(section,reference_paths[i]);
        if(!part) return {error:'Reference '+section.reference_name+' no longer passes both junctions.'};
        var gap=lock.connectors[i];
        if(previous===endpoints[0]) {
            if(gap.length) return {error:'Remove via points between identical junctions.'};
            result=result.concat(part.slice(1).map(station_point));
        } else result=result.concat(gap.map(via_point),part.map(station_point));
        previous=endpoints[1];
    }
    var final_gap=lock.connectors[lock.sections.length];
    if(previous===lock.to) {
        if(final_gap.length) return {error:'Remove via points between identical junctions.'};
    } else result=result.concat(final_gap.map(via_point),[station_point(lock.to)]);
    return {points:result};
}

function alignment_reference(line, lock) {
    var reference = lock.reference_id === null ? null : N_lines[lock.reference_id];
    return reference && reference !== line && reference.name !== 'N/A' &&
        reference.name === lock.reference_name ? reference : null;
}

function alignment_span(path, from, to) {
    var a = path.indexOf(from), b = path.indexOf(to);
    if (a < 0 || b < 0 || a === b) return null;
    var start = Math.min(a,b), end = Math.max(a,b);
    return {start: start, end: end, reverse: a > b, points: path.slice(start,end+1)};
}

function alignment_edge_cost(a,b,pos) {
    var p=get_track_point(a).marker.getLatLng(),q=get_track_point(b).marker.getLatLng();
    return p.distanceTo(pos)+pos.distanceTo(q)-p.distanceTo(q);
}

// Insert into the served-stop order along the actual aligned route rather
// than a straight chord between its sparse endpoints.
function alignment_station_insertion_index(line,sid) {
    if (line.loop_path || !line.track_alignments.length || line.draw_map.length<2 ||
        line.draw_map.some(function(id){return !get_track_point(id);})) return null;
    var path=line.draw_map, index=path.indexOf(sid);
    if(index<0) {
        var pos=N_stations[sid].marker.getLatLng(), best=get_track_point(path[0]).marker.getLatLng().distanceTo(pos);
        index=0;
        for(var i=1;i<path.length;i++){
            var cost=alignment_edge_cost(path[i-1],path[i],pos);
            if(cost<best){best=cost;index=i;}
        }
        if(get_track_point(path[path.length-1]).marker.getLatLng().distanceTo(pos)<best)index=path.length;
    }
    return index;
}

function alignment_station_insertion_pos(line,sid) {
    var index=alignment_station_insertion_index(line,sid);
    if(index===null)return null;
    var path=line.draw_map;
    for(var i=index;i<path.length;i++){
        var served=line.stations.indexOf(path[i]);
        if(served>=0)return served;
    }
    return line.stations.length;
}

// Remember the order of active target anchors, including pass-through
// stations. An infill stop can split the automatic donor stretch that
// originally contributed those anchors; the authored alignment must survive.
function alignment_remember_anchor_order(line,path) {
    if(line.loop_path || !line.track_alignments.length || !Array.isArray(path))return;
    var anchors=new Set(line.track_alignments.flatMap(function(lock){return [lock.from,lock.to];}));
    var served=new Set(line.stations);
    var order=path.filter(function(id){return Number.isInteger(id)&&(served.has(id)||anchors.has(id));});
    var stops=order.filter(function(id){return served.has(id);});
    if(stops.length!==line.stations.length||stops.some(function(id,i){return id!==line.stations[i];}))return;
    if(Array.from(anchors).some(function(id){return !order.includes(id);}))return;
    line.alignment_anchor_order=order;
}

// Recover only missing, still-active authored anchors between surviving
// neighbors. Never resurrect a deleted station or extend past the termini.
function alignment_restore_anchors(line) {
    if(line.loop_path || !line.track_alignments.length)return;
    var path=line.draw_map,order=line.alignment_anchor_order;
    var anchors=new Set(line.track_alignments.flatMap(function(lock){return [lock.from,lock.to];}));
    for(var i=0;i<order.length;i++){
        var id=order[i];
        if(!anchors.has(id)||path.includes(id)||!N_stations[id]||!N_stations[id].active)continue;
        var left=-1,right=-1;
        for(var j=i-1;j>=0;j--){left=path.indexOf(order[j]);if(left>=0)break;}
        for(var j=i+1;j<order.length;j++){right=path.indexOf(order[j]);if(right>=0)break;}
        if(left<0||right<=left)continue;
        var pos=N_stations[id].marker.getLatLng(),best=Infinity,index=-1;
        for(var j=left+1;j<=right;j++){
            var cost=alignment_edge_cost(path[j-1],path[j],pos);
            if(cost<best){best=cost;index=j;}
        }
        if(index>=0)path.splice(index,0,id);
    }
}

// Keep the reference corridor/waypoints and subdivide only the edges that
// need newly served stops. Existing ordered visits may never be reordered.
function alignment_insert_stops(line,points,before,after) {
    var cursor=0;
    for(var id of after) {
        cursor=before.indexOf(id,cursor);
        if(cursor<0)return null;
        cursor++;
    }
    points=points.slice();
    var roots=points.slice(1).map(function(p,i){return {from:points[i],to:p};}),splits=[];
    for(var i=0;i<before.length;i++){
        var sid=before[i];
        if(points.includes(sid))continue;
        var left=i?points.indexOf(before[i-1]):0,right=points.length-1;
        for(var j=i+1;j<before.length;j++){
            var next=points.indexOf(before[j]);
            if(next>=0){right=next;break;}
        }
        if(left<0||right<=left)return null;
        var best=Infinity,index=-1,pos=N_stations[sid].marker.getLatLng();
        for(var j=left+1;j<=right;j++){
            var cost=alignment_edge_cost(points[j-1],points[j],pos);
            if(cost<best){best=cost;index=j;}
        }
        if(index<0)return null;
        var root=roots[index-1];
        if(line.alignment_infill.includes(sid)){
            splits.push({from:root.from,to:root.to,station:sid});
            roots.splice(index-1,1,root,root);
        }else{
            // An existing-station diversion belongs only to this service.
            roots.splice(index-1,1,{from:points[index-1],to:sid},{from:sid,to:points[index]});
        }
        points.splice(index,0,sid);
    }
    return {points:points,splits:splits};
}

// New physical infill stops also subdivide the same edge on paths sharing
// it, without giving those services a new passenger stop. Group proposals
// by the original edge so independent additions can coexist.
function alignment_share_infill(results,splits) {
    var groups=new Map();
    splits.forEach(function(split){
        var key=track_edge_key(split.from,split.to);
        if(!groups.has(key))groups.set(key,{from:split.from,to:split.to,stations:new Set()});
        groups.get(key).stations.add(split.station);
    });
    groups.forEach(function(group){
        var a=get_track_point(group.from).marker.getLatLng(),b=get_track_point(group.to).marker.getLatLng();
        var scale=Math.cos(a.lat*Math.PI/180),dy=b.lat-a.lat,dx=(b.lng-a.lng)*scale;
        function progress(id){
            var p=N_stations[id].marker.getLatLng();
            return (p.lat-a.lat)*dy+(p.lng-a.lng)*scale*dx;
        }
        var ordered=Array.from(group.stations).sort(function(a,b){return progress(a)-progress(b)||a-b;});
        results.forEach(function(path,id){
            var points=path.slice();
            for(var i=0;i<points.length-1;i++){
                var forward=points[i]===group.from;
                if(!forward&&points[i]!==group.to)continue;
                var end=forward?group.to:group.from,j=i+1;
                while(j<points.length&&group.stations.has(points[j]))j++;
                if(points[j]!==end)continue;
                var middle=points.slice(i+1,j),outside=new Set(path.filter(function(p){return !middle.includes(p);}));
                var candidate=(forward?ordered:ordered.slice().reverse()).filter(function(sid){return !outside.has(sid)||middle.includes(sid);});
                var current=candidate.filter(function(sid){return middle.includes(sid);});
                if(current.length!==middle.length||current.some(function(sid,k){return sid!==middle[k];}))continue;
                points.splice(i+1,middle.length,...candidate);
                i+=candidate.length;
            }
            results.set(id,points);
        });
    });
}

function alignment_dependency_reaches(start, target) {
    var pending = [start], visited = new Set();
    while (pending.length) {
        var line = pending.pop();
        if (line.id === target.id) return true;
        if (visited.has(line.id)) continue;
        visited.add(line.id);
        if(line.loop_path)continue; // Explicit paths do not resolve dormant alignment locks.
        (line.track_alignments || []).forEach(function (lock) {
            alignment_reference_entries(lock).forEach(function(section){
                var reference=alignment_reference(line,section);
                if(reference) pending.push(reference);
            });
        });
    }
    return false;
}

// Produce a replacement in target drawing order. A lock may begin or end at
// an existing pass-through station; it may not erase or reorder served stops.
function alignment_replacement(line, path, lock, reference_paths, strict) {
    var span = alignment_span(path, lock.from, lock.to);
    if (!span || !N_stations[lock.from] || !N_stations[lock.to] ||
        !N_stations[lock.from].active || !N_stations[lock.to].active) {
        return {error: 'An anchor no longer exists on the automatic route.'};
    }
    var points;
    if (lock.mode === 'chain') {
        var chain=alignment_chain_points(lock,reference_paths,function(id){return id;},virtual_track_point);
        if(chain.error) return chain;
        points=chain.points;
        if(span.reverse) points.reverse();
    } else if (lock.mode === 'follow') {
        var endpoints = alignment_reference_endpoints(lock);
        if (endpoints.some(function(id){return !N_stations[id] || !N_stations[id].active;})) {
            return {error:'A reference junction station no longer exists.'};
        }
        if (alignment_is_branch(lock) &&
            (lock.from === endpoints[0] && lock.entry_waypoints.length ||
             lock.to === endpoints[1] && lock.exit_waypoints.length)) {
            return {error:'Remove waypoints where the target and reference anchors are the same.'};
        }
        points = alignment_follow_points(lock,reference_paths[0],function(id){return id;},virtual_track_point);
        if (!points) return {error:'Reference no longer passes both junctions.'};
        if (span.reverse) points.reverse();
    } else {
        points = [lock.from].concat(lock.waypoints.map(virtual_track_point), [lock.to]);
        if (span.reverse) points.reverse();
    }
    var served = new Set(line.stations);
    var before = span.points.filter(function (id) { return served.has(id); });
    var after = points.filter(function (id) { return served.has(id); });
    var splits=[];
    if (before.length !== after.length || before.some(function (id,i) { return id !== after[i]; })) {
        var infill=!strict&&alignment_insert_stops(line,points,before,after);
        if (!infill) return {error:'This path would skip or reorder a served station. Split the alignment at that stop.'};
        points=infill.points;splits=infill.splits;
    }
    var outside = new Set(path.slice(0,span.start).concat(path.slice(span.end+1)));
    if (new Set(points).size !== points.length || points.some(function (id) {
        var p = get_track_point(id);
        return outside.has(id) || !p || !p.active;
    })) return {error:'This path repeats a point or crosses the same route out of order.'};
    return {span:span, points:points, splits:splits};
}

function alignment_overlaps(a,b) {
    return a.start < b.end && b.start < a.end;
}

// Resolve manually selected references after automatic inheritance, so a
// divergent custom path affects only its author and explicit followers.
// The unmodified automatic maps remain available for anchor selection.
function apply_manual_track_alignments(strict_line,strict_lock) {
    N_track_points = new Map();
    N_lines.forEach(alignment_restore_anchors);
    track_alignment_base_maps = N_lines.map(function (line) { return line.draw_map.slice(); });
    var results = new Map(),splits=[];
    function resolve(line) {
        if (results.has(line.id)) return results.get(line.id);
        var explicit=loop_resolve_path(line);
        if(explicit){line.track_alignment_status=[];results.set(line.id,explicit);return explicit;}
        var path = track_alignment_base_maps[line.id].slice(), occupied = [];
        line.track_alignment_status = [];
        (line.track_alignments || []).forEach(function (lock) {
            var failure = function (message) {
                line.track_alignment_status.push(message + ' Automatic alignment used for this section.');
            };
            var interval = alignment_span(track_alignment_base_maps[line.id], lock.from, lock.to);
            if (!interval) { failure('An anchor is missing.'); return; }
            if (occupied.some(function (other) { return alignment_overlaps(other,interval); })) {
                failure('Alignment sections overlap.'); return;
            }
            var references=alignment_reference_entries(lock).map(function(section){return alignment_reference(line,section);});
            if(references.some(function(reference){return !reference;})) {
                failure('Reference route is unavailable.'); return;
            }
            if(references.some(function(reference){return alignment_dependency_reaches(reference,line);})) {
                failure('Circular route references are not allowed.'); return;
            }
            var reference_paths=references.map(resolve);
            var replacement = alignment_replacement(line,path,lock,reference_paths,line===strict_line&&lock===strict_lock);
            if (replacement.error) { failure(replacement.error); return; }
            path.splice(replacement.span.start,replacement.span.points.length,...replacement.points);
            splits=splits.concat(replacement.splits);
            occupied.push(interval);
            line.track_alignment_status.push(null);
        });
        results.set(line.id,path);
        return path;
    }
    N_lines.forEach(function (line) { resolve(line); });
    alignment_share_infill(results,splits);
    N_lines.forEach(function (line) {
        line.draw_map = results.get(line.id);
        alignment_remember_anchor_order(line,line.draw_map);
    });
    // A deleted reference never silently reconnects to a reused route slot.
    refresh_track_alignment_indicator();
}

function reset_track_alignment_state() {
    close_track_alignment_panel();
    N_track_points = new Map();
    track_alignment_base_maps = [];
}

function invalidate_track_alignment_reference(reference) {
    N_lines.forEach(function (line) {
        (line.track_alignments || []).forEach(function (lock) {
            alignment_reference_entries(lock).forEach(function(section){
                if(section.reference_id===reference.id && section.reference_name===reference.name) section.reference_id=null;
            });
        });
    });
}

function alignment_lock_key(value) {
    if (Array.isArray(value)) return '['+value.map(alignment_lock_key).join(',')+']';
    if (value && typeof value==='object') return '{'+Object.keys(value).sort().map(function(key){
        return JSON.stringify(key)+':'+alignment_lock_key(value[key]);
    }).join(',')+'}';
    return JSON.stringify(value);
}

function healthy_saved_alignment(line, lock) {
    var key=alignment_lock_key(lock);
    return (line.track_alignments||[]).some(function(saved,i) {
        return line.track_alignment_status[i]===null && alignment_lock_key(saved)===key;
    });
}

// Restrict physical sharing to reference edges inside this saved lock.
// The target's approach, departure, and gaps between chained references
// are not shared just because they belong to the same replacement.
function track_alignment_shared_edges(line, lock, topology) {
    var edges=[], conflicts=[];
    if(lock.running_tracks!=='shared')return {edges,conflicts};
    var span=alignment_span(line.draw_map,lock.from,lock.to);
    if(!span)return {edges,conflicts:['Shared-track anchors are missing.']};
    var keys=new Set(span.points.slice(1).map((id,i)=>track_edge_key(span.points[i],id)));
    for(var section of alignment_reference_entries(lock)){
        var ref=alignment_reference(line,section);
        if(!ref||get_route_category(ref)!==get_route_category(line)){
            conflicts.push('Same running tracks requires available services in the same transit category.');continue;
        }
        var path=alignment_reference_section(section,ref.draw_map);
        if(!path){conflicts.push('The shared reference section is missing.');continue;}
        for(var i=1;i<path.length;i++){
            var a=path[i-1],b=path[i];
            if(!keys.has(track_edge_key(a,b))){
                conflicts.push('The shared reference path no longer matches the target section.');continue;
            }
            var x=topology.node(a,line.id),y=topology.node(b,line.id);
            if(x!==topology.node(a,ref.id)||y!==topology.node(b,ref.id)){
                conflicts.push('Choose the same physical platform group for both services at '+[a,b].filter(id=>topology.node(id,line.id)!==topology.node(id,ref.id)).map(alignment_anchor_name).join(' and ')+'.');continue;
            }
            edges.push({key:track_edge_key(x,y),target:line.id,reference:ref.id});
        }
    }
    return {edges,conflicts};
}

function track_alignment_sharing_conflict(line,lock,topology) {
    if(lock.running_tracks!=='shared')return null;
    var result=track_alignment_shared_edges(line,lock,topology||station_complex_topology());
    return result.conflicts[0]||(!result.edges.length?'No shared running-track edges were found.':null);
}

function set_track_alignment(line, lock) {
    if (!line || line.name === 'N/A' || !valid_track_alignment(lock)) return 'Choose a valid alignment.';
    if(line.loop_path)return 'Edit this custom itinerary in Loop / Travel Path, or restore its automatic route first.';
    if(lock.running_tracks==='shared'&&alignment_reference_entries(lock).some(section=>{
        var reference=alignment_reference(line,section);
        return reference&&get_route_category(reference)!==get_route_category(line);
    }))return 'Same running tracks requires services in the same transit category.';
    // The live alignment may include automatically inserted service stops.
    // Reapplying the exact healthy lock preserves that validated geometry and
    // its ordering, while changed locks still undergo strict validation.
    if (healthy_saved_alignment(line,lock)) return lock.running_tracks==='shared'?track_alignment_sharing_conflict(line,lock):null;
    var base = track_alignment_base_maps[line.id] || line.draw_map;
    var interval = alignment_span(base,lock.from,lock.to);
    if (!interval) return 'Choose two different anchors on the automatic route.';
    var previous = (line.track_alignments || []).slice(), updated = previous.filter(function (old) {
        return !(old.from === lock.from && old.to === lock.to || old.from === lock.to && old.to === lock.from);
    });
    if (updated.some(function (old) {
        var span = alignment_span(base,old.from,old.to);
        return span && alignment_overlaps(span,interval);
    })) return 'Sections cannot overlap. Remove the existing alignment first.';
    updated.push(JSON.parse(JSON.stringify(lock)));
    line.track_alignments = updated;
    if (alignment_reference_entries(lock).some(function(section){
        var ref=alignment_reference(line,section);
        return !ref || alignment_dependency_reaches(ref,line);
    })) {
        line.track_alignments=previous;
        return 'Choose another reference route; circular references are not allowed.';
    }
    // Rebuild through the same engine used for live edits and loading. Never
    // commit a lock that fails its own validation.
    generate_all_draw_maps(line,updated[updated.length-1]);
    var error = line.track_alignment_status[updated.length-1];
    if(!error && lock.running_tracks==='shared') error=track_alignment_sharing_conflict(line,lock);
    if (error) {
        line.track_alignments = previous;
        generate_all_draw_maps();
        return error;
    }
    redraw_all_lines();
    return null;
}

// Remove exact saved lock objects, not indices that could shift after edits.
function remove_track_alignments(entries, stale_only) {
    var removals=new Map(), count=0;
    entries.forEach(function(entry){
        var line=entry.line;
        if(!line || N_lines[line.id]!==line || !line.track_alignments)return;
        var index=line.track_alignments.indexOf(entry.lock);
        if(index<0 || (stale_only && !(line.track_alignment_status || [])[index]))return;
        if(!removals.has(line))removals.set(line,new Set());
        removals.get(line).add(entry.lock);
    });
    removals.forEach(function(locks,line){
        line.track_alignments=line.track_alignments.filter(function(lock){return !locks.has(lock);});
        count+=locks.size;
        if(!line.track_alignments.length){line.alignment_infill=[];line.alignment_anchor_order=[];}
    });
    if(count)redraw_all_lines();
    return count;
}

function remove_track_alignment(line,index) {
    if (!line || !line.track_alignments || !line.track_alignments[index]) return;
    remove_track_alignments([{line:line,lock:line.track_alignments[index]}],false);
}

// ---- User interface ----
function track_alignment_is_open() { return track_alignment_editor.open; }
function track_alignment_line() {
    var value = $('#alignment-line').val();
    return value === null || value === '' ? null : N_lines[Number(value)];
}
function alignment_anchor_name(id) {
    var station = N_stations[id];
    return station ? station.name : 'Deleted station #' + id;
}
// Find the smallest editable station approach on the automatic route. Never
// replace an existing follow/shared section, or part of a larger saved lock.
function track_alignment_station_approach(line, station, side) {
    if (!line || line.loop_path) return {error:'Use Loop / Travel Path for this service.'};
    const base=track_alignment_base_maps[line.id]||line.draw_map, path=line.draw_map;
    const i=base.indexOf(station),j=i+side;
    if(i<0||base.lastIndexOf(station)!==i||j<0||j>=base.length||!Number.isInteger(base[j])||!N_stations[base[j]]?.active)
        return {error:'No adjacent automatic route anchor on this side.'};
    const from=base[Math.min(i,j)],to=base[Math.max(i,j)], span=alignment_span(base,from,to);
    const live=alignment_span(path,from,to);
    if(!live||path.indexOf(from)!==path.lastIndexOf(from)||path.indexOf(to)!==path.lastIndexOf(to)||live.points.slice(1,-1).some(Number.isInteger))
        return {error:'This approach is not an independent station-to-station segment.'};
    const locks=(line.track_alignments||[]).filter(lock=>{
        const other=alignment_span(base,lock.from,lock.to);
        return other&&alignment_overlaps(span,other);
    });
    if(locks.length){
        const lock=locks[0];
        if(locks.length!==1||lock.mode!=='custom'||!(lock.from===from&&lock.to===to||lock.from===to&&lock.to===from)||!healthy_saved_alignment(line,lock))
            return {error:'Part of a saved alignment. Edit that section in Follow Existing Tracks instead.'};
        return {line,from:lock.from,to:lock.to,lock};
    }
    // If automatic sharing has inserted geometry-only points, start with
    // those points rather than replacing the existing curve with a chord.
    const points=(live.reverse?live.points.slice().reverse():live.points).slice(1,-1).map(id=>get_track_point(id)?.marker.getLatLng());
    if(points.some(p=>!valid_alignment_coordinate(p)))return {error:'The approach has unavailable geometry.'};
    return {line,from,to,lock:{from,to,mode:'custom',waypoints:points.map(p=>({lat:p.lat,lng:p.lng}))}};
}
function track_alignment_message(text) { $('#alignment-message').text(text); }
function track_alignment_clear_preview() {
    if (track_alignment_editor.preview) {
        map.removeLayer(track_alignment_editor.preview);
        track_alignment_editor.preview = null;
    }
}
function track_alignment_stale_entries() {
    var entries=[];
    N_lines.forEach(function(line){
        (line.track_alignments || []).forEach(function(lock,index){
            var warning=(line.track_alignment_status || [])[index];
            if(warning)entries.push({line:line,lock:lock,warning:warning});
        });
    });
    return entries;
}

function track_alignment_warning_count(n) { return n+' warning'+(n===1?'':'s'); }

function track_alignment_section_description(lock) {
    var text=alignment_anchor_name(lock.from)+' → '+alignment_anchor_name(lock.to)+' · '+
        (lock.mode==='custom'?'Custom path ('+lock.waypoints.length+' via)':lock.mode==='chain'?
            lock.sections.map(function(section){return section.reference_name;}).join(' → '):lock.reference_name);
    if(alignment_is_branch(lock)) text+=' ('+alignment_anchor_name(lock.reference_from)+' → '+alignment_anchor_name(lock.reference_to)+')';
    if(lock.running_tracks==='shared')text+=' · Same running tracks';
    return text;
}

function track_alignment_cancel_stale() {
    track_alignment_editor.stale_pending=null;
    $('#alignment-remove-stale').text('Remove all stale');
    $('#alignment-cancel-stale').hide();
    $('#alignment-maintenance-message').empty();
}

function track_alignment_remove_stale(entries) {
    track_alignment_cancel_stale();
    var selected=track_alignment_line(),from=$('#alignment-from').val(),to=$('#alignment-to').val();
    // Only discard the draft if it is the stale section being removed.
    var edited=entries.some(function(entry){
        var lock=entry.lock;
        return entry.line===selected &&
            (String(lock.from)===from && String(lock.to)===to || String(lock.to)===from && String(lock.from)===to);
    });
    var count=remove_track_alignments(entries,true);
    if(track_alignment_is_open() && count) {
        track_alignment_clear_preview();
        track_alignment_picker_state(null);
        track_alignment_fill_anchors();
        if(edited)track_alignment_reset_points();
        else {
            $('#alignment-from').val(from);
            $('#alignment-to').val(to);
        }
        track_alignment_fill_references();
        track_alignment_chain_refresh();
        track_alignment_list();
        track_alignment_preview();
    }
    var remaining=track_alignment_stale_entries().length;
    $('#alignment-maintenance-message').text(count?
        'Removed '+count+' stale section'+(count===1?'':'s')+'. Service stops unchanged.'+
        (remaining?' '+track_alignment_warning_count(remaining)+' remaining.':''):
        'That section is no longer stale. Nothing removed.');
}

function track_alignment_maintenance_refresh(entries) {
    track_alignment_cancel_stale();
    $('#alignment-maintenance').toggleClass('has-warnings',entries.length>0);
    $('#alignment-maintenance-heading').text('Alignment maintenance ('+track_alignment_warning_count(entries.length)+')');
    $('#alignment-remove-stale').prop('disabled',!entries.length);
    var list=$('#alignment-maintenance-list').empty();
    if(!entries.length) {
        list.append($('<small>').text('No stale alignments. All saved active sections are current.'));
        return;
    }
    list.append($('<small>').text('These saved sections are not being used. Removing them keeps automatic routing and does not delete stations or service stops.'));
    entries.forEach(function(entry){
        var line=entry.line,lock=entry.lock;
        var row=$('<div class="alignment-saved-row">')
            .append($('<strong>').text(line.name))
            .append($('<span>').text(track_alignment_section_description(lock)))
            .append($('<small class="alignment-warning">').text(entry.warning));
        if(line.name!=='N/A' && line.stations.length>=2) {
            row.append($('<button type="button" class="alignment-review-stale">').text('Review').on('click',function(){
                track_alignment_cancel_stale();
                track_alignment_fill_routes();
                $('#alignment-line').val(String(line.id)).trigger('change');
                track_alignment_load_lock(lock,false);
                track_alignment_message(entry.warning+' Edit the saved section or remove it.');
            }));
        }
        row.append($('<button type="button" class="alignment-remove-stale">').text('Remove').on('click',function(){
            track_alignment_remove_stale([entry]);
        }));
        list.append(row);
    });
}

function refresh_track_alignment_indicator() {
    var entries=track_alignment_stale_entries();
    $('#track-alignment-btn').text('Follow Existing Tracks' + (entries.length ? ' (' + track_alignment_warning_count(entries.length) + ')' : ''));
    if(track_alignment_is_open())track_alignment_maintenance_refresh(entries);
}

function track_alignment_fill_routes() {
    var select = $('#alignment-line'), old = select.val();
    select.empty();
    N_lines.filter(function (l) { return l.name !== 'N/A' && l.stations.length >= 2; })
        .forEach(function (l) { select.append($('<option>').val(l.id).text(l.name+(l.loop_path?' (travel path)':''))); });
    if (N_active_line && select.find('option[value="'+N_active_line.id+'"]').length) select.val(String(N_active_line.id));
    else if (old !== null && select.find('option[value="'+old+'"]').length) select.val(old);
}

function track_alignment_fill_anchors() {
    var line = track_alignment_line(), from=$('#alignment-from'), to=$('#alignment-to');
    from.empty().append($('<option>').val('').text('Choose starting point'));
    to.empty().append($('<option>').val('').text('Choose ending point'));
    if (line) {
        var base = track_alignment_base_maps[line.id] || line.draw_map;
        base.filter(function (id) { return Number.isInteger(id) && N_stations[id] && N_stations[id].active; })
            .forEach(function (id) {
                var text = alignment_anchor_name(id) + (line.stations.includes(id) ? '' : ' (pass-through)');
                from.append($('<option>').val(id).text(text));
                to.append($('<option>').val(id).text(text));
            });
    }
    from.val(''); to.val('');
}

function track_alignment_ui_branch() { return $('#alignment-mode').val()==='branch'; }
function track_alignment_ui_chain() { return $('#alignment-mode').val()==='chain'; }
function track_alignment_blank_section() {
    return {reference_id:null,reference_name:'',reference_from:null,reference_to:null};
}
function track_alignment_new_chain() {
    return {sections:[track_alignment_blank_section()],connectors:[[],[]],active:0};
}
function track_alignment_chain() {
    if(!track_alignment_editor.chain) track_alignment_editor.chain=track_alignment_new_chain();
    return track_alignment_editor.chain;
}
function track_alignment_number(value) {
    return value===null || value==='' ? null : Number(value);
}
function track_alignment_reset_chain() {track_alignment_editor.chain=null; $('#alignment-chain-gap').empty();}

function track_alignment_reset_points() {
    track_alignment_editor.points=[];
    track_alignment_editor.entry=[];
    track_alignment_editor.exit=[];
    track_alignment_reset_chain();
}

function track_alignment_station_ids(path) {
    // Explicit travel paths can revisit a station; list each station once.
    return Array.from(new Set(path.filter(function(id){
        return Number.isInteger(id) && N_stations[id] && N_stations[id].active;
    })));
}

function track_alignment_selected_reference() {
    var value=$('#alignment-reference').val();
    return value===null || value==='' ? null : N_lines[Number(value)];
}

function track_alignment_fill_branch_anchors(preserve) {
    var reference=track_alignment_selected_reference();
    ['from','to'].forEach(function(side){
        var select=$('#alignment-reference-'+side),old=preserve?select.val():null;
        var target=$('#alignment-'+side).val();
        select.empty().append($('<option>').val('').text(side==='from'?'Choose join station':'Choose leave station'));
        if(reference) track_alignment_station_ids(reference.draw_map).forEach(function(id){
            var name=alignment_anchor_name(id)+(reference.stations.includes(id)?'':' (pass-through)');
            select.append($('<option>').val(id).text(name));
        });
        if(old!==null && select.find('option[value="'+old+'"]').length && old!=='') select.val(old);
        else if (target!==null && select.find('option[value="'+target+'"]').length) select.val(target);
    });
}

function track_alignment_reference_candidates() {
    var line=track_alignment_line();
    return line?N_lines.filter(function(l){
        return l!==line && l.name!=='N/A' && track_alignment_station_ids(l.draw_map).length>=2;
    }):[];
}

function track_alignment_target_pair() {
    var a=track_alignment_number($('#alignment-from').val()),b=track_alignment_number($('#alignment-to').val());
    return a!==null && b!==null && a!==b?[a,b]:null;
}

function track_alignment_fill_references() {
    var pair=track_alignment_target_pair(), follow=$('#alignment-mode').val()==='follow';
    var select=$('#alignment-reference'),old=select.val();
    select.empty().append($('<option>').val('').text('Choose reference route'));
    var candidates=track_alignment_reference_candidates();
    // Reference selection is possible before choosing the target endpoints.
    // Once both are selected, prioritize compatible donors without silently
    // discarding a chosen route. Branch mode can reuse the same selection.
    if(follow && pair) {
        var matching=$('<optgroup>').attr('label','Pass both selected anchors');
        var other=$('<optgroup>').attr('label','Other routes (use Follow and branch)');
        candidates.forEach(function(l){
            var group=alignment_span(l.draw_map,pair[0],pair[1])?matching:other;
            group.append($('<option>').val(l.id).text(l.name));
        });
        if(matching.children().length) select.append(matching);
        if(other.children().length) select.append(other);
    } else candidates.forEach(function(l){select.append($('<option>').val(l.id).text(l.name));});
    if(old!==null && select.find('option[value="'+old+'"]').length) select.val(old);
    track_alignment_fill_branch_anchors(true);
}

function track_alignment_reference_feedback() {
    var help=$('#alignment-reference-help'),mode=$('#alignment-mode').val(),pair=track_alignment_target_pair();
    var ref=track_alignment_selected_reference(), candidates=track_alignment_reference_candidates();
    var message='',warning=false;
    if(!candidates.length){message='No other built route has two distinct active stations.';warning=true;}
    else if(mode==='follow') {
        if(!pair) message='Choose a reference now, then choose two different From and To anchors.';
        else if(ref && !alignment_span(ref.draw_map,pair[0],pair[1])) {
            message=ref.name+' does not pass both anchors. Choose a matching reference or switch to Follow and branch.';
            warning=true;
        } else if(!candidates.some(function(l){return alignment_span(l.draw_map,pair[0],pair[1]);})) {
            message='No reference passes both anchors. Use Follow and branch or Chain multiple routes.';
            warning=true;
        } else if(!ref) message='Choose a route in Pass both selected anchors.';
        else message='Reference passes both anchors.';
    } else if(mode==='branch') {
        if(!ref) message='Choose a reference route to enable Join at and Leave at map picking.';
        else if(!pair) message='Choose the target From and To anchors; you can also pick the reference junctions now.';
        else message='Pick two different junction stations on '+ref.name+'.';
    }
    help.text(message).toggleClass('alignment-warning',warning).toggle(!!message);
}

function track_alignment_picker_state(key) {
    track_alignment_editor.picking=key || null;
    $('#track-alignment-panel button[id^="alignment-pick-"]').each(function(){
        var field=this.id.replace('alignment-pick-',''),select=$('#alignment-'+field);
        var line=track_alignment_line();
        var enabled=!!line && !track_alignment_editor.station_approach && !line.loop_path && select.find('option').filter(function(){
            return this.value!=='' && !this.disabled;
        }).length>0;
        $(this).prop('disabled',!enabled).attr('aria-pressed',String(enabled && track_alignment_editor.picking===field));
    });
}

// The chain editor holds an ordered set of independently editable reference
// sections. A connector array belongs to each gap, not to a reference.
function track_alignment_chain_gap_endpoints(i) {
    var chain=track_alignment_chain();
    return [i===0?track_alignment_number($('#alignment-from').val()):chain.sections[i-1].reference_to,
        i===chain.sections.length?track_alignment_number($('#alignment-to').val()):chain.sections[i].reference_from];
}

function track_alignment_chain_gap_options() {
    var chain=track_alignment_chain(),select=$('#alignment-chain-gap'),old=select.val();
    select.empty();
    for(var i=0;i<chain.connectors.length;i++) {
        var ends=track_alignment_chain_gap_endpoints(i);
        if(ends[0]===null || ends[1]===null || ends[0]===ends[1]) continue;
        select.append($('<option>').val(i).text(alignment_anchor_name(ends[0])+' → '+alignment_anchor_name(ends[1])));
    }
    if(old!==null && select.find('option[value="'+old+'"]').length) select.val(old);
    $('#alignment-chain-waypoints').toggle(select.children().length>0);
}

function track_alignment_chain_active_section() {
    var chain=track_alignment_chain();return chain.sections[chain.active];
}

function track_alignment_chain_active_points() {
    var index=track_alignment_number($('#alignment-chain-gap').val());
    return index===null?[]:track_alignment_chain().connectors[index] || [];
}

function track_alignment_chain_refresh() {
    if(!track_alignment_ui_chain()) return;
    var chain=track_alignment_chain(), line=track_alignment_line(), list=$('#alignment-chain-list').empty();
    chain.sections.forEach(function(section,i){
        var text=(i+1)+'. '+(section.reference_name || 'Choose reference');
        if(section.reference_from!==null) text+=' · '+alignment_anchor_name(section.reference_from);
        if(section.reference_to!==null) text+=' → '+alignment_anchor_name(section.reference_to);
        list.append($('<button type="button">').text(text).attr('aria-pressed',String(i===chain.active)).on('click',function(){
            chain.active=i;track_alignment_editor.picking=null;track_alignment_chain_refresh();track_alignment_preview();
        }));
    });
    $('#alignment-chain-remove').prop('disabled',chain.sections.length===1);
    var current=track_alignment_chain_active_section(),select=$('#alignment-chain-reference');
    select.empty().append($('<option>').val('').text('Choose reference route'));
    track_alignment_reference_candidates().forEach(function(other){
        select.append($('<option>').val(other.id).text(other.name));
    });
    var reference=line && alignment_reference(line,current);
    select.val(reference?String(reference.id):'');
    ['from','to'].forEach(function(side){
        var choices=$('#alignment-chain-'+side),id=current['reference_'+side];
        choices.empty().append($('<option>').val('').text(side==='from'?'Choose join station':'Choose leave station'));
        if(reference) track_alignment_station_ids(reference.draw_map).forEach(function(sid){
            choices.append($('<option>').val(sid).text(alignment_anchor_name(sid)+(reference.stations.includes(sid)?'':' (pass-through)')));
        });
        if(id!==null&&!choices.find('option[value="'+id+'"]').length) {
            choices.append($('<option>').val(id).text(alignment_anchor_name(id)+' (unavailable)').prop('disabled',true));
        }
        choices.val(id===null?'':String(id));
    });
    track_alignment_chain_gap_options();
}

function track_alignment_chain_insert(before) {
    var chain=track_alignment_chain(),index=chain.active+(before?0:1);
    // Inserting a section splits an existing connector. Do not reuse points
    // drawn for a different pair of junctions. Other connectors are preserved.
    var had_points=chain.connectors[index].length>0;
    chain.sections.splice(index,0,track_alignment_blank_section());
    chain.connectors.splice(index,1,[],[]);
    chain.active=index;track_alignment_editor.picking=null;
    track_alignment_chain_refresh();track_alignment_preview();
    track_alignment_message(had_points?'Reference inserted; shape the two new gaps again.':'Choose the reference and its join and leave stations.');
}

function track_alignment_chain_remove() {
    var chain=track_alignment_chain();if(chain.sections.length<=1)return;
    chain.sections.splice(chain.active,1);
    chain.connectors.splice(chain.active,2,[]);
    chain.active=Math.min(chain.active,chain.sections.length-1);
    track_alignment_editor.picking=null;
    track_alignment_chain_refresh();track_alignment_preview();
    track_alignment_message('Reference removed; the newly joined gap is a direct curve.');
}

function track_alignment_chain_reference_change() {
    track_alignment_editor.picking=null;
    var chain=track_alignment_chain(),section=track_alignment_chain_active_section();
    var id=track_alignment_number($('#alignment-chain-reference').val()),reference=id===null?null:N_lines[id];
    section.reference_id=reference?reference.id:null;section.reference_name=reference?reference.name:'';
    var neighbor_from=chain.active===0?track_alignment_number($('#alignment-from').val()):chain.sections[chain.active-1].reference_to;
    var neighbor_to=chain.active===chain.sections.length-1?track_alignment_number($('#alignment-to').val()):chain.sections[chain.active+1].reference_from;
    section.reference_from=reference && reference.draw_map.includes(neighbor_from)?neighbor_from:null;
    section.reference_to=reference && reference.draw_map.includes(neighbor_to)?neighbor_to:null;
    chain.connectors[chain.active]=[];chain.connectors[chain.active+1]=[];
    track_alignment_chain_refresh();track_alignment_preview();
}

function track_alignment_chain_from_lock(lock) {
    if(lock.mode==='chain') {
        return {sections:JSON.parse(JSON.stringify(lock.sections)),connectors:JSON.parse(JSON.stringify(lock.connectors)),active:0};
    }
    var endpoints=alignment_reference_endpoints(lock);
    return {sections:[{reference_id:lock.reference_id,reference_name:lock.reference_name,
        reference_from:endpoints[0],reference_to:endpoints[1]}],
        connectors:[(lock.entry_waypoints || []).slice(),(lock.exit_waypoints || []).slice()],active:0};
}

function track_alignment_draft() {
    var from=$('#alignment-from').val(), to=$('#alignment-to').val(), mode=$('#alignment-mode').val();
    if (from===null || to===null || from==='' || to==='' || from===to) return null;
    if (mode==='custom') return {from:Number(from),to:Number(to),mode:mode,waypoints:track_alignment_editor.points.slice()};
    if(mode==='chain') {
        var chain=track_alignment_chain();
        var candidate={from:Number(from),to:Number(to),mode:'chain',sections:chain.sections,connectors:chain.connectors};
        if($('#alignment-running-tracks').val()==='shared')candidate.running_tracks='shared';
        return valid_track_alignment(candidate) && chain.sections.every(function(section){return section.reference_id!==null;})?candidate:null;
    }
    var reference=track_alignment_selected_reference();
    if (!reference) return null;
    if(mode==='follow' && !alignment_span(reference.draw_map,Number(from),Number(to))) return null;
    var lock={from:Number(from),to:Number(to),mode:'follow',reference_id:reference.id,reference_name:reference.name};
    if($('#alignment-running-tracks').val()==='shared')lock.running_tracks='shared';
    if(mode==='branch') {
        var a=$('#alignment-reference-from').val(),b=$('#alignment-reference-to').val();
        if(a===null || b===null || a==='' || b==='' || a===b || !alignment_span(reference.draw_map,Number(a),Number(b))) return null;
        lock.reference_from=Number(a);lock.reference_to=Number(b);
        lock.entry_waypoints=track_alignment_editor.entry.slice();
        lock.exit_waypoints=track_alignment_editor.exit.slice();
    }
    return lock;
}

function track_alignment_active_points() {
    if (track_alignment_ui_chain()) return track_alignment_chain_active_points();
    if (track_alignment_ui_branch()) return track_alignment_editor[$('#alignment-branch-side').val()] || [];
    return track_alignment_editor.points;
}

function track_alignment_branch_connector_state() {
    var a=$('#alignment-from').val(),b=$('#alignment-to').val();
    var ra=$('#alignment-reference-from').val(),rb=$('#alignment-reference-to').val();
    var entry=!!(a && ra && a!==ra),exit=!!(b && rb && b!==rb);
    var side=$('#alignment-branch-side');
    side.find('option[value=entry]').prop('disabled',!entry);
    side.find('option[value=exit]').prop('disabled',!exit);
    if (side.val()==='entry' && !entry) side.val(exit?'exit':'');
    if (side.val()==='exit' && !exit) side.val(entry?'entry':'');
    if (!side.val()) side.val(exit?'exit':entry?'entry':'');
    $('#alignment-branch-waypoints').toggle(entry||exit);
    return {entry:entry,exit:exit};
}

function track_alignment_preview() {
    track_alignment_clear_preview();
    var line=track_alignment_line(), lock=track_alignment_draft(), custom=$('#alignment-mode').val()==='custom',branch=track_alignment_ui_branch(),chain=track_alignment_ui_chain();
    $('#alignment-running-tracks-row').toggle(!custom);
    $('#alignment-reference-row').toggle(!custom&&!chain);
    $('#alignment-custom-row').toggle(custom);
    $('#alignment-branch-row').toggle(branch);
    var explicit=!!(line && line.loop_path);
    $('#alignment-target-help').text(explicit?'This service has a saved Loop / Travel Path. Restore its automatic route in that editor before applying track alignments.':
        'From and To identify the section of your service to replace. Choose its existing stops or pass-through anchors.').toggle(explicit||branch||chain);
    $('#alignment-chain-row').toggle(chain);
    track_alignment_reference_feedback();
    track_alignment_picker_state(track_alignment_editor.picking);
    if(branch) track_alignment_branch_connector_state();
    if(chain) track_alignment_chain_gap_options();
    var active=track_alignment_active_points();
    $('#alignment-undo, #alignment-clear, #alignment-branch-undo, #alignment-branch-clear, #alignment-chain-undo, #alignment-chain-clear').prop('disabled',!active.length);
    if(chain) $('#alignment-chain-count').text(active.length+' via point'+(active.length===1?'':'s'));
    $('#alignment-count').text(track_alignment_editor.points.length+' via point'+(track_alignment_editor.points.length===1?'':'s'));
    $('#alignment-branch-count').text('Approach: '+track_alignment_editor.entry.length+' · Exit: '+track_alignment_editor.exit.length);
    $('#alignment-apply').prop('disabled',!line || !lock || explicit);
    if (!line || !lock || explicit) return;
    var base=track_alignment_base_maps[line.id] || line.draw_map, span=alignment_span(base,lock.from,lock.to);
    if (!span) return;
    var points,waypoints=[],junctions=[];
    function coordinate(id) {var p=get_track_point(id);return p && p.active ? p.marker.getLatLng() : null;}
    function via(p) {return L.latLng(p.lat,p.lng);}
    if (custom) {
        points=[coordinate(lock.from)].concat(lock.waypoints.map(via),[coordinate(lock.to)]);
        waypoints=lock.waypoints;
    } else if(chain) {
        var references=lock.sections.map(function(section){var ref=alignment_reference(line,section);return ref&&ref.draw_map;});
        var result=alignment_chain_points(lock,references,coordinate,via);
        if(result.error) return;
        points=result.points;
        lock.sections.forEach(function(section){junctions=junctions.concat(alignment_reference_endpoints(section).map(coordinate));});
        lock.connectors.forEach(function(gap){waypoints=waypoints.concat(gap);});
    } else {
        var reference=alignment_reference(line,lock);
        points=alignment_follow_points(lock,reference && reference.draw_map,coordinate,via);
        if(branch) {
            junctions=alignment_reference_endpoints(lock).map(coordinate);
            waypoints=lock.entry_waypoints.concat(lock.exit_waypoints);
        }
    }
    if (healthy_saved_alignment(line,lock)) {
        var resolved=alignment_span(loop_reference_draw_map(line),lock.from,lock.to);
        if(resolved) points=(resolved.reverse?resolved.points.slice().reverse():resolved.points).map(coordinate);
    }
    if(!points || points.some(function(p){return !p;})) return;
    var layer=L.layerGroup();
    layer.addLayer(L.polyline(points,{color:'#FFFFFF',weight:8,opacity:.9,interactive:false,clickable:false}));
    layer.addLayer(L.polyline(points,{color:line.color_bg,weight:5,dashArray:'7,5',interactive:false,clickable:false}));
    waypoints.forEach(function (p) {
        layer.addLayer(L.circleMarker([p.lat,p.lng],{radius:4,color:'#FFFFFF',weight:2,fillColor:line.color_bg,fillOpacity:1,interactive:false,clickable:false}));
    });
    junctions.filter(Boolean).forEach(function(p){
        layer.addLayer(L.circleMarker(p,{radius:9,color:'#00D4FF',weight:3,fill:false,interactive:false,clickable:false}));
    });
    layer.addTo(map);
    // Leaflet 1.0 RC still registers SVG targets even for noninteractive
    // paths. Explicitly remove those targets and make their paint click
    // through so the station markers beneath remain selectable.
    layer.eachLayer(function(path){
        var element=typeof path.getElement==='function' && path.getElement();
        if(element) {
            element.style.pointerEvents='none';
            path.removeInteractiveTarget(element);
        }
    });
    track_alignment_editor.preview=layer;
}

function track_alignment_load_lock(lock, as_chain) {
    $('#alignment-from').val(String(lock.from));
    $('#alignment-to').val(String(lock.to));
    $('#alignment-mode').val(as_chain?'chain':alignment_is_branch(lock)?'branch':lock.mode);
    $('#alignment-running-tracks').val(lock.running_tracks||'auto');
    track_alignment_reset_points();
    track_alignment_fill_references();
    if(as_chain || lock.mode==='chain') {
        track_alignment_editor.chain=track_alignment_chain_from_lock(lock);
        track_alignment_chain_refresh();
    } else if(lock.mode==='follow') {
        var reference=alignment_reference(track_alignment_line(),lock);
        $('#alignment-reference').val(reference?String(reference.id):'');
        track_alignment_fill_branch_anchors(false);
        if(alignment_is_branch(lock)) {
            $('#alignment-reference-from').val(String(lock.reference_from));
            $('#alignment-reference-to').val(String(lock.reference_to));
            track_alignment_editor.entry=lock.entry_waypoints.slice();
            track_alignment_editor.exit=lock.exit_waypoints.slice();
        }
    } else if(lock.mode==='custom') track_alignment_editor.points=lock.waypoints.slice();
    track_alignment_editor.picking=null;
    track_alignment_preview();
    track_alignment_message(as_chain?'Insert another reference before or after the existing one, then apply the complete chain.':'Edit the saved section, then apply to replace it.');
}

function track_alignment_list() {
    var line=track_alignment_line(), list=$('#alignment-list').empty();
    (line && line.track_alignments || []).forEach(function (lock,i) {
        var row=$('<div class="alignment-saved-row">').append($('<span>').text(track_alignment_section_description(lock)));
        if (line.track_alignment_status && line.track_alignment_status[i]) {
            row.append($('<small class="alignment-warning">').text(line.track_alignment_status[i]));
        }else if(lock.running_tracks==='shared'){
            var warning=track_alignment_sharing_conflict(line,lock);
            if(warning)row.append($('<small class="alignment-warning">').text(warning+' Sharing applies only to compatible edges.'));
        }
        row.append($('<button type="button">').text('Edit').on('click',function () {
            track_alignment_load_lock(lock,false);
        }));
        if(lock.mode==='follow') row.append($('<button type="button">').text('Extend as chain').on('click',function(){
            track_alignment_load_lock(lock,true);
        }));
        row.append($('<button type="button">').text('Remove').on('click',function () {
            track_alignment_clear_preview(); remove_track_alignment(line,i);
            track_alignment_list(); track_alignment_fill_references(); track_alignment_chain_refresh();track_alignment_preview();
            track_alignment_message('Automatic alignment restored for that section.');
        }));
        list.append(row);
    });
    if (!list.children().length) list.append($('<small>').text('No manual alignments for this route.'));
}

function open_track_alignment_panel() {
    if (!can_start_game() || !N_game_started) return;
    loop_close(); trip_trace_close(); close_express_panel(); close_edit_line_panel(); close_connector_panel(); close_delete_line_panel();
    $('#custom-line-options').hide(); N_custom_line_shown=false;
    cancel_pending_transfer(); map.closePopup();
    track_alignment_editor.open=true; track_alignment_editor.picking=null; track_alignment_reset_points();
    $('#alignment-running-tracks').val('auto');
    $('#track-alignment-panel').show(); $('#track-alignment-btn').attr('aria-expanded','true');
    // The permanent map dispatcher already handles alignment clicks.
    // Closing a normal popup to start editing ends its build grace period.
    map_build_block_until=0;
    track_alignment_fill_routes(); track_alignment_fill_anchors(); track_alignment_fill_references();
    track_alignment_chain_refresh();track_alignment_list(); track_alignment_preview(); track_alignment_message('Select two anchors, then choose a reference or draw a custom path.');
    var entries=track_alignment_stale_entries();
    track_alignment_maintenance_refresh(entries);
    $('#alignment-maintenance').prop('open',entries.length>0);
}

// Reuse the normal geometry editor in a focused, station-to-station mode.
// The station editor owns the suspended draft, not the route or save data.
function open_station_approach_alignment(target,automatic=false) {
    open_track_alignment_panel();
    if(!track_alignment_is_open())return false;
    track_alignment_editor.station_approach={target:capture_route_target(target.line),saved:false,
        shape:target.shape,from:target.from,to:target.to,original:target.lock.waypoints.map(p=>({...p})),automatic:false};
    $('#alignment-line').val(String(target.line.id)).trigger('change');
    track_alignment_load_lock(target.lock,false);
    $('#alignment-line,#alignment-from,#alignment-to,#alignment-mode').prop('disabled',true);
    $('#alignment-maintenance,#alignment-saved-heading,#alignment-list').hide();
    $('#alignment-close').text('Return to station');
    track_alignment_picker_state(null);
    $('#alignment-approach-tools').toggle(!!target.shape);
    $('#alignment-flip-approach').prop('disabled',!target.shape||target.shape.guided);
    $('#alignment-approach-summary').text(target.shape?.guided?'Direction matched to this service’s other platform approach.':'Generate a suggested curve or use the manual waypoints.');
    track_alignment_message('Shape '+target.line.name+' from '+alignment_anchor_name(target.from)+' to '+alignment_anchor_name(target.to)+'. Click empty map space in that order. Undo or clear points as needed, then Apply alignment and return to the station.');
    if(!HEADLESS_MODE)map.fitBounds(L.latLngBounds([N_stations[target.from].marker.getLatLng(),N_stations[target.to].marker.getLatLng()]),{padding:[55,55],maxZoom:17,animate:false});
    if(automatic)track_alignment_generate_approach();
    return true;
}

function track_alignment_generate_approach(flip=false) {
    const a=track_alignment_editor.station_approach,line=track_alignment_line(),shape=a?.shape;
    if(!shape||!route_target_matches(a.target,line))return false;
    if(flip&&shape.guided)return false;
    const outward=flip?(shape.outward+180)%360:shape.outward;
    const station=N_stations[shape.station]?.marker.getLatLng(),neighbor=N_stations[shape.other]?.marker.getLatLng();
    const proposal=BNSTrackStandard.fitStationApproach(station,neighbor,outward,get_route_category(line),shape.platformLength,BEZIER_SHARPNESS,shape.minimumFirst);
    if(!proposal){
        $('#alignment-approach-summary').text('No curve fits the category radius and straight station lead in this section. Existing points are unchanged. '+(shape.guided?'Use manual shaping or separate the physical groups.':'Try Flip approach side, manual shaping or separate groups.'));
        return false;
    }
    shape.outward=outward;a.automatic=true;
    track_alignment_editor.points=a.from===shape.station?proposal.waypoints:proposal.waypoints.slice().reverse();
    $('#alignment-apply').text('Apply & return');
    track_alignment_preview();
    $('#alignment-approach-summary').text('Suggested '+Math.round(proposal.radius)+' m arc · '+Math.round(proposal.straight)+' m straight platform approach. '+(shape.guided?'Direction matched to the other side of this service.':'Flip the approach side if the curve enters the wrong end.'));
    track_alignment_message('Review the proposed curve on the map. Apply & return saves this section only. To adjust it manually, use Undo or Clear points first.');
    if(!HEADLESS_MODE){
        const bounds=L.latLngBounds([station,neighbor,...proposal.waypoints.map(p=>L.latLng(p.lat,p.lng))]);
        map.fitBounds(bounds,{padding:[55,55],maxZoom:17,animate:false});
    }
    return true;
}

function close_track_alignment_panel() {
    if(track_alignment_editor.station_approach){
        track_alignment_editor.station_approach=null;
        station_complex_abandon_approach();
        $('#alignment-line,#alignment-from,#alignment-to,#alignment-mode').prop('disabled',false);
        $('#alignment-maintenance,#alignment-saved-heading,#alignment-list').show();
        $('#alignment-close').text('Close');
        $('#alignment-approach-tools').hide();
        $('#alignment-apply').text('Apply alignment');
    }
    track_alignment_editor.open=false; track_alignment_editor.picking=null; track_alignment_reset_points();
    track_alignment_clear_preview();
    track_alignment_cancel_stale();
    $('#alignment-maintenance').prop('open',false);
    $('#track-alignment-panel').hide(); $('#track-alignment-btn').attr('aria-expanded','false');
}

function track_alignment_user_close() {
    if(track_alignment_editor.station_approach)station_complex_return_from_approach(track_alignment_editor.station_approach.saved);
    else close_track_alignment_panel();
}

function track_alignment_pick_station(id) {
    if (!track_alignment_is_open()) return false;
    if (track_alignment_editor.picking) {
        var key=track_alignment_editor.picking,select=$('#alignment-'+key);
        if (select.find('option[value="'+id+'"]:enabled').length) {
            track_alignment_picker_state(null);
            select.val(String(id)).trigger('change');
            track_alignment_message('Anchor selected: '+alignment_anchor_name(id)+'.');
        } else track_alignment_message((key.indexOf('reference-')===0||key.indexOf('chain-')===0)?'Choose a station on the selected reference route.':'Choose a station on the selected service.');
    } else track_alignment_message('Use Pick on map to select an anchor, or click empty map space to add a via point.');
    return true;
}

function track_alignment_map_click(e) {
    if (!track_alignment_is_open()) return false;
    var line=track_alignment_line();
    if(!line || line.loop_path) {
        track_alignment_message('Choose a service with an automatic route before adding waypoints.');
        return true;
    }
    if (track_alignment_editor.picking) {
        track_alignment_message('Click an existing station marker to select the anchor.');
    } else if ($('#alignment-mode').val()==='custom' && track_alignment_draft()) {
        track_alignment_editor.points.push({lat:Number(e.latlng.lat.toFixed(7)),lng:Number(e.latlng.lng.toFixed(7))});
        track_alignment_preview();
    } else if(track_alignment_ui_chain() && track_alignment_draft()) {
        if($('#alignment-chain-gap').val()===null) track_alignment_message('Select a gap between different junctions first.');
        else {
            track_alignment_chain_active_points().push({lat:Number(e.latlng.lat.toFixed(7)),lng:Number(e.latlng.lng.toFixed(7))});
            track_alignment_preview();
        }
    } else if(track_alignment_ui_branch() && track_alignment_draft()) {
        var state=track_alignment_branch_connector_state(), side=$('#alignment-branch-side').val();
        if(!state[side]) track_alignment_message('Choose an approach or exit with different anchors before adding via points.');
        else {
            track_alignment_active_points().push({lat:Number(e.latlng.lat.toFixed(7)),lng:Number(e.latlng.lng.toFixed(7))});
            track_alignment_preview();
        }
    } else track_alignment_message('Choose the anchors and an alignment mode that supports via points.');
    return true;
}

$(function () {
    $('#track-alignment-btn').on('click keydown',function(e) {
        if(e.type==='keydown' && e.key!=='Enter' && e.key!==' ')return;
        e.preventDefault(); track_alignment_is_open()?track_alignment_user_close():open_track_alignment_panel();
    });
    $('#alignment-close').on('click',track_alignment_user_close);
    $('#alignment-remove-stale').on('click',function(){
        if(!track_alignment_is_open())return;
        if(track_alignment_editor.stale_pending) {
            track_alignment_remove_stale(track_alignment_editor.stale_pending);
            return;
        }
        var entries=track_alignment_stale_entries();
        if(!entries.length)return;
        track_alignment_editor.stale_pending=entries;
        $(this).text('Confirm removal ('+entries.length+')');
        $('#alignment-cancel-stale').show();
        $('#alignment-maintenance-message').text('Remove '+entries.length+' stale section'+(entries.length===1?'':'s')+
            '? Valid alignments and all station stops stay. Save first if you may want to restore them.');
    });
    $('#alignment-cancel-stale').on('click',track_alignment_cancel_stale);

    $('#track-alignment-panel').on('keydown',function(e) {if(e.key==='Escape'){e.stopPropagation();track_alignment_user_close();}});
    $('#alignment-line').on('change',function () {
        track_alignment_reset_points(); track_alignment_editor.picking=null;
        $('#alignment-reference').val('');
        $('#alignment-running-tracks').val('auto');
        track_alignment_fill_anchors(); track_alignment_fill_references(); track_alignment_chain_refresh();track_alignment_list(); track_alignment_preview();
    });
    $('#alignment-from,#alignment-to').on('change',function () {
        track_alignment_editor.picking=null;
        if(track_alignment_ui_chain()) {
            var chain=track_alignment_chain();
            chain.connectors[this.id.endsWith('from')?0:chain.connectors.length-1]=[];
        } else track_alignment_reset_points();
        track_alignment_fill_references();track_alignment_chain_refresh();track_alignment_preview();
    });
    $('#alignment-mode').on('change',function () {
        track_alignment_reset_points(); track_alignment_editor.picking=null;
        track_alignment_fill_references();track_alignment_chain_refresh();track_alignment_preview();
        track_alignment_message(track_alignment_ui_chain()?'Choose references in travel order and add more with Add after or Insert before.':
            $(this).val()==='custom'?'Click empty map space in travel order from start to end.':
            track_alignment_ui_branch()?'Choose the reference route and its join and leave stations. They do not become service stops.':
            'Choose a reference route that passes both anchors.');
    });
    $('#alignment-reference').on('change',function(){
        track_alignment_editor.picking=null;
        track_alignment_reset_points();track_alignment_fill_branch_anchors(false);track_alignment_preview();
    });
    $('#alignment-reference-from,#alignment-reference-to').on('change',function(){
        // Points drawn for the other connector remain intact.
        track_alignment_editor.picking=null;
        if(this.id.endsWith('from')) track_alignment_editor.entry=[];
        else track_alignment_editor.exit=[];
        track_alignment_preview();
    });
    $('#alignment-running-tracks').on('change',track_alignment_preview);
    $('#alignment-branch-side').on('change',track_alignment_preview);
    $('#alignment-chain-add').on('click',function(){track_alignment_chain_insert(false);});
    $('#alignment-chain-before').on('click',function(){track_alignment_chain_insert(true);});
    $('#alignment-chain-remove').on('click',track_alignment_chain_remove);
    $('#alignment-chain-reference').on('change',track_alignment_chain_reference_change);
    $('#alignment-chain-from,#alignment-chain-to').on('change',function(){
        track_alignment_editor.picking=null;
        var chain=track_alignment_chain(),section=track_alignment_chain_active_section(),from=this.id.endsWith('from');
        section[from?'reference_from':'reference_to']=track_alignment_number($(this).val());
        chain.connectors[chain.active+(from?0:1)]=[];
        track_alignment_chain_refresh();track_alignment_preview();
    });
    $('#alignment-chain-gap').on('change',track_alignment_preview);
    $('#alignment-pick-from,#alignment-pick-to,#alignment-pick-reference-from,#alignment-pick-reference-to,#alignment-pick-chain-from,#alignment-pick-chain-to').on('click',function () {
        if(this.disabled) return;
        var key=this.id.replace('alignment-pick-','');
        if(track_alignment_editor.picking===key) {
            track_alignment_picker_state(null);track_alignment_message('Map picking cancelled.');return;
        }
        track_alignment_picker_state(key);
        station_layer.bringToFront();
        track_alignment_message('Click the desired station on the map (or click Pick on map again to cancel).');
    });
    $('#alignment-undo,#alignment-branch-undo,#alignment-chain-undo').on('click',function () {track_alignment_active_points().pop();track_alignment_preview();});
    $('#alignment-clear,#alignment-branch-clear,#alignment-chain-clear').on('click',function () {track_alignment_active_points().length=0;track_alignment_preview();});
    $('#alignment-auto-approach').on('click',()=>track_alignment_generate_approach());
    $('#alignment-flip-approach').on('click',()=>track_alignment_generate_approach(true));
    $('#alignment-restore-approach').on('click',()=>{
        const a=track_alignment_editor.station_approach;if(!a)return;
        track_alignment_editor.points=a.original.map(p=>({...p}));a.automatic=false;
        $('#alignment-apply').text('Apply alignment');
        $('#alignment-approach-summary').text('Original points restored in the draft. Generate curve to try again.');
        track_alignment_preview();
    });
    $('#alignment-apply').on('click',function () {
        var line=track_alignment_line(),lock=track_alignment_draft();
        if(!lock)return;
        var approach=track_alignment_editor.station_approach;
        if(approach&&!route_target_matches(approach.target,line)){track_alignment_message('This service changed. Return to the station and choose again.');return;}
        var error=set_track_alignment(line,lock);
        if(error){track_alignment_message(error);return;}
        // Keep the saved draft/waypoint lists available for further edits.
        // Applying and then adding one more point must not erase the others.
        track_alignment_clear_preview();track_alignment_picker_state(null);
        track_alignment_fill_references();track_alignment_chain_refresh();track_alignment_list();
        track_alignment_reference_feedback();
        if(approach)approach.saved=true;
        track_alignment_message(approach?'Alignment saved. Service stops unchanged. Return to station to check the approach and apply your groups.':lock.running_tracks==='shared'?'Same running tracks saved. Service stops unchanged.':'Alignment saved. Service stops unchanged.');
        $('#alignment-apply').prop('disabled',true);
        if(approach?.automatic)track_alignment_user_close();
    });
});
