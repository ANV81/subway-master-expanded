class Line {
    constructor(name, html, css, color_bg, color_text, category) {
        this.name = name;
        this.html = html;
        this.css = css;
        this.color_bg = color_bg;
        this.color_text = color_text;
        this.branch = false;
        this.category = valid_route_category(category) ? category : 'unassigned';

        this.stations = [];
        this.draw_map = [];
        this.track_alignments = [];
        this.alignment_infill = [];
        this.alignment_anchor_order = [];
        this.loop_path = null;
        this.track_reversed = [];
        this.track_alignment_status = [];
        this.tracks = [];
        this.control_points = [];

        this.id = line_id_generator.generate();
        this.slot_revision = 0; // Runtime only; never stored in saved games.
    }

    to_json() {
        var json = {
            "name": this.name,
            "html": this.html,
            "css": this.css,
            "color_bg": this.color_bg,
            "color_text": this.color_text,
            "stations": this.stations,
            "draw_map": loop_reference_draw_map(this),
            "id": this.id,
            "is_connector": this.is_connector || false,
            "connector_parent": this.connector_parent || null,
            "category": get_route_category(this)
        };
        if (typeof BNSDriveFleet!=='undefined' && BNSDriveFleet.valid(this.drive_fleet)) json.drive_fleet=this.drive_fleet;
        if (this.terrain_transitions?.length) json.terrain_transitions = this.terrain_transitions.map(t=>({...t}));
        if (this.track_alignments.length) json.track_alignments = this.track_alignments;
        if (this.track_alignments.length && this.alignment_infill.length) json.alignment_infill = this.alignment_infill;
        if (this.loop_path) json.loop_path = this.loop_path;
        if (this.appearance_customized === true) json.appearance_customized = true;
        if (is_retired_builtin_slot(this.id) && this.name !== 'N/A') json.restored_retired_builtin = true;
        return json;
    }

    has_station(station_id) {
        if (is_in_array(station_id, this.stations)) {
            return true;
        } else {
            return false;
        }
    }

    insert_station(station_id) {
        var aligned_pos=alignment_station_insertion_pos(this,station_id);
        if (aligned_pos!==null) return this.insert_station_at_pos(station_id,aligned_pos);

        var line_insertion_pos = 0;
        var line_insertion_best = -1;
        var line_length = this.stations.length;

        if (line_length > 0) {

            var clone = this.stations.slice(0);
            var line_insertion_best = -1;
            var line_insertion_pos = 0;

            for (var q = 0; q <= line_length; q++) {

                clone.splice(q, 0, station_id);

                // Compute total distance
                var total_distance = 0;
                for (var r = 1; r <= line_length; r++) {
                    var st_prev = N_stations[clone[r-1]].marker.getLatLng();
                    var st_next = N_stations[clone[r]].marker.getLatLng();
                    total_distance += Math.pow((Math.pow(st_prev.lat - st_next.lat, 2) + Math.pow(st_prev.lng - st_next.lng, 2)), 0.5);
                }
                if (total_distance < line_insertion_best || line_insertion_best == -1) {
                    line_insertion_pos = q;
                    line_insertion_best = total_distance;
                }
                clone = this.stations.slice(0);
            }
        }

        return this.insert_station_at_pos(station_id, line_insertion_pos);

    }

    insert_station_at_pos(station_id, line_insertion_pos) {

        if (this.has_station(station_id)) return this.stations.indexOf(station_id);
        if (!this.loop_path && this.track_alignments.length &&
            (!N_stations[station_id].lines.length ||
             this.draw_map.includes(station_id) && N_lines.some(function(other){return other.alignment_infill.includes(station_id);})))
            this.alignment_infill.push(station_id);
        var anchor_path=this.draw_map.slice();
        var anchor_index=alignment_station_insertion_index(this,station_id);
        if(anchor_index!==null&&!anchor_path.includes(station_id))anchor_path.splice(anchor_index,0,station_id);
        this.stations.splice(line_insertion_pos, 0, station_id);
        alignment_remember_anchor_order(this,anchor_path);
        loop_insert_station(this,station_id);

        // Add this line to the station's array of lines.
        if (!is_in_array(this.id, N_stations[station_id].lines)) {
            N_stations[station_id].lines.push(this.id);
        }

        // Generate impacted draw maps.
        for (var i = 0; i < N_stations[station_id].lines.length; i++) {
            //N_lines[N_stations[station_id].lines[i]].generate_draw_map();
        }

        return line_insertion_pos;
    }

    remove_station(station_id) {

        if (N_stations[station_id].lines.length == 1) {
            N_stations[station_id].del();
        } else {
            var station_pos = this.stations.indexOf(station_id);
            var service_edit=loop_service_edit(this,station_id);
            if (station_pos > -1) {
                this.stations.splice(station_pos, 1);
                this.alignment_infill=this.alignment_infill.filter(function(id){return id!==station_id;});
            }

            var line_pos = N_stations[station_id].lines.indexOf(this.id);
            if (line_pos > -1) {
                N_stations[station_id].lines.splice(line_pos, 1);
            }
            var was_pass_through=service_edit && service_edit.kind==='pass_through';
            loop_repair_path(this,station_pos>-1 && !was_pass_through ? new Set([loop_point_key(station_id)]) : undefined);
            if (station_pos>-1 && !was_pass_through) loop_cleanup_removed_service_stop(this,station_id,service_edit && service_edit.kind==='detour');
        }

    }

    generate_draw_map() {
        // The service list describes stops; the draw map describes the track.
        // For each pair of consecutive served stops, find an ordered stretch
        // of another service connecting the same endpoints, however long it is.
        this.draw_map = [];
        // Temporary provenance, rebuilt on every redraw and never saved.
        this.draw_sources = [];
        var served = new Set(this.stations);
        var used = new Set();
        for (var i = 0; i < this.stations.length; i++) {
            var from = this.stations[i];
            this.draw_map.push(from);
            used.add(from);
            if (i + 1 === this.stations.length) break;

            var to = this.stations[i + 1];
            var stretch = shared_track_stretch(this, from, to, served, used);
            if (stretch.source_id !== null) {
                this.draw_sources.push({from: from, to: to, source_id: stretch.source_id,
                    related: stretch.related, same_mode: stretch.same_mode});
            }
            stretch.ids.forEach((id) => {
                this.draw_map.push(id);
                used.add(id);
            });
        }
    }

    generate_control_points () {
        this.control_points = [];
        this.simple_loop_geometry = false;
        this.loop_terminal_handles = new Map();
        if (USE_CURVED_TRACKS) {
            if (this.draw_map.length > 1) {
                var coordinates = this.draw_map.map(function(id) {
                    var point = get_track_point(id).marker.getLatLng();
                    return [point.lat,point.lng];
                });
                var category = typeof get_route_category==='function'?get_route_category(this):'light_rail';
                var handles = coordinates.map(function(point,i) {
                    return track_proportional_handles(coordinates[i-1],point,coordinates[i+1],category);
                });
                for (var i=1;i<coordinates.length;i++) {
                    this.control_points[i-1] = [handles[i-1][1],handles[i][0]];
                }
                if (this.loop_path) {
                    var n=this.draw_map.length;
                    // Use the neighboring points across the wrap for the
                    // seam, except where a balloon reverses at its terminus.
                    if (this.draw_map[0]===this.draw_map[n-1] &&
                        this.draw_map[1]!==this.draw_map[n-2] && n>3) {
                        var seam=track_proportional_handles(coordinates[n-2],coordinates[0],coordinates[1],category);
                        this.control_points[0][0]=seam[1];
                        this.control_points[n-2][1]=seam[0];
                    }
                    // A simple circuit supplies the uninterrupted tangent at
                    // shared junctions; balloon branches should not pull it
                    // sideways when their physical edges are bundled with it.
                    this.simple_loop_geometry = loop_simple_circuit(this);
                    this.loop_terminal_handles = loop_terminal_curve_handles(this);
                    for (var e=0; e<n-1; e++) {
                        var from_handle = this.loop_terminal_handles.get(this.draw_map[e]);
                        var to_handle = this.loop_terminal_handles.get(this.draw_map[e+1]);
                        if (from_handle) this.control_points[e][0] = from_handle;
                        if (to_handle) this.control_points[e][1] = to_handle;
                    }
                    var first_edges=new Map();
                    for(var e=0;e<n-1;e++){
                        var key=track_edge_key(this.draw_map[e],this.draw_map[e+1]),first=first_edges.get(key);
                        if(first!==undefined) this.control_points[e]=this.draw_map[first]===this.draw_map[e]?
                            this.control_points[first]:this.control_points[first].slice().reverse();
                        else first_edges.set(key,e);
                    }
                }
                for (var e=0; e<this.draw_map.length-1; e++) {
                    var from_wye = loop_wye_curve_handle(this.draw_map[e],this.draw_map[e+1]);
                    var to_wye = loop_wye_curve_handle(this.draw_map[e+1],this.draw_map[e]);
                    if (from_wye) this.control_points[e][0] = from_wye;
                    else this.control_points[e][0] = loop_wye_limit_outer_handle(this.draw_map[e],this.draw_map[e+1],this.control_points[e][0]);
                    if (to_wye) this.control_points[e][1] = to_wye;
                    else this.control_points[e][1] = loop_wye_limit_outer_handle(this.draw_map[e+1],this.draw_map[e],this.control_points[e][1]);
                }
            }
        }
    }

    draw() {
        trip_trace_network_changed();

        // Remove existing tracks.
        for (var i = 0; i < this.tracks.length; i++) {
            var track = this.tracks[i];
            curve_layer.removeLayer(track);
        }

        // Clear tracks array.
        this.tracks = [];
        this.track_reversed = [];
        var rendered_edges = new Map();

        var curve_options = {"color": this.color_bg, "weight": TRACK_WIDTH, "fill": false, "smoothFactor": 1.0, "offset": 0, "clickable": false, "pointer-events": "none", "className": "no-hover"};

        if (USE_CURVED_TRACKS) {

            if (this.draw_map.length > 1) {

                for (i = 1; i < this.draw_map.length; i++) {

                    var bezier_options = ['M', [get_track_point(this.draw_map[i-1]).marker.getLatLng().lat, get_track_point(this.draw_map[i-1]).marker.getLatLng().lng]];

                    //this.control_points[i-1] = [[spline.controls[i-1][1].y, spline.controls[i-1][1].x], [spline.controls[i][0].y, spline.controls[i][0].x]];

                    var station_prev = get_track_point(this.draw_map[i-1]);
                    var station_next = get_track_point(this.draw_map[i]);
                    var edge_key = track_edge_key(station_prev.id,station_next.id);
                    if (reuse_rendered_track(this,rendered_edges,edge_key,station_prev.id)) continue;
                    var station_drawmaps = station_prev.drawmaps();

                    // Get the number of colors in the tracks between these stations.
                    var common_tracks = sort_by_group(shared_track_lines(station_prev.id, station_next.id));
                    var unique_groups = lines_to_groups(common_tracks).sort();

                    var first_line = N_lines[common_tracks[0]];
                    var parity = track_edge_occurrence(first_line.draw_map,this.draw_map[i-1],this.draw_map[i]).forward;

                    var unique_group_index = 0;

                    // Get index of this line within the unique groups.
                    for (var j = 0; j < unique_groups.length; j++) {
                        if (is_in_array(this.id, N_line_groups[unique_groups[j]].lines)) {
                            unique_group_index = j;
                        }
                    }

                    // Offset the line accordingly.
                    var swap_control_points = false;
                    if (unique_groups.length > 1) {
                        var c = unique_group_index - (unique_groups.length - 1)/2.0;
                        if (parity) {
                            curve_options["offset"] = c*TRACK_OFFSET;
                        } else {
                            curve_options["offset"] = c*-1*TRACK_OFFSET;
                            swap_control_points = true;
                        }
                    } else {
                        curve_options["offset"] = 0.0;
                    }


                    // Orient all shared-edge controls in this traversal's
                    // direction, then select the same physical curve for
                    // every service using that edge (including reverse visits).
                    var candidates = [{line:this, pair:this.control_points[i-1]}];
                    for (var j = 0; j < station_drawmaps.length; j++) {
                        if (station_drawmaps[j] === this.id) continue;
                        var other_line = N_lines[station_drawmaps[j]];
                        var occurrence = track_edge_occurrence(other_line.draw_map,station_prev.id,station_next.id);
                        if (!occurrence) continue;
                        var cp = other_line.control_points[occurrence.index];
                        if (cp) candidates.push({line:other_line, pair:occurrence.forward ? cp : cp.slice().reverse()});
                    }
                    var control_point_1 = shared_curve_handle(candidates,station_prev.id,0);
                    var control_point_2 = shared_curve_handle(candidates,station_next.id,1);

                    bezier_options.push('C');

                    bezier_options.push(control_point_1);
                    bezier_options.push(control_point_2);
                    bezier_options.push([get_track_point(this.draw_map[i]).marker.getLatLng().lat, get_track_point(this.draw_map[i]).marker.getLatLng().lng]);

                    // For testing control points
                    if (DEBUG_MODE) {
                        debug_layer.addLayer(L.circle([control_point_1[0], control_point_1[1]], 10, {stroke: false, color: 'blue', fillOpacity: 1.0}));
                        debug_layer.addLayer(L.circle([control_point_2[0], control_point_2[1]], 10, {stroke: false, color: 'red', fillOpacity: 1.0}));
                    }


                    var track = L.curve(bezier_options, curve_options);

                    //var track = L.polyline(latlngs, curve_options);
                    if (!HEADLESS_MODE) {
                        curve_layer.addLayer(track);
                    }
                    this.tracks.push(track);
                    this.track_reversed.push(false);
                    rendered_edges.set(edge_key,{track:track,from:station_prev.id});


                }




            }

        } else {

            for (i = 1; i < this.draw_map.length; i++) {

                var station_prev = get_track_point(this.draw_map[i-1]);
                var station_next = get_track_point(this.draw_map[i]);
                var edge_key = track_edge_key(station_prev.id,station_next.id);
                if (reuse_rendered_track(this,rendered_edges,edge_key,station_prev.id)) continue;

                // Get the number of colors in the tracks between these stations.
                var common_tracks = sort_by_group(shared_track_lines(station_prev.id, station_next.id));
                var unique_groups = lines_to_groups(common_tracks).sort();

                var first_line = N_lines[common_tracks[0]];
                var parity = track_edge_occurrence(first_line.draw_map,this.draw_map[i-1],this.draw_map[i]).forward;

                var unique_group_index = 0;

                // Get index of this line within the unique groups.
                for (var j = 0; j < unique_groups.length; j++) {
                    if (is_in_array(this.id, N_line_groups[unique_groups[j]].lines)) {
                        unique_group_index = j;
                    }
                }

                // Offset the line accordingly.
                if (unique_groups.length > 1) {
                    var c = unique_group_index - (unique_groups.length - 1)/2.0;
                    if (parity) {
                        curve_options["offset"] = c*TRACK_OFFSET;
                    } else {
                        curve_options["offset"] = c*-1*TRACK_OFFSET;
                    }
                } else {
                    curve_options["offset"] = 0.0;
                }

                var track = L.polyline([station_prev.marker.getLatLng(), station_next.marker.getLatLng()], curve_options);

                curve_layer.addLayer(track);
                this.tracks.push(track);
                this.track_reversed.push(false);
                rendered_edges.set(edge_key,{track:track,from:station_prev.id});

            }
        }

        // Reusing a reverse edge must never skip a station's marker style.
        // Refresh unique real stops independently of track rendering.
        new Set(this.draw_map).forEach(function(id){
            if(Number.isInteger(id)&&N_stations[id]&&N_stations[id].active)N_stations[id].set_marker_style();
        });

    }

}

