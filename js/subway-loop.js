// Ordered service itineraries. Passenger stops stay unique in line.stations;
// a service may traverse a physical point/edge any number of times.
var loop_editor = {open: false, points: [], terminals: [], shared_repairs: [], selected: -1, preview: null, target: null, base: null, stale: false};
var LOOP_DIRECTIONS = ['both', 'forward', 'reverse'];

function loop_point_key(point) {
    return Number.isInteger(point) ? String(point) :
        '@track:' + Number(point.lat.toFixed(7)) + ',' + Number(point.lng.toFixed(7));
}
function loop_point_from_id(id) {
    if (Number.isInteger(id)) return id;
    var p = get_track_point(id).marker.getLatLng();
    return {lat: Number(p.lat.toFixed(7)), lng: Number(p.lng.toFixed(7))};
}
function loop_points_equal(a,b) {
    return a !== undefined && b !== undefined && loop_point_key(a) === loop_point_key(b);
}
function loop_copy(value) { return JSON.parse(JSON.stringify(value)); }
function loop_valid_shape(value, stations) {
    return value && LOOP_DIRECTIONS.includes(value.direction) && Array.isArray(value.points) &&
        value.points.length >= 2 && value.points.every(function(p) {
            return Number.isInteger(p) ? p >= 0 && !!stations[p] : valid_alignment_coordinate(p);
        }) && value.points.every(function(p,i) {return !i || !loop_points_equal(p,value.points[i-1]);});
}
function loop_validate(line, value, stations) {
    if (!loop_valid_shape(value,stations)) return 'Choose at least two different consecutive track points.';
    if (new Set(line.stations).size < 2) return 'Build at least two different service stops first.';
    var served = new Set(line.stations), points = value.points;
    if (!served.has(points[0]) || !served.has(points[points.length-1])) return 'The travel path must start and finish at a served station.';
    if (points.some(function(p) {return Number.isInteger(p) && !stations[p].active;})) return 'A station in the travel path was deleted.';
    if (!line.stations.every(function(p) {return points.includes(p);})) return 'Include every station served by this line. Pass-through points are allowed.';
    if(value.terminals!==undefined && (!Array.isArray(value.terminals) ||
        new Set(value.terminals).size!==value.terminals.length ||
        !value.terminals.every(function(id){return Number.isInteger(id)&&served.has(id)&&stations[id].active;})))
        return 'Designated terminals must be unique served stations.';
    if(value.service_edits!==undefined && (!Array.isArray(value.service_edits) ||
        !value.service_edits.every(function(edit){return edit && Number.isInteger(edit.station) &&
            served.has(edit.station) && ['detour','pass_through'].includes(edit.kind);}) ||
        new Set(value.service_edits.map(function(edit){return edit.station;})).size!==value.service_edits.length))
        return 'Invalid automatic service edits.';
    return null;
}
function loop_is_closed(line) {
    var path = line && line.loop_path && line.loop_path.points;
    return !!(path && loop_points_equal(path[0],path[path.length-1]));
}
function loop_allows(line, reverse) {
    return !line.loop_path || line.loop_path.direction === 'both' ||
        line.loop_path.direction === (reverse ? 'reverse' : 'forward');
}
function loop_visit_stops(line) {
    return line.loop_path ? line.draw_map.filter(function(id) {return line.has_station(id);}) : line.stations.slice();
}
function loop_resolve_path(line) {
    if (!line.loop_path) return null;
    if (loop_validate(line,line.loop_path,N_stations)) return null;
    return line.loop_path.points.map(function(p) {return Number.isInteger(p) ? p : virtual_track_point(p);});
}
// A virtual junction shared by a pure circle and a balloon can represent
// all three sides of a railway wye. Keep the authored itinerary intact;
// expand traversals into three separate geometry-only ports at redraw time.
function loop_reference_draw_map(line) {
    return line.unexpanded_draw_map || line.draw_map;
}
function loop_simple_circuit(line) {
    var path = line.draw_map;
    return !!line.loop_path && path.length > 3 && path[0] === path[path.length-1] &&
        new Set(path.slice(0,-1)).size === path.length-1;
}

