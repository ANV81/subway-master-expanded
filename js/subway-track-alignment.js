// Manual track alignment is geometry only. Real station IDs remain the sole
// source of service stops, demand, transfers and passenger boarding.
var N_track_points = new Map();
var track_alignment_base_maps = [];
var track_alignment_editor = {open: false, picking: null, points: [], entry: [], exit: [], preview: null};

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
    if (lock.mode === 'custom') {
        return Array.isArray(lock.waypoints) && lock.waypoints.every(valid_alignment_coordinate);
    }
    if (lock.mode !== 'follow' || !(Number.isInteger(lock.reference_id) || lock.reference_id === null) ||
        typeof lock.reference_name !== 'string') return false;
    // Older follow locks use the target anchors as reference anchors.
    if (!alignment_is_branch(lock)) {
        return lock.entry_waypoints === undefined && lock.exit_waypoints === undefined;
    }
    return Number.isInteger(lock.reference_from) && lock.reference_from >= 0 &&
        Number.isInteger(lock.reference_to) && lock.reference_to >= 0 &&
        lock.reference_from !== lock.reference_to &&
        Array.isArray(lock.entry_waypoints) && lock.entry_waypoints.every(valid_alignment_coordinate) &&
        Array.isArray(lock.exit_waypoints) && lock.exit_waypoints.every(valid_alignment_coordinate);
}

function alignment_is_branch(lock) {
    return lock.mode === 'follow' &&
        (lock.reference_from !== undefined || lock.reference_to !== undefined);
}

function alignment_reference_endpoints(lock) {
    return alignment_is_branch(lock) ? [lock.reference_from, lock.reference_to] : [lock.from, lock.to];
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

function alignment_dependency_reaches(start, target) {
    var pending = [start], visited = new Set();
    while (pending.length) {
        var line = pending.pop();
        if (line.id === target.id) return true;
        if (visited.has(line.id)) continue;
        visited.add(line.id);
        (line.track_alignments || []).forEach(function (lock) {
            if (lock.mode !== 'follow') return;
            var reference = alignment_reference(line, lock);
            if (reference) pending.push(reference);
        });
    }
    return false;
}

// Produce a replacement in target drawing order. A lock may begin or end at
// an existing pass-through station; it may not erase or reorder served stops.
function alignment_replacement(line, path, lock, reference_path) {
    var span = alignment_span(path, lock.from, lock.to);
    if (!span || !N_stations[lock.from] || !N_stations[lock.to] ||
        !N_stations[lock.from].active || !N_stations[lock.to].active) {
        return {error: 'An anchor no longer exists on the automatic route.'};
    }
    var points;
    if (lock.mode === 'follow') {
        var endpoints = alignment_reference_endpoints(lock);
        if (endpoints.some(function(id){return !N_stations[id] || !N_stations[id].active;})) {
            return {error:'A reference junction station no longer exists.'};
        }
        if (alignment_is_branch(lock) &&
            (lock.from === endpoints[0] && lock.entry_waypoints.length ||
             lock.to === endpoints[1] && lock.exit_waypoints.length)) {
            return {error:'Remove waypoints where the target and reference anchors are the same.'};
        }
        points = alignment_follow_points(lock,reference_path,function(id){return id;},virtual_track_point);
        if (!points) return {error:'Reference no longer passes both junctions.'};
        if (span.reverse) points.reverse();
    } else {
        points = [lock.from].concat(lock.waypoints.map(virtual_track_point), [lock.to]);
        if (span.reverse) points.reverse();
    }
    var served = new Set(line.stations);
    var before = span.points.filter(function (id) { return served.has(id); });
    var after = points.filter(function (id) { return served.has(id); });
    if (before.length !== after.length || before.some(function (id,i) { return id !== after[i]; })) {
        return {error:'This path would skip or reorder a served station. Split the alignment at that stop.'};
    }
    var outside = new Set(path.slice(0,span.start).concat(path.slice(span.end+1)));
    if (new Set(points).size !== points.length || points.some(function (id) {
        var p = get_track_point(id);
        return outside.has(id) || !p || !p.active;
    })) return {error:'This path repeats a point or crosses the same route out of order.'};
    return {span:span, points:points};
}

function alignment_overlaps(a,b) {
    return a.start < b.end && b.start < a.end;
}

// Resolve manually selected references after automatic inheritance, so a
// divergent custom path affects only its author and explicit followers.
// The unmodified automatic maps remain available for anchor selection.
function apply_manual_track_alignments() {
    N_track_points = new Map();
    track_alignment_base_maps = N_lines.map(function (line) { return line.draw_map.slice(); });
    var results = new Map();
    function resolve(line) {
        if (results.has(line.id)) return results.get(line.id);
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
            var reference_path = null;
            if (lock.mode === 'follow') {
                var reference = alignment_reference(line,lock);
                if (!reference) { failure('Reference route is unavailable.'); return; }
                if (alignment_dependency_reaches(reference,line)) {
                    failure('Circular route references are not allowed.'); return;
                }
                reference_path = resolve(reference);
            }
            var replacement = alignment_replacement(line,path,lock,reference_path);
            if (replacement.error) { failure(replacement.error); return; }
            path.splice(replacement.span.start,replacement.span.points.length,...replacement.points);
            occupied.push(interval);
            line.track_alignment_status.push(null);
        });
        results.set(line.id,path);
        return path;
    }
    N_lines.forEach(function (line) { resolve(line); });
    N_lines.forEach(function (line) { line.draw_map = results.get(line.id); });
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
            if (lock.mode === 'follow' && lock.reference_id === reference.id &&
                lock.reference_name === reference.name) lock.reference_id = null;
        });
    });
}