// Ordinary track geometry: distance-aware tangent handles, in local metres
// up to a common scale. The former uniform spline used the span across BOTH
// neighbors to size each handle; a long segment could dominate a very short
// one, inducing loops, reverse progress and unrealistic S-bends.
function track_proportional_handles(previous,point,next,category) {
    var scale = Math.max(1e-6,Math.cos(point[0]*Math.PI/180));
    function vector(neighbor) {
        if (!neighbor) return null;
        var y=neighbor[0]-point[0], x=(neighbor[1]-point[1])*scale;
        var length=Math.hypot(y,x);
        return length>1e-12 ? {y:y/length,x:x/length,length:length} : null;
    }
    var before=vector(previous), after=vector(next);
    // A cubic handle can extend at most one third of the shorter adjacent
    // chord, so even a highly uneven pair cannot fold back across itself.
    var ratio=Math.max(0,Math.min(1,BEZIER_SHARPNESS))/3;
    function handle(v,reach) {
        return v ? [point[0]+v.y*reach,point[1]+v.x*reach/scale] : point.slice();
    }
    if (!before || !after) {
        return [handle(before,before?before.length*ratio:0),
            handle(after,after?after.length*ratio:0)];
    }
    // Bisect the two unit travel directions, rather than the raw chords.
    // This keeps the through tangent independent of the spacing imbalance.
    var y=after.y-before.y,x=after.x-before.x,magnitude=Math.hypot(y,x);
    // A true reversal is not an ordinary through tangent. Preserve the
    // authored visit/retraced edge rather than inventing a sideways loop.
    if (magnitude<1e-3) {
        return [handle(before,before.length*ratio),handle(after,after.length*ratio)];
    }
    var shortest=Math.min(before.length,after.length), metres=111132;
    var reach=BNSTrackStandard.handleReach(shortest*metres,magnitude/2,BEZIER_SHARPNESS,
        BNSTrackStandard.profile(category).radius)/metres;
    var tangent={y:y/magnitude,x:x/magnitude};
    return [handle({y:-tangent.y,x:-tangent.x},reach),handle(tangent,reach)];
}