function loop_expand_wyes() {
    var candidates = new Map();
    N_lines.forEach(function(line) {
        line.unexpanded_draw_map = null;
        if (!loop_simple_circuit(line)) return;
        line.draw_map.slice(1,-1).forEach(function(id,i) {
            if (Number.isInteger(id) || !N_track_points.has(id)) return;
            if (!candidates.has(id)) candidates.set(id,{rings:[],visits:[],invalid:false});
            candidates.get(id).rings.push([line.draw_map[i],line.draw_map[i+2]]);
        });
    });
    if (!candidates.size) return;
    N_lines.forEach(function(line) {
        var path = line.draw_map;
        path.forEach(function(id,i) {
            var candidate = candidates.get(id);
            if (!candidate) return;
            if (!i || i === path.length-1 || path[i-1] === path[i+1]) {
                candidate.invalid = true; return;
            }
            candidate.visits.push({line:line,from:path[i-1],to:path[i+1]});
        });
    });
    var expansions = new Map();
    candidates.forEach(function(candidate,id) {
        if (candidate.invalid) return;
        var arms = new Set();
        candidate.visits.forEach(function(v) {arms.add(v.from);arms.add(v.to);});
        if (arms.size !== 3) return;
        // Require both sides of the branch on ONE closed itinerary, not
        // just a coincidental crossing with an ordinary through service.
        var qualifies = candidate.rings.some(function(ring) {
            var stem = Array.from(arms).find(function(a) {return !ring.includes(a);});
            if (stem === undefined) return false;
            var first = track_edge_key(stem,ring[0]), second = track_edge_key(stem,ring[1]);
            var branches = new Map();
            candidate.visits.forEach(function(v) {
                if (!v.line.loop_path || !loop_is_closed(v.line)) return;
                var key = track_edge_key(v.from,v.to);
                if (!branches.has(v.line.id)) branches.set(v.line.id,new Set());
                branches.get(v.line.id).add(key);
            });
            return Array.from(branches.values()).some(function(pairs) {
                return pairs.has(first) && pairs.has(second);
            });
        });
        if (!qualifies) return;
        var center = get_track_point(id).marker.getLatLng();
        var scale = Math.max(1e-6,Math.cos(center.lat*Math.PI/180));
        var vectors = Array.from(arms,function(arm) {
            var p = get_track_point(arm).marker.getLatLng();
            var y = p.lat-center.lat, x = (p.lng-center.lng)*scale;
            var length = Math.hypot(y,x);
            return {arm:arm, y:y/length, x:x/length, length:length};
        });
        if (vectors.some(function(v) {return v.length < 1e-6;})) return;
        // Do not force a triangle at nearly overlapping arms or extremely
        // short edges. Size the wye by its nearest real/virtual anchor.
        for (var i=0;i<vectors.length;i++) for (var j=i+1;j<vectors.length;j++) {
            if (vectors[i].y*vectors[j].y+vectors[i].x*vectors[j].x > Math.cos(Math.PI/12)) return;
        }
        // 45% of the shortest approach, capped at roughly 120 metres.
        var radius = Math.min(0.00108,0.45*Math.min(...vectors.map(function(v) {return v.length;})));
        if (radius < 0.00001) return;
        var specs = vectors.map(function(v) {
            return {arm:v.arm, coord:{lat:center.lat+v.y*radius,lng:center.lng+v.x*radius/scale},
                y:v.y,x:v.x/scale,radius:radius,outerLength:v.length-radius};
        });
        if (specs.some(function(p) {return !valid_alignment_coordinate(p.coord) || N_track_points.has(loop_point_key(p.coord));}) ||
            new Set(specs.map(function(p) {return loop_point_key(p.coord);})).size !== 3) return;
        expansions.set(id,{arms:arms,specs:specs});
    });
    // Adjacent auto-wyes are ambiguous; retain the authored junctions.
    var adjacent = new Set();
    expansions.forEach(function(wye,id) {
        wye.arms.forEach(function(arm) {
            if (expansions.has(arm)) {adjacent.add(id);adjacent.add(arm);}
        });
    });
    adjacent.forEach(function(id) {expansions.delete(id);});
    var ports = new Map();
    expansions.forEach(function(wye,id) {
        // Another generated junction might round to the same coordinates.
        if (wye.specs.some(function(p) {return N_track_points.has(loop_point_key(p.coord));})) return;
        var byArm = new Map();
        wye.specs.forEach(function(spec) {
            var port = virtual_track_point(spec.coord);
            get_track_point(port).wye_port = {junction:id,arm:spec.arm,y:spec.y,x:spec.x,
                radius:spec.radius,outerLength:spec.outerLength};
            byArm.set(spec.arm,port);
        });
        ports.set(id,byArm);
    });
    N_lines.forEach(function(line) {
        var path = line.draw_map;
        if (!path.some(function(id) {return ports.has(id);})) return;
        line.unexpanded_draw_map = path;
        line.draw_map = path.flatMap(function(id,i) {
            var byArm = ports.get(id);
            return byArm ? [byArm.get(path[i-1]),byArm.get(path[i+1])] : [id];
        });
    });
}

// Each of the three ports joins its outer arm tangentially to BOTH of its
// short connecting sides. The shared handles make the wye visible without
// a sharp kink or the overshoot of a long approach controlling a short edge.
function loop_wye_curve_handle(id,neighbor) {
    var point = get_track_point(id), meta = point.wye_port;
    if (!meta) return null;
    var other = get_track_point(neighbor), p = point.marker.getLatLng();
    var sign, reach;
    if (neighbor === meta.arm) {
        sign = 1;reach = Math.min(meta.radius*0.45,meta.outerLength*0.35);
    } else if (other.wye_port && other.wye_port.junction === meta.junction) {
        var q = other.marker.getLatLng(), scale = Math.cos(p.lat*Math.PI/180);
        var chord = Math.hypot(q.lat-p.lat,(q.lng-p.lng)*scale);
        sign = -1;reach = Math.min(meta.radius*0.45,chord*0.35);
    } else return null;
    return [p.lat+sign*meta.y*reach,p.lng+sign*meta.x*reach];
}

// Prevent the default spline's long handle at the next ordinary point
// from overwhelming the now-shorter arm leading to the new wye port.
// Keep its existing tangent direction, so the adjoining track stays smooth.
function loop_wye_limit_outer_handle(id,neighbor,handle) {
    var point = get_track_point(id), other = get_track_point(neighbor);
    if (point.wye_port || !other.wye_port || other.wye_port.arm !== id) return handle;
    var p = point.marker.getLatLng(), q = other.marker.getLatLng();
    var scale = Math.max(1e-6,Math.cos(p.lat*Math.PI/180));
    var y = handle[0]-p.lat, x = handle[1]-p.lng;
    var length = Math.hypot(y,x*scale);
    var limit = Math.hypot(q.lat-p.lat,(q.lng-p.lng)*scale)*0.45;
    if (length <= limit) return handle;
    return [p.lat+y*limit/length,p.lng+x*limit/length];
}