function set_track_alignment(line, lock) {
    if (!line || line.name === 'N/A' || !valid_track_alignment(lock)) return 'Choose a valid alignment.';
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
    if (lock.mode === 'follow') {
        var ref = alignment_reference(line,lock);
        if (!ref || alignment_dependency_reaches(ref,line)) {
            line.track_alignments = previous;
            return 'Choose another reference route; circular references are not allowed.';
        }
    }
    // Rebuild through the same engine used for live edits and loading. Never
    // commit a lock that fails its own validation.
    generate_all_draw_maps();
    var error = line.track_alignment_status[updated.length-1];
    if (error) {
        line.track_alignments = previous;
        generate_all_draw_maps();
        return error;
    }
    redraw_all_lines();
    return null;
}

function remove_track_alignment(line,index) {
    if (!line || !line.track_alignments || !line.track_alignments[index]) return;
    line.track_alignments.splice(index,1);
    redraw_all_lines();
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
function track_alignment_message(text) { $('#alignment-message').text(text); }
function track_alignment_clear_preview() {
    if (track_alignment_editor.preview) {
        map.removeLayer(track_alignment_editor.preview);
        track_alignment_editor.preview = null;
    }
}
function refresh_track_alignment_indicator() {
    var warnings = N_lines.reduce(function (n,line) {
        return n + (line.track_alignment_status || []).filter(Boolean).length;
    },0);
    $('#track-alignment-btn').text('Follow Existing Tracks' + (warnings ? ' (' + warnings + ' warning' + (warnings===1?'':'s') + ')' : ''));
}

function track_alignment_fill_routes() {
    var select = $('#alignment-line'), old = select.val();
    select.empty();
    N_lines.filter(function (l) { return l.name !== 'N/A' && l.stations.length >= 2; })
        .forEach(function (l) { select.append($('<option>').val(l.id).text(l.name)); });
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
function track_alignment_reset_points() {
    track_alignment_editor.points=[];
    track_alignment_editor.entry=[];
    track_alignment_editor.exit=[];
}

function track_alignment_station_ids(path) {
    return path.filter(function(id){
        return Number.isInteger(id) && N_stations[id] && N_stations[id].active;
    });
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

function track_alignment_fill_references() {
    var line=track_alignment_line(), a=$('#alignment-from').val(), b=$('#alignment-to').val(), branch=track_alignment_ui_branch();
    var select=$('#alignment-reference'), old=select.val();
    select.empty().append($('<option>').val('').text('Choose reference route'));
    if (line && a!==null && b!==null && a!=='' && b!=='' && a!==b) {
        N_lines.filter(function (l) {
            return l!==line && l.name!=='N/A' && (branch ?
                track_alignment_station_ids(l.draw_map).length>=2 :
                alignment_span(l.draw_map,Number(a),Number(b)));
        }).forEach(function (l) { select.append($('<option>').val(l.id).text(l.name)); });
    }
    if (old!==null && select.find('option[value="'+old+'"]').length) select.val(old);
    track_alignment_fill_branch_anchors(true);
}

function track_alignment_draft() {
    var from=$('#alignment-from').val(), to=$('#alignment-to').val(), mode=$('#alignment-mode').val();
    if (from===null || to===null || from==='' || to==='' || from===to) return null;
    if (mode==='custom') return {from:Number(from),to:Number(to),mode:mode,waypoints:track_alignment_editor.points.slice()};
    var reference=track_alignment_selected_reference();
    if (!reference) return null;
    var lock={from:Number(from),to:Number(to),mode:'follow',reference_id:reference.id,reference_name:reference.name};
    if(mode==='branch') {
        var a=$('#alignment-reference-from').val(),b=$('#alignment-reference-to').val();
        if(a===null || b===null || a==='' || b==='' || a===b) return null;
        lock.reference_from=Number(a);lock.reference_to=Number(b);
        lock.entry_waypoints=track_alignment_editor.entry.slice();
        lock.exit_waypoints=track_alignment_editor.exit.slice();
    }
    return lock;
}

function track_alignment_active_points() {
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
    var line=track_alignment_line(), lock=track_alignment_draft(), custom=$('#alignment-mode').val()==='custom',branch=track_alignment_ui_branch();
    $('#alignment-reference-row').toggle(!custom);
    $('#alignment-custom-row').toggle(custom);
    $('#alignment-branch-row').toggle(branch);
    $('#alignment-target-help').toggle(branch);
    if(branch) track_alignment_branch_connector_state();
    var active=track_alignment_active_points();
    $('#alignment-undo, #alignment-clear, #alignment-branch-undo, #alignment-branch-clear').prop('disabled',!active.length);
    $('#alignment-count').text(track_alignment_editor.points.length+' via point'+(track_alignment_editor.points.length===1?'':'s'));
    $('#alignment-branch-count').text('Approach: '+track_alignment_editor.entry.length+' · Exit: '+track_alignment_editor.exit.length);
    $('#alignment-apply').prop('disabled',!line || !lock);
    if (!line || !lock) return;
    var base=track_alignment_base_maps[line.id] || line.draw_map, span=alignment_span(base,lock.from,lock.to);
    if (!span) return;
    var points,waypoints=[],junctions=[];
    function coordinate(id) {var p=get_track_point(id);return p && p.active ? p.marker.getLatLng() : null;}
    function via(p) {return L.latLng(p.lat,p.lng);}
    if (custom) {
        points=[coordinate(lock.from)].concat(lock.waypoints.map(via),[coordinate(lock.to)]);
        waypoints=lock.waypoints;
    } else {
        var reference=alignment_reference(line,lock);
        points=alignment_follow_points(lock,reference && reference.draw_map,coordinate,via);
        if(branch) {
            junctions=alignment_reference_endpoints(lock).map(coordinate);
            waypoints=lock.entry_waypoints.concat(lock.exit_waypoints);
        }
    }
    if(!points || points.some(function(p){return !p;})) return;
    var layer=L.layerGroup();
    layer.addLayer(L.polyline(points,{color:'#FFFFFF',weight:8,opacity:.9,clickable:false}));
    layer.addLayer(L.polyline(points,{color:line.color_bg,weight:5,dashArray:'7,5',clickable:false}));
    waypoints.forEach(function (p) {
        layer.addLayer(L.circleMarker([p.lat,p.lng],{radius:4,color:'#FFFFFF',weight:2,fillColor:line.color_bg,fillOpacity:1,clickable:false}));
    });
    junctions.filter(Boolean).forEach(function(p){
        layer.addLayer(L.circleMarker(p,{radius:9,color:'#00D4FF',weight:3,fill:false,clickable:false}));
    });
    layer.addTo(map);
    track_alignment_editor.preview=layer;
}

function track_alignment_list() {
    var line=track_alignment_line(), list=$('#alignment-list').empty();
    (line && line.track_alignments || []).forEach(function (lock,i) {
        var text=alignment_anchor_name(lock.from)+' → '+alignment_anchor_name(lock.to)+' · '+
            (lock.mode==='custom'?'Custom path ('+lock.waypoints.length+' via)':lock.reference_name);
        if(alignment_is_branch(lock)) text+=' ('+alignment_anchor_name(lock.reference_from)+' → '+alignment_anchor_name(lock.reference_to)+')';
        var row=$('<div class="alignment-saved-row">').append($('<span>').text(text));
        if (line.track_alignment_status && line.track_alignment_status[i]) {
            row.append($('<small class="alignment-warning">').text(line.track_alignment_status[i]));
        }
        row.append($('<button type="button">').text('Edit').on('click',function () {
            $('#alignment-from').val(String(lock.from));
            $('#alignment-to').val(String(lock.to));
            $('#alignment-mode').val(alignment_is_branch(lock)?'branch':lock.mode);
            track_alignment_reset_points();
            track_alignment_fill_references();
            if (lock.mode==='follow') {
                $('#alignment-reference').val(String(lock.reference_id));
                track_alignment_fill_branch_anchors(false);
                if(alignment_is_branch(lock)) {
                    $('#alignment-reference-from').val(String(lock.reference_from));
                    $('#alignment-reference-to').val(String(lock.reference_to));
                    track_alignment_editor.entry=lock.entry_waypoints.slice();
                    track_alignment_editor.exit=lock.exit_waypoints.slice();
                }
            }
            if(lock.mode==='custom') track_alignment_editor.points=lock.waypoints.slice();
            track_alignment_editor.picking=null;
            track_alignment_preview();
            track_alignment_message('Edit the saved section, then apply to replace it.');
        }));
        row.append($('<button type="button">').text('Remove').on('click',function () {
            track_alignment_clear_preview(); remove_track_alignment(line,i);
            track_alignment_list(); track_alignment_fill_references(); track_alignment_preview();
            track_alignment_message('Automatic alignment restored for that section.');
        }));
        list.append(row);
    });
    if (!list.children().length) list.append($('<small>').text('No manual alignments for this route.'));
}

function open_track_alignment_panel() {
    if (!can_start_game() || !N_game_started) return;
    trip_trace_close(); close_express_panel(); close_edit_line_panel(); close_connector_panel(); close_delete_line_panel();
    $('#custom-line-options').hide(); N_custom_line_shown=false;
    N_transfer_state=0; N_transfer_origin=N_transfer_end=-1; map.closePopup();
    track_alignment_editor.open=true; track_alignment_editor.picking=null; track_alignment_reset_points();
    $('#track-alignment-panel').show(); $('#track-alignment-btn').attr('aria-expanded','true');
    track_alignment_fill_routes(); track_alignment_fill_anchors(); track_alignment_fill_references();
    track_alignment_list(); track_alignment_preview(); track_alignment_message('Select two anchors, then choose a reference or draw a custom path.');
}

function close_track_alignment_panel() {
    track_alignment_editor.open=false; track_alignment_editor.picking=null; track_alignment_reset_points();
    track_alignment_clear_preview();
    $('#track-alignment-panel').hide(); $('#track-alignment-btn').attr('aria-expanded','false');
}

function track_alignment_pick_station(id) {
    if (!track_alignment_is_open()) return false;
    if (track_alignment_editor.picking) {
        var select=$('#alignment-'+track_alignment_editor.picking);
        if (select.find('option[value="'+id+'"]').length) {
            select.val(String(id)).trigger('change');
            track_alignment_message('Anchor selected.'); track_alignment_editor.picking=null;
        } else track_alignment_message(track_alignment_editor.picking.indexOf('reference-')===0?'Choose a station on the selected reference route.':'Choose a station on the selected service.');
    } else track_alignment_message('Use Pick on map to select an anchor, or click empty map space to add a via point.');
    return true;
}

function track_alignment_map_click(e) {
    if (!track_alignment_is_open()) return false;
    if (track_alignment_editor.picking) {
        track_alignment_message('Click an existing station marker to select the anchor.');
    } else if ($('#alignment-mode').val()==='custom' && track_alignment_draft()) {
        track_alignment_editor.points.push({lat:Number(e.latlng.lat.toFixed(7)),lng:Number(e.latlng.lng.toFixed(7))});
        track_alignment_preview();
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
        e.preventDefault(); track_alignment_is_open()?close_track_alignment_panel():open_track_alignment_panel();
    });
    $('#alignment-close').on('click',close_track_alignment_panel);
    $('#track-alignment-panel').on('keydown',function(e) {if(e.key==='Escape'){e.stopPropagation();close_track_alignment_panel();}});
    $('#alignment-line').on('change',function () {
        track_alignment_reset_points(); track_alignment_editor.picking=null;
        track_alignment_fill_anchors(); track_alignment_fill_references(); track_alignment_list(); track_alignment_preview();
    });
    $('#alignment-from,#alignment-to').on('change',function () {
        track_alignment_reset_points(); track_alignment_fill_references(); track_alignment_preview();
    });
    $('#alignment-mode').on('change',function () {
        track_alignment_reset_points(); track_alignment_editor.picking=null;
        track_alignment_fill_references(); track_alignment_preview();
        track_alignment_message($(this).val()==='custom'?'Click empty map space in travel order from start to end.':
            track_alignment_ui_branch()?'Choose the reference route and its join and leave stations. They do not become service stops.':
            'Choose a reference route that passes both anchors.');
    });
    $('#alignment-reference').on('change',function(){
        track_alignment_reset_points();track_alignment_fill_branch_anchors(false);track_alignment_preview();
    });
    $('#alignment-reference-from,#alignment-reference-to').on('change',function(){
        // Points drawn for the other connector remain intact.
        if(this.id.endsWith('from')) track_alignment_editor.entry=[];
        else track_alignment_editor.exit=[];
        track_alignment_preview();
    });
    $('#alignment-branch-side').on('change',track_alignment_preview);
    $('#alignment-pick-from,#alignment-pick-to,#alignment-pick-reference-from,#alignment-pick-reference-to').on('click',function () {
        track_alignment_editor.picking=this.id.replace('alignment-pick-','');
        track_alignment_message('Click the desired station on the map.');
    });
    $('#alignment-undo,#alignment-branch-undo').on('click',function () {track_alignment_active_points().pop();track_alignment_preview();});
    $('#alignment-clear,#alignment-branch-clear').on('click',function () {track_alignment_active_points().length=0;track_alignment_preview();});
    $('#alignment-apply').on('click',function () {
        var line=track_alignment_line(),lock=track_alignment_draft();
        if(!lock)return;
        var error=set_track_alignment(line,lock);
        if(error){track_alignment_message(error);return;}
        track_alignment_clear_preview();track_alignment_reset_points();track_alignment_editor.picking=null;
        track_alignment_fill_references();track_alignment_list();track_alignment_message('Alignment saved. Service stops unchanged.');
        $('#alignment-apply, #alignment-undo, #alignment-clear, #alignment-branch-undo, #alignment-branch-clear').prop('disabled',true);
        $('#alignment-count').text('0 via points');
        $('#alignment-branch-count').text('Approach: 0 · Exit: 0');
    });
});