// At a designated turnaround with two distinct approaches, both cubic
// handles point along their common outward bisector. This makes the lines
// approach/leave on the same side of the station instead of flowing through
// as a normal curve. Work in locally scaled coordinates to account for
// longitude compression; restrict the handle to the shorter approach.
function loop_terminal_curve_handles(line) {
    var result = new Map(), path = line.draw_map;
    for (var terminal of line.loop_path.terminals || []) {
        var neighbors = new Set();
        for (var i=0; i<path.length-1; i++) {
            if (path[i] === terminal) neighbors.add(path[i+1]);
            if (path[i+1] === terminal) neighbors.add(path[i]);
        }
        // A single retraced stem already looks like a terminal. More than
        // two approaches have no unambiguous single turnaround direction.
        if (neighbors.size !== 2) continue;
        var origin = get_track_point(terminal).marker.getLatLng();
        var lon_scale = Math.max(1e-6,Math.cos(origin.lat*Math.PI/180));
        var vectors = Array.from(neighbors,function(id) {
            var p = get_track_point(id).marker.getLatLng();
            return [p.lat-origin.lat,(p.lng-origin.lng)*lon_scale];
        });
        var lengths = vectors.map(function(v) {return Math.hypot(v[0],v[1]);});
        if (lengths.some(function(length) {return length < 1e-9;})) continue;
        var y = vectors[0][0]/lengths[0]+vectors[1][0]/lengths[1];
        var x = vectors[0][1]/lengths[0]+vectors[1][1]/lengths[1];
        var magnitude = Math.hypot(y,x);
        // Opposite approaches have no common bisector: do not invent a
        // hairpin that could run backwards along one of the segments.
        if (magnitude < 1e-3) continue;
        var reach = Math.min(lengths[0],lengths[1])*0.4/magnitude;
        result.set(terminal,[origin.lat+y*reach,origin.lng+x*reach/lon_scale]);
    }
    return result;
}