// Reapplying a path or changing direction/terminals must not forget which
// stops were once pass-through points. A detour remains automatic only while
// its local visits are unchanged; an explicitly rerouted visit is authored.
function loop_preserve_service_edits(line, value) {
    if (!line.loop_path || !line.loop_path.service_edits || value.service_edits !== undefined) return value;
    function visit_context(points, id) {
        return points.flatMap(function(p,i) {
            return p===id ? [[i?loop_point_key(points[i-1]):null,
                i+1<points.length?loop_point_key(points[i+1]):null]] : [];
        });
    }
    var saved = line.loop_path.service_edits.filter(function(edit) {
        return line.has_station(edit.station) && value.points.includes(edit.station) &&
            (edit.kind==='pass_through' || JSON.stringify(visit_context(line.loop_path.points,edit.station))===
                JSON.stringify(visit_context(value.points,edit.station)));
    });
    return saved.length?Object.assign({},value,{service_edits:loop_copy(saved)}):value;
}

function set_loop_path(line, value, shared_repairs) {
    var error = !line || line.name === 'N/A' ? 'Choose a service.' : loop_validate(line,value,N_stations);
    if (error) return error;
    // A shared-detour repair is explicitly queued in the editor. Reconnect
    // only the matching visits of other paths that can keep every stop.
    var updates=loop_shared_repair_updates(line,value.points,shared_repairs||[]);
    line.loop_path = loop_copy(loop_preserve_service_edits(line,value));
    updates.forEach(function(update){update.line.loop_path.points=update.points;});
    redraw_all_lines();
    regenerate_popups();
    generate_route_diagram(N_active_line);
    return null;
}
function clear_loop_path(line) {
    if (!line) return;
    line.loop_path = null;
    redraw_all_lines();
    regenerate_popups();
    generate_route_diagram(N_active_line);
}
// Remove a closed excursion only when it serves no remaining stop in
// its interior. A prior deletion must occur inside that excursion for
// automatic pruning; an explicit editor action can trim any empty branch.
// Keeping the longest qualifying span removes an entire abandoned stem,
// not merely the innermost reversal. All other visits and geometry survive.
function loop_trim_empty_excursions(points, served, removed_keys, retraced_only, on_trim) {
    if (removed_keys && !removed_keys.size) return points;
    var result = points;
    for (;;) {
        var seen = new Map(), latest_removed = -1, best = null;
        for (var i=0;i<result.length;i++) {
            var point=result[i], key=loop_point_key(point), first=seen.get(key);
            if (first!==undefined && i-first>1 &&
                (!removed_keys || latest_removed>first) &&
                (!best || i-first>best.end-best.start) &&
                (!retraced_only || loop_is_retraced_excursion(result,first,i))) {
                best={start:first,end:i};
            }
            // A served visit is a boundary. An excursion may begin and end
            // there, but may never swallow a surviving passenger stop.
            if (served.has(point)) {
                seen.clear();latest_removed=-1;
            } else if (removed_keys && removed_keys.has(key)) {
                latest_removed=i;
            }
            // Use the latest visit to separate independent empty lobes
            // that happen to start at the same non-station junction.
            seen.set(key,i);
        }
        if (!best) return result;
        if (on_trim) on_trim(result[best.start]);
        result=result.slice(0,best.start+1).concat(result.slice(best.end+1));
    }
}

function loop_is_retraced_excursion(points,first,last) {
    while (first<last) {
        if (!loop_points_equal(points[first++],points[last--])) return false;
    }
    return true;
}

// Prune an abandoned branch when its former stop was removed. For closed routes,
// move the seam to a surviving stop before inspecting repeated excursions.
function loop_repair_path(line, removed_keys) {
    if (!line.loop_path) return;
    var points = line.loop_path.points, served = new Set(line.stations);
    var removed_terminal=(line.loop_path.terminals||[]).some(function(id){return !served.has(id);});
    var restored_terminals=new Set();
    if (served.size < 2) {line.loop_path = null; return;}
    if (line.loop_path.service_edits) {
        line.loop_path.service_edits=line.loop_path.service_edits.filter(function(edit){return served.has(edit.station);});
        if (!line.loop_path.service_edits.length) delete line.loop_path.service_edits;
    }
    if (loop_points_equal(points[0],points[points.length-1]) && !served.has(points[0])) {
        var cycle = points.slice(0,-1);
        var first = cycle.findIndex(function(p){return served.has(p);});
        if (first >= 0) points = cycle.slice(first).concat(cycle.slice(0,first),[cycle[first]]);
    } else {
        while (points.length && !served.has(points[0])) points.shift();
        while (points.length && !served.has(points[points.length-1])) points.pop();
    }
    points=points.filter(function(p,i){return !i || !loop_points_equal(p,points[i-1]);});
    if (removed_keys && removed_keys.size) points=loop_trim_empty_excursions(points,served,removed_keys,false,function(anchor){
        if (removed_terminal && served.has(anchor)) restored_terminals.add(anchor);
    });
    line.loop_path.points = points;
    if(line.loop_path.terminals)line.loop_path.terminals=line.loop_path.terminals.filter(function(id){return served.has(id);});
    // Extending a marked internal turnback moves its mark to the new tip.
    // If that tip is deleted, restore the mark to the remaining turnback.
    // The seam/open endpoints already have automatic terminal detection.
    if (restored_terminals.size===1) {
        var anchor=restored_terminals.values().next().value;
        if (points[0]!==anchor && points[points.length-1]!==anchor &&
            points.filter(function(p){return p===anchor;}).length===1 &&
            !line.loop_path.terminals.includes(anchor)) line.loop_path.terminals.push(anchor);
    }
    if (loop_validate(line,line.loop_path,N_stations)) line.loop_path = null;
}
function loop_station_deleted(station) {
    var position = station.marker.getLatLng(), coord = {lat:position.lat,lng:position.lng};
    N_lines.forEach(function(line) {
        if (!line.loop_path) return;
        line.loop_path.points = line.loop_path.points.map(function(p){return p === station.id ? coord : p;});
    });
    return new Set([loop_point_key(coord)]);
}

function loop_without_points(points, keys) {
    return points.filter(function(p){return !keys.has(loop_point_key(p));})
        .filter(function(p,i,path){return !i || !loop_points_equal(p,path[i-1]);});
}

// Once branch pruning has finished, a deleted station that was just an
// ordinary track point must not leave an invisible kink. All itineraries
// using the point reconnect, unless it is still a physical junction.
// Independent authored coordinates are not affected.
function loop_cleanup_deleted_points(removed_keys) {
    if (!removed_keys || !removed_keys.size) return;
    var neighbors=new Map();
    N_lines.forEach(function(line){
        if (!line.loop_path) return;
        var path=line.loop_path.points;
        for(var i=1;i<path.length;i++){
            var a=loop_point_key(path[i-1]),b=loop_point_key(path[i]);
            [[a,b],[b,a]].forEach(function(edge){
                if (!removed_keys.has(edge[0])) return;
                if (!neighbors.has(edge[0])) neighbors.set(edge[0],new Set());
                neighbors.get(edge[0]).add(edge[1]);
            });
        }
    });
    var ordinary=new Set();
    neighbors.forEach(function(links,key){if(links.size<=2)ordinary.add(key);});
    if (!ordinary.size) return;
    N_lines.forEach(function(line){
        if (!line.loop_path || !line.loop_path.points.some(function(p){return ordinary.has(loop_point_key(p));})) return;
        var candidate=Object.assign({},line.loop_path,{points:loop_without_points(line.loop_path.points,ordinary)});
        if (!loop_validate(line,candidate,N_stations)) line.loop_path.points=candidate.points;
    });
}

// Removing only this service from a still-active station is different
// from deleting the physical station. Preserve its point if the itinerary
// shares an adjacent track with another service or needs it as a junction;
// otherwise this service can reconnect its own neighboring stops.
function loop_cleanup_removed_service_stop(line,station_id,undo_detour) {
    if (!line.loop_path || line.has_station(station_id)) return;
    var key=loop_point_key(station_id),links=new Set(),points=line.loop_path.points;
    for(var i=1;i<points.length;i++){
        if (points[i-1]===station_id) links.add(loop_point_key(points[i]));
        if (points[i]===station_id) links.add(loop_point_key(points[i-1]));
    }
    if (!links.size || links.size>2) return;
    var shared=N_lines.some(function(other){
        if (other===line) return false;
        var path=other.loop_path?other.loop_path.points.map(loop_point_key):loop_reference_draw_map(other).map(String);
        for(var i=1;i<path.length;i++){
            if (path[i-1]===key && links.has(path[i]) || path[i]===key && links.has(path[i-1])) return true;
        }
        return false;
    });
    if (shared && !undo_detour) return;
    var candidate=Object.assign({},line.loop_path,{points:loop_without_points(points,new Set([key]))});
    if (!loop_validate(line,candidate,N_stations)) line.loop_path.points=candidate.points;
}

function loop_service_edit(line,station_id) {
    return line.loop_path && (line.loop_path.service_edits||[]).find(function(edit){return edit.station===station_id;});
}
function loop_record_service_edit(line,station_id,kind) {
    if (!line.loop_path.service_edits) line.loop_path.service_edits=[];
    line.loop_path.service_edits.push({station:station_id,kind:kind});
}

// Older saves retain inactive station records and the coordinates that
// replaced their stops. Repair empty retraced excursions and ordinary
// invisible station points only with that evidence of deletion.
function loop_repair_legacy_deleted_branches() {
    var removed_keys = new Set(), active_keys = new Set();
    N_stations.forEach(function(station) {
        var key=loop_point_key(station.marker.getLatLng());
        (station.active ? active_keys : removed_keys).add(key);
    });
    active_keys.forEach(function(key){removed_keys.delete(key);});
    if (!removed_keys.size) return;
    N_lines.forEach(function(line) {
        if (!line.loop_path) return;
        var points=line.loop_path.points;
        if (!points.some(function(p){return !Number.isInteger(p)&&removed_keys.has(loop_point_key(p));})) return;
        var trimmed=loop_trim_empty_excursions(points,new Set(line.stations),removed_keys,true);
        if (trimmed!==points) line.loop_path.points=trimmed;
    });
    loop_cleanup_deleted_points(removed_keys);
}
function loop_point_latlng(p) {
    return Number.isInteger(p) ? N_stations[p].marker.getLatLng() : L.latLng(p);
}