function shared_curve_handle(candidates, point, index) {
    // A marked turnaround is intentional. Otherwise a non-branching
    // circuit owns the tangent along its own edges; branches still meet at
    // the same junction. Conflicting equally ranked routes share an average.
    var preferred = candidates.filter(function(c) {
        return c.line.loop_terminal_handles && c.line.loop_terminal_handles.has(point);
    });
    if (!preferred.length) preferred = candidates.filter(function(c) {return c.line.simple_loop_geometry;});
    if (!preferred.length) preferred = candidates;
    if (preferred.length === 1) return preferred[0].pair[index];
    // Stable order makes forward/reverse curves agree even with several
    // services contributing controls to the same physical track.
    preferred.sort(function(a,b) {return a.line.id-b.line.id;});
    return preferred.reduce(function(sum,c) {
        return [sum[0]+c.pair[index][0]/preferred.length,sum[1]+c.pair[index][1]/preferred.length];
    },[0,0]);
}

class LineGroup {

    constructor(name, lines) {
        this.name = name;
        this.lines = lines;
    }

    add_line(line_id) {
        if (!is_in_array(line_id, this.lines)) {
            this.lines.push(line_id);
        }
    }

    remove_line(line_id) {
        if (is_in_array(line_id, this.lines)) {
            var line_id_index = this.lines.indexOf(line_id);
            this.lines.splice(line_id_index, 1);
        }
    }
}