// Extend a terminal rather than bending an existing edge around a new stop
// beyond it. Use the closest authored track point and its local approaches
// to distinguish an extension from an infill stop. A nearby unrelated edge
// wins over a terminal if its interior lies closer to the new stop.
function loop_extend_terminal(line, station_id, pos) {
    var points=line.loop_path.points, closed=loop_is_closed(line);
    var visits=closed ? points.slice(0,-1) : points;
    var nearest=-1, distance=Infinity;
    visits.forEach(function(p,i) {
        var d=loop_point_latlng(p).distanceTo(pos);
        if (d<distance) {nearest=i;distance=d;}
    });
    if (nearest<0 || distance<1e-3) return false;
    var terminal=visits[nearest];
    if (!line.has_station(terminal) || !loop_station_is_terminal(line,terminal) ||
        visits.filter(function(p){return loop_points_equal(p,terminal);}).length!==1) return false;
    var origin=loop_point_latlng(terminal), scale=Math.max(1e-6,Math.cos(origin.lat*Math.PI/180));
    function vector(p) {return [p.lat-origin.lat,(p.lng-origin.lng)*scale];}
    function dot(a,b) {return a[0]*b[0]+a[1]*b[1];}
    var target=vector(pos), target_length2=dot(target,target), neighbors=[];
    if (nearest>0) neighbors.push(visits[nearest-1]);
    else if (closed) neighbors.push(visits[visits.length-1]);
    if (nearest<visits.length-1) neighbors.push(visits[nearest+1]);
    else if (closed) neighbors.push(visits[0]);
    // Beyond the terminal means not back along either existing approach.
    if (!neighbors.length || neighbors.some(function(p){
        return dot(target,vector(loop_point_latlng(p)))>0;
    })) return false;
    for (var i=1;i<points.length;i++) {
        var a=vector(loop_point_latlng(points[i-1])), b=vector(loop_point_latlng(points[i]));
        var edge=[b[0]-a[0],b[1]-a[1]], length2=dot(edge,edge);
        if (!length2) continue;
        var t=Math.max(0,Math.min(1,dot([target[0]-a[0],target[1]-a[1]],edge)/length2));
        var offset=[target[0]-a[0]-t*edge[0],target[1]-a[1]-t*edge[1]];
        if (dot(offset,offset)<target_length2-1e-12) return false;
    }
    if (closed && nearest===0) line.loop_path.points=[station_id].concat(points,[station_id]);
    else if (!closed && nearest===0) line.loop_path.points=[station_id].concat(points);
    else if (!closed && nearest===points.length-1) line.loop_path.points=points.concat([station_id]);
    else line.loop_path.points=points.slice(0,nearest+1).concat([station_id,terminal],points.slice(nearest+1));
    if (line.loop_path.terminals) line.loop_path.terminals=line.loop_path.terminals.map(function(id){
        return id===terminal ? station_id : id;
    });
    return true;
}

function loop_insert_station(line, station_id) {
    if (!line.loop_path) return;
    var points = line.loop_path.points;
    if (points.includes(station_id)) {
        // Adding service to a pre-existing pass-through changes only
        // boarding, not track. Removing that service must restore it.
        loop_record_service_edit(line,station_id,'pass_through');
        return;
    }
    // Adding a route to an existing station is not the same as creating a
    // new physical station. Other itineraries must not be diverted (or
    // receive a duplicate visit to a station they already serve).
    var existing=N_stations[station_id].lines.some(function(id){return id!==line.id;});
    var pos = N_stations[station_id].marker.getLatLng(), best = Infinity, index = 0;
    if (loop_extend_terminal(line,station_id,pos)) {
        if(existing)loop_record_service_edit(line,station_id,'detour');
        return;
    }
    // Select a physical edge, not a visit. All traversals of the same edge
    // receive the new stop, including the reverse traversal of a balloon stem.
    for (var i=1;i<points.length;i++) {
        var a=loop_point_latlng(points[i-1]), b=loop_point_latlng(points[i]);
        var cost=a.distanceTo(pos)+pos.distanceTo(b)-a.distanceTo(b);
        if (cost < best) {best=cost;index=i;}
    }
    if (!index) return;
    var u=points[index-1],v=points[index];
    // A station built on an explicitly shared edge also subdivides that
    // geometry on other explicit itineraries, without adding a service stop.
    N_lines.forEach(function(other){
        if(!other.loop_path || existing && other!==line)return;
        var path=other.loop_path.points,updated=[path[0]];
        for(var j=1;j<path.length;j++){
            if(loop_same_edge(path[j-1],path[j],u,v))updated.push(station_id);
            updated.push(path[j]);
        }
        other.loop_path.points=updated;
    });
    if(existing)loop_record_service_edit(line,station_id,'detour');
}
// A cyclic service does not turn at an arbitrary starting stop. A balloon
// terminus has one incident physical edge and no intermediate visits there.
function loop_same_edge(a,b,u,v) {
    return loop_points_equal(a,u)&&loop_points_equal(b,v)||loop_points_equal(a,v)&&loop_points_equal(b,u);
}
function loop_station_is_terminal(line,sid) {
    // A directional balloon may turn back at a station on the circuit,
    // e.g. Broad Street, despite using a different track in either direction.
    if((line.loop_path.terminals||[]).includes(sid))return true;
    var points = line.loop_path.points;
    if (points.slice(1,-1).includes(sid)) return false;
    var first=points[0]===sid,last=points[points.length-1]===sid;
    if (first&&last) return loop_points_equal(points[1],points[points.length-2]);
    return first||last;
}

// Repair an older shared-edge diversion without deleting its physical
// station or other visits. A repair names a particular undirected triple
// (approach, unwanted visit, departure), not every occurrence of the station.
function loop_selected_detour(line,points,index) {
    if (!line || index<=0 || index>=points.length-1 || !Number.isInteger(points[index]) ||
        line.has_station(points[index]) || loop_points_equal(points[index-1],points[index+1])) return null;
    return {from:points[index-1],station:points[index],to:points[index+1]};
}
function loop_without_detour(points,repair) {
    return points.filter(function(point,i){
        return !(point===repair.station && i>0 && i<points.length-1 &&
            loop_same_edge(points[i-1],points[i+1],repair.from,repair.to));
    });
}
function loop_shared_repair_updates(line,draft,repairs) {
    var updates=[];
    N_lines.forEach(function(other){
        if (other===line || !other.loop_path) return;
        var original=other.loop_path.points,points=original;
        repairs.forEach(function(repair){
            // If the selected service reintroduced the visit in its draft,
            // discard the corresponding repair rather than affecting others.
            if (loop_without_detour(draft,repair).length!==draft.length) return;
            var candidate=loop_without_detour(points,repair);
            if (candidate.length!==points.length &&
                !loop_validate(other,Object.assign({},other.loop_path,{points:candidate}),N_stations)) points=candidate;
        });
        if (points!==original) updates.push({line:other,points:points});
    });
    return updates;
}

// ---- Editor ----
function loop_is_open() {return loop_editor.open;}
function loop_selected_line() {
    var val=$('#loop-line').val(); return val===null||val===''?null:N_lines[Number(val)];
}
function loop_status(message) {$('#loop-status').text(message);}

function loop_draft_base(line) {
    return line ? JSON.stringify([line.stations,line.loop_path||loop_reference_draw_map(line)]) : null;
}

// Preserve the draft, but require an explicit reload if the underlying
// service changed. A redraw unrelated to this draft does not invalidate it.
function loop_note_network_change() {
    if (!loop_editor.open || !loop_editor.target) return;
    var line=loop_selected_line();
    if (!route_target_matches(loop_editor.target,line) ||
        loop_editor.base!==loop_draft_base(line) ||
        loop_editor.points.some(function(p){return Number.isInteger(p)&&(!N_stations[p]||!N_stations[p].active);})) {
        loop_editor.stale=true;
        $('#loop-apply,#loop-clear').prop('disabled',true);
        loop_clear_preview();
        loop_status('The network changed while this draft was open. Use Discard draft to reload the current path.');
    }
}
function loop_point_label(point,line) {
    if (Number.isInteger(point)) return N_stations[point].name + (line.has_station(point)?'':' (pass-through)');
    return 'Track point ' + Number(point.lat.toFixed(5)) + ', ' + Number(point.lng.toFixed(5));
}
function loop_clear_preview() {
    if (loop_editor.preview) {map.removeLayer(loop_editor.preview);loop_editor.preview=null;}
}
function loop_preview() {
    loop_clear_preview();
    if (!loop_editor.open || loop_editor.stale) return;
    var line=loop_selected_line(), points=loop_editor.points;
    if (!line || !points.length) return;
    var group=L.layerGroup().addTo(map);
    loop_editor.preview=group;
    var locs=points.map(function(p){return Number.isInteger(p)?N_stations[p].marker.getLatLng():L.latLng(p);});
    if (locs.length>1) group.addLayer(L.polyline(locs,{color:line.color_bg,weight:5,dashArray:'7 6',opacity:.85,clickable:false,interactive:false}));
    // Show geometry-only points as small editable preview handles; never real stations.
    points.forEach(function(p,i){
        if (Number.isInteger(p)) return;
        var marker=L.circleMarker(locs[i],{radius:i===loop_editor.selected?7:4,color:'#fff',weight:2,fillColor:line.color_bg,fillOpacity:1});
        marker.on('click',function(e){
            if(e.originalEvent)L.DomEvent.stopPropagation(e.originalEvent);
            loop_editor.selected=i;loop_refresh();
        });
        group.addLayer(marker);
    });
}
function loop_refresh() {
    var line=loop_selected_line(), points=loop_editor.points, list=$('#loop-points'), reuse=$('#loop-reuse');
    list.empty();reuse.empty();
    if (!line) {loop_clear_preview();$('#loop-apply,#loop-clear,#loop-close-circle,#loop-return,#loop-revisit,#loop-remove,#loop-up,#loop-down,#loop-split,#loop-move,#loop-terminal,#loop-trim-empty,#loop-reconnect-shared').prop('disabled',true);return;}
    points.forEach(function(p,i){
        var label=(i+1)+'. '+loop_point_label(p,line)+(loop_editor.terminals.includes(p)?' (designated terminus)':'');
        list.append($('<option>').val(i).text(label));
        reuse.append($('<option>').val(i).text(label));
    });
    loop_editor.selected=Math.max(0,Math.min(points.length-1,loop_editor.selected));
    list.val(String(loop_editor.selected));
    var selectedPoint=points[loop_editor.selected];
    $('#loop-terminal').prop('disabled',!Number.isInteger(selectedPoint)||!line.has_station(selectedPoint)).prop('checked',loop_editor.terminals.includes(selectedPoint));
    $('#loop-return,#loop-revisit,#loop-remove,#loop-up,#loop-down,#loop-split,#loop-move').prop('disabled',!points.length);
    $('#loop-close-circle').prop('disabled',points.length<2);
    $('#loop-clear').prop('disabled',!line.loop_path);
    var valid=!loop_validate(line,{points:points,direction:$('#loop-direction').val(),terminals:loop_editor.terminals},N_stations);
    $('#loop-apply').prop('disabled',!valid || loop_editor.stale);
    if(loop_editor.stale) {
        $('#loop-clear').prop('disabled',true);
        loop_status('The network changed while this draft was open. Use Discard draft to reload the current path.');
    }
    $('#loop-trim-empty').prop('disabled',!valid || loop_trim_empty_excursions(points,new Set(line.stations)).length===points.length);
    $('#loop-reconnect-shared').prop('disabled',!valid || !loop_selected_detour(line,points,loop_editor.selected));
    $('#loop-count').text(points.length+' travel points · '+line.stations.length+' unique stops');
    loop_preview();
}
function loop_load_draft() {
    var line=loop_selected_line();
    loop_editor.target=capture_route_target(line);
    loop_editor.base=loop_draft_base(line);
    loop_editor.stale=false;
    loop_editor.points=line?(line.loop_path?loop_copy(line.loop_path.points):loop_reference_draw_map(line).map(loop_point_from_id)):[];
    loop_editor.selected=loop_editor.points.length-1;
    loop_editor.terminals=line&&line.loop_path?loop_copy(line.loop_path.terminals||[]):[];
    loop_editor.shared_repairs=[];
    $('#loop-direction').val(line&&line.loop_path?line.loop_path.direction:'both');
    $('#loop-map-mode').val('insert');
    loop_refresh();loop_fill_reference();
    loop_status(line&&line.loop_path?'Saved itinerary loaded. Select a point to edit it.':line&&line.track_alignments.length?'Current aligned tracks loaded. Applying fixes this itinerary; restore automatic route to reactivate alignment locks.':'Select a point, then insert track points or close the circuit.');
}
function loop_open() {
    if (!can_start_game()||!N_game_started) return;
    trip_trace_close();close_track_alignment_panel();close_express_panel();close_edit_line_panel();close_connector_panel();close_delete_line_panel();
    $('#custom-line-options').hide();N_custom_line_shown=false;
    cancel_pending_transfer();map.closePopup();
    map_build_block_until=0;
    loop_editor.open=true;
    $('#loop-panel').show();$('#loop-btn').attr('aria-expanded','true');
    var select=$('#loop-line').empty();
    N_lines.filter(function(l){return l.name!=='N/A'&&l.stations.length>=2;}).forEach(function(l){
        select.append($('<option>').val(l.id).text(l.name+(l.loop_path?' (custom path)':'')));
    });
    if(N_active_line&&select.find('option[value="'+N_active_line.id+'"]').length)select.val(String(N_active_line.id));
    loop_load_draft();
    var panel=document.getElementById('loop-panel');
    if(panel.scrollIntoView)panel.scrollIntoView({block:'nearest'});
    if(!loop_selected_line())loop_status('Build at least two stations on a line or connector first.');
}
function loop_close() {
    loop_clear_preview();loop_editor.open=false;loop_editor.target=null;loop_editor.base=null;loop_editor.stale=false;loop_editor.points=[];loop_editor.terminals=[];loop_editor.shared_repairs=[];loop_editor.selected=-1;
    $('#loop-panel').hide();$('#loop-btn').attr('aria-expanded','false');
}
function loop_insert_points(points) {
    var draft=loop_editor.points, index=loop_editor.selected+1;
    if (index>0&&loop_points_equal(draft[index-1],points[0]))points=points.slice(1);
    if (index<draft.length&&loop_points_equal(draft[index],points[points.length-1]))points=points.slice(0,-1);
    draft.splice(index,0,...points);
    loop_editor.selected=index+points.length-1;
    loop_refresh();
}
function loop_pick_station(id) {
    if(!loop_is_open())return false;
    if(loop_selected_line())loop_insert_points([id]);
    return true;
}
function loop_map_click(e) {
    if(!loop_is_open())return false;
    if(!loop_selected_line()) return true;
    var point={lat:Number(e.latlng.lat.toFixed(7)),lng:Number(e.latlng.lng.toFixed(7))};
    if($('#loop-map-mode').val()==='move'){
        var old=loop_editor.points[loop_editor.selected];
        if(Number.isInteger(old)||!old){loop_status('Select a geometry-only point to move.');return true;}
        // Keep each repeated occurrence of the same junction connected.
        loop_editor.points=loop_editor.points.map(function(p){return loop_points_equal(p,old)?point:p;});
        $('#loop-map-mode').val('insert');loop_refresh();
    }else loop_insert_points([point]);
    return true;
}
function loop_fill_reference() {
    var select=$('#loop-reference').empty(),line=loop_selected_line();
    N_lines.filter(function(l){return l!==line&&l.draw_map.length>=2;}).forEach(function(l){
        select.append($('<option>').val(l.id).text(l.name));
    });
    loop_fill_reference_points();
}
function loop_fill_reference_points() {
    var id=$('#loop-reference').val(),from=$('#loop-reference-from').empty(),to=$('#loop-reference-to').empty();
    var ref=id===null?null:N_lines[Number(id)],line=loop_selected_line();
    if(!ref||!line)return;
    var ref_path=loop_reference_draw_map(ref);
    ref_path.forEach(function(p,i){
        var label=(i+1)+'. '+loop_point_label(loop_point_from_id(p),line);
        from.append($('<option>').val(i).text(label));to.append($('<option>').val(i).text(label));
    });
    to.val(String(ref_path.length-1));
    $('#loop-reference-wrap').prop('disabled',!loop_is_closed(ref)).prop('checked',false);
}
function loop_copy_reference() {
    var value=$('#loop-reference').val(), ref=value===null?null:N_lines[Number(value)];
    if(!ref)return;
    var ref_path=loop_reference_draw_map(ref);
    var a=Number($('#loop-reference-from').val()),b=Number($('#loop-reference-to').val()), n=ref_path.length;
    if(a===b||a<0||b<0||a>=n||b>=n){loop_status('Choose two different reference occurrences.');return;}
    var path;
    if($('#loop-reference-wrap').prop('checked')&&loop_is_closed(ref)){
        // Follow the alternative arc through the saved sequence seam.
        if(a<b) path=ref_path.slice(0,a+1).reverse().concat(ref_path.slice(b,n-1).reverse());
        else path=ref_path.slice(a,n).concat(ref_path.slice(1,b+1));
    }else{
        path=ref_path.slice(Math.min(a,b),Math.max(a,b)+1);
        if(a>b)path.reverse();
    }
    // The seam's first and final entries are the same physical point.
    path=path.filter(function(p,i){return !i||p!==path[i-1];});
    loop_insert_points(path.map(loop_point_from_id));
    loop_status('Track section copied in travel order. Non-served stations remain pass-through points.');
}
function loop_append_return(index) {
    var p=loop_editor.points;
    if(index<0||index>=p.length-1){loop_status('Select an earlier junction to close and return to the start.');return;}
    var tail=p.slice(0,index+1).reverse();
    if(loop_points_equal(p[p.length-1],tail[0]))tail.shift();
    loop_editor.selected=p.length-1;loop_insert_points(loop_copy(tail));
}
$(function(){
    $('#loop-btn').on('click keydown',function(e){
        if(e.type==='keydown'&&e.key!=='Enter'&&e.key!==' ')return;
        e.preventDefault();loop_is_open()?loop_close():loop_open();
    });
    $('#loop-close').on('click',loop_close);
    $('#loop-panel').on('keydown',function(e){if(e.key==='Escape'){e.stopPropagation();loop_close();}});
    $('#loop-line').on('change',loop_load_draft);
    $('#loop-points').on('change',function(){loop_editor.selected=Number(this.value);loop_refresh();});
    $('#loop-terminal').on('change',function(){var id=loop_editor.points[loop_editor.selected];if(!Number.isInteger(id)||!loop_selected_line().has_station(id))return;loop_editor.terminals=loop_editor.terminals.filter(function(p){return p!==id;});if(this.checked)loop_editor.terminals.push(id);loop_refresh();});
    $('#loop-direction').on('change',loop_refresh);
    $('#loop-reference').on('change',loop_fill_reference_points);
    $('#loop-copy-reference').on('click',loop_copy_reference);
    $('#loop-close-circle').on('click',function(){loop_append_return(0);});
    $('#loop-return').on('click',function(){loop_append_return(loop_editor.selected);});
    $('#loop-revisit').on('click',function(){var p=loop_editor.points[Number($('#loop-reuse').val())];if(p!==undefined)loop_insert_points([loop_copy(p)]);});
    $('#loop-remove').on('click',function(){loop_editor.points.splice(loop_editor.selected,1);loop_refresh();});
    $('#loop-trim-empty').on('click',function(){
        var line=loop_selected_line();
        if(!line || $(this).prop('disabled'))return;
        var points=loop_editor.points;
        loop_editor.points=loop_trim_empty_excursions(points,new Set(line.stations));
        loop_refresh();
        loop_status('Empty branches trimmed from the draft. Apply path to save, or Discard draft to undo.');
    });
    $('#loop-reconnect-shared').on('click',function(){
        var line=loop_selected_line(),repair=loop_selected_detour(line,loop_editor.points,loop_editor.selected);
        if (!repair || $(this).prop('disabled')) return;
        loop_editor.points=loop_without_detour(loop_editor.points,repair);
        loop_editor.shared_repairs.push(loop_copy(repair));
        var count=loop_shared_repair_updates(line,loop_editor.points,loop_editor.shared_repairs).length;
        loop_refresh();
        loop_status('Detour removed from the draft. Apply path to reconnect matching visits on '+count+
            ' other service(s) without losing any served stops; Discard draft to undo.');
    });
    $('#loop-up,#loop-down').on('click',function(){
        var i=loop_editor.selected,j=i+(this.id==='loop-up'?-1:1),p=loop_editor.points;
        if(j<0||j>=p.length)return;
        var hold=p[i];p[i]=p[j];p[j]=hold;loop_editor.selected=j;loop_refresh();
    });
    $('#loop-move').on('click',function(){$('#loop-map-mode').val('move');loop_status('Click the new location for the selected track point. All its visits move together.');});
    $('#loop-split').on('click',function(){
        var p=loop_editor.points,i=loop_editor.selected;
        if(i<0||i+1>=p.length){loop_status('Select a point before the segment to split.');return;}
        function pos(x){return Number.isInteger(x)?N_stations[x].marker.getLatLng():L.latLng(x);}
        var a=pos(p[i]),b=pos(p[i+1]),mid=map.unproject(map.project(a).add(map.project(b)).divideBy(2));
        var point={lat:Number(mid.lat.toFixed(7)),lng:Number(mid.lng.toFixed(7))};
        var u=p[i],v=p[i+1],updated=[p[0]],selectIndex=i+1;
        for(var k=1;k<p.length;k++){
            if(loop_same_edge(p[k-1],p[k],u,v)){
                if(k===i+1)selectIndex=updated.length;
                updated.push(point);
            }
            updated.push(p[k]);
        }
        loop_editor.points=updated;loop_editor.selected=selectIndex;loop_refresh();
        loop_status('Junction inserted. Reuse this point to join or close a loop, or move it on the map.');
    });
    $('#loop-reload').on('click',loop_load_draft);
    $('#loop-clear').on('click',function(){loop_note_network_change();if(loop_editor.stale)return;clear_loop_path(loop_selected_line());loop_load_draft();loop_status('Automatic route restored.');});
    $('#loop-apply').on('click',function(){
        loop_note_network_change();
        if(loop_editor.stale)return;
        var line=loop_selected_line(), value={direction:$('#loop-direction').val(),points:loop_editor.points};
        if(loop_editor.terminals.length)value.terminals=loop_editor.terminals;
        var count=loop_shared_repair_updates(line,value.points,loop_editor.shared_repairs).length;
        var error=set_loop_path(line,value,loop_editor.shared_repairs);
        if(error){loop_status(error);return;}
        loop_load_draft();loop_status('Travel path saved.'+(count?' Reconnected matching visits on '+count+' other service(s).':'')+' Served stations and transfers are unchanged.');
    });
});