function find_line_by_name(name) {

    // Loop through all lines, and return the 1st one that matches the name.
    for (var i = 0; i < N_lines.length; i++) {
        if (N_lines[i].name == name) {
            return N_lines[i];
        }
    }

    return null;
}

function find_line_by_html(html) {
    var fallback = null;
    for (var i = 0; i < N_lines.length; i++) {
        var line = N_lines[i];
        if (line.html !== html) continue;
        if (!looks_like_connector(line)) return line;
        if (!fallback) fallback = line;
    }
    return fallback;
}

function lines_to_groups(lines) {

    var groups = [];
    for (var i = 0; i < N_line_groups.length; i++) {
        var group = N_line_groups[i];
        for (var j = 0; j < lines.length; j++) {
            if (is_in_array(lines[j], group.lines) && !is_in_array(i, groups)) {
                groups.push(i);
            }
        }
    }
    return groups;
}

// A connector and its parent (or siblings) provide the strongest evidence
// of a shared corridor. Express services created from a parent use its name
// plus " Express". Legacy independent services can also share tracks.
function track_route_family(line) {
    return (line.connector_parent || line.name).replace(/ Express$/, '');
}

function shared_track_stretch(line, from, to, served, used) {
    var station = N_stations[from];
    var destination = N_stations[to];
    var best = {ids: [], source_id: null, related: false, same_mode: false};
    if (!station || !destination) return best;

    var best_priority = -1;
    var family = track_route_family(line);

    // Route ID order is stable even if a save reload reorders station membership.
    var candidate_ids = station.lines.slice().sort(function (a, b) { return a - b; });
    for (var id of candidate_ids) {
        if (id === line.id || !destination.lines.includes(id)) continue;
        var other = N_lines[id];
        if (!other || other.loop_path) continue;
        // A custom itinerary can contain several possible arcs. Do not infer
        // a corridor from its unique station list; use explicit track copying.
        var related = track_route_family(other) === family;
        var same_mode = line.category === other.category ||
            line.category === 'unassigned' || other.category === 'unassigned';
        var start = other.stations.indexOf(from);
        var end = other.stations.indexOf(to);
        if (start < 0 || end < 0 || Math.abs(end - start) <= 1) continue;
        // Keep legacy short cross-mode sharing, but do not infer a new long
        // rail path through an unrelated transit mode just because two
        // interchange stations are shared. Same-mode stretches are unlimited.
        if (!related && !same_mode && Math.abs(end - start) > 8) continue;

        var direction = end > start ? 1 : -1;
        var interior = [];
        for (var j = start + direction; j !== end; j += direction) {
            interior.push(other.stations[j]);
        }
        // Never route through another served stop out of order, a station
        // already used earlier in this drawing, or a deleted station.
        if (interior.some(function (id) {
            return served.has(id) || used.has(id) || !N_stations[id] || !N_stations[id].active;
        })) continue;

        var priority = related ? 3 : same_mode ?
            (other.color_bg.toUpperCase() === line.color_bg.toUpperCase() ? 2 : 1) : 0;
        // Preserve the first equally plausible independent corridor.
        // Only a related service may refine a chosen path with more stops:
        // a different line that shares the endpoints might use another branch.
        var next = 0;
        for (var id of interior) {
            if (id === best.ids[next]) next++;
        }
        if (priority > best_priority ||
            (priority === 3 && best_priority === 3 && interior.length > best.ids.length && next === best.ids.length)) {
            best = {ids: interior, source_id: other.id,
                related: related, same_mode: same_mode};
            best_priority = priority;
        }
    }
    return best;
}

// Independent routes can share a straight/curving corridor but can also
// share endpoints around a genuine detour. Accept extra inherited points
// only if they stay near each already-chosen anchor-to-anchor section.
// This is a geometric sanity check, not a limit on skipped stations.
function inherited_path_fits(anchors, path) {
    function projected(id, origin) {
        var location = N_stations[id].marker.getLatLng();
        return {x: (location.lng - origin.lng) * 111320 * Math.cos(origin.lat * Math.PI / 180),
            y: (location.lat - origin.lat) * 111320};
    }
    var start = 0;
    for (var i = 1; i < anchors.length; i++) {
        var end = path.indexOf(anchors[i], start + 1);
        if (end < 0) return false;
        if (end > start + 1) {
            var origin = N_stations[path[start]].marker.getLatLng();
            var destination = projected(path[end], origin);
            var length = Math.hypot(destination.x, destination.y);
            var tolerance = Math.max(100, length * 0.15);
            var previous = {x: 0, y: 0};
            var total = 0;
            for (var j = start + 1; j <= end; j++) {
                var point = projected(path[j], origin);
                var along = length ? Math.max(0, Math.min(1,
                    (point.x * destination.x + point.y * destination.y) / (length * length))) : 0;
                if (Math.hypot(point.x - along * destination.x, point.y - along * destination.y) > tolerance) return false;
                total += Math.hypot(point.x - previous.x, point.y - previous.y);
                previous = point;
            }
            if (total > length * 1.25 + 100) return false;
        }
        start = end;
    }
    return true;
}

// The initial pass chooses reference services using authored stops, just
// as before. Subsequent passes inherit those references' *drawing paths*.
// Every successful pass adds only new points, in order, so even circular
// reference relationships converge without recursing or relying on ID order.
function generate_all_draw_maps(strict_line,strict_lock) {
    N_lines.forEach(function (line) {
        alignment_remember_anchor_order(line,line.draw_map);
        line.generate_draw_map();
    });
    var base_maps = N_lines.map(function (line) { return line.draw_map; });
    var maps = base_maps;
    var changed;
    do {
        changed = false;
        var next_maps = N_lines.map(function (line) {
            var path = maps[line.id].slice();
            var reserved = new Set(path);
            line.draw_sources.forEach(function (source) {
                // Keep the legacy short cross-mode fallback as-is, without
                // propagating its geometry through additional services.
                if (!source.related && !source.same_mode) return;
                var donor = maps[source.source_id];
                var donor_start = donor.indexOf(source.from);
                var donor_end = donor.indexOf(source.to);
                var start = path.indexOf(source.from);
                var end = path.indexOf(source.to);
                if (donor_start < 0 || donor_end < 0 || start < 0 || end <= start) return;
                var candidate = donor.slice(Math.min(donor_start, donor_end), Math.max(donor_start, donor_end) + 1);
                if (donor_start > donor_end) candidate.reverse();
                var current = path.slice(start, end + 1);
                if (candidate.length <= current.length) return;
                var cursor = 0;
                var local = new Set(current);
                var unique = new Set(candidate);
                if (unique.size !== candidate.length) return;
                for (var id of candidate) {
                    if (id === current[cursor]) cursor++;
                    if (!N_stations[id] || !N_stations[id].active ||
                        (reserved.has(id) && !local.has(id))) return;
                    if (!local.has(id) && !N_stations[id].lines.some(function (route_id) {
                        var route = N_lines[route_id];
                        return route && (track_route_family(route) === track_route_family(line) ||
                            route.category === line.category || route.category === 'unassigned' ||
                            line.category === 'unassigned');
                    })) return;
                }
                // Never replace authored stops or already-selected anchors.
                if (cursor !== current.length) return;
                // Check against the original anchors, so successive passes
                // cannot gradually drift away from an independent corridor.
                var base_path = base_maps[line.id];
                var anchors = base_path.slice(base_path.indexOf(source.from), base_path.indexOf(source.to) + 1);
                if (!source.related && !inherited_path_fits(anchors, candidate)) return;
                path.splice(start, current.length, ...candidate);
                candidate.forEach(function (id) { reserved.add(id); });
                changed = true;
            });
            return path;
        });
        maps = next_maps;
    } while (changed);
    N_lines.forEach(function (line) { line.draw_map = maps[line.id]; });
    apply_manual_track_alignments(strict_line,strict_lock);
    loop_expand_wyes();
}

// Find a physical edge even when the itinerary visits its point more than
// once. Keep the first occurrence stable for shared curve offsets.
function track_edge_occurrence(path,from,to) {
    for(var i=0;i<path.length-1;i++){
        if(path[i]===from&&path[i+1]===to)return {index:i,forward:true};
        if(path[i]===to&&path[i+1]===from)return {index:i,forward:false};
    }
    return null;
}
function track_edge_key(a,b) {return JSON.stringify([a,b].sort());}
function reuse_rendered_track(line,rendered,key,from) {
    var previous=rendered.get(key);
    if(!previous)return false;
    line.tracks.push(previous.track);
    line.track_reversed.push(previous.from!==from);
    return true;
}

// Use adjacency, not just common endpoint membership, when bundling tracks.
// Lines that take a different branch between two stops do not share this edge.
function shared_track_lines(from, to) {
    return get_track_point(from).drawmaps().filter(function (id) {
        var draw_map = N_lines[id].draw_map;
        return !!track_edge_occurrence(draw_map,from,to);
    });
}

function generate_draw_map(impacted_lines) {
    // Inheritance may depend on any service, not only the edited one.
    generate_all_draw_maps();
}

function generate_route_diagram(line) {
    $('#route-diagram').empty();
    if (!line) return;
    var line_stations = loop_visit_stops(line);
    if (line.loop_path) $('#route-diagram').append($('<div>').addClass('route-diagram-entry').text(loop_is_closed(line)?'Loop service · returns to start':'Custom travel path'));
    for (var i = 0; i < line_stations.length; i++) {

        var line_transfers = [];
        var station = N_stations[line_stations[i]];
        var station_entry = '<div class="route-diagram-entry"><div class="route-diagram-name">'+encode_line_text(station.name)+'</div><div class="route-diagram-transfers">';
        for (var j = 0; j < station.lines.length; j++) {
            if (N_lines[station.lines[j]].id != line.id)
                line_transfers.push(station.lines[j]);
        }

        for (var k = 0; k < N_transfers.length; k++) {
            var transfers_exist = false;
            if (station.id == N_transfers[k].origin) {
                var transfer_station = N_transfers[k].end;
                transfers_exist = true;
            }
            if (station.id == N_transfers[k].end) {
                var transfer_station = N_transfers[k].origin;
                transfers_exist = true;
            }

            if (transfers_exist) {
                for (var m = 0; m < N_stations[transfer_station].lines.length; m++) {
                    if (!is_in_array(N_stations[transfer_station].lines[m], line_transfers))
                        line_transfers.push(N_stations[transfer_station].lines[m]);
                }
            }
        }

        var html_css_combos = [];
        for (var q = 0; q < line_transfers.length; q++) {
            var html_css_combo = route_bullet_group_key(N_lines[line_transfers[q]]);
            if (!is_in_array(html_css_combo, html_css_combos)) {
                station_entry += '<div class="subway-line-mini '+N_lines[line_transfers[q]].css+'" style="'+route_bullet_color_style(N_lines[line_transfers[q]])+'"><div class="height_fix"></div><div class="content">'+N_lines[line_transfers[q]].html+'</div></div>';
                html_css_combos.push(html_css_combo);
            }
        }

        station_entry += '</div></div>';
        $('#route-diagram').append(station_entry);
    }
}

var N_lines;
var N_line_groups;
var N_custom_line_colors;
var N_active_line;
