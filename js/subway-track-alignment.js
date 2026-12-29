// Manual track alignment is geometry only. Real station IDs remain the sole
// source of service stops, demand, transfers and passenger boarding.
var N_track_points = new Map();
var track_alignment_base_maps = [];
var track_alignment_editor = {open: false, picking: null, points: [], preview: null};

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
    return lock.mode === 'follow' && (Number.isInteger(lock.reference_id) || lock.reference_id === null) &&
        typeof lock.reference_name === 'string';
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
        var ref_span = reference_path && alignment_span(reference_path, lock.from, lock.to);
        if (!ref_span) return {error:'Reference no longer passes both anchors.'};
        points = ref_span.points.slice();
        if (ref_span.reverse !== span.reverse) points.reverse();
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

function track_alignment_fill_references() {
    var line=track_alignment_line(), a=$('#alignment-from').val(), b=$('#alignment-to').val();
    var select=$('#alignment-reference'), old=select.val();
    select.empty().append($('<option>').val('').text('Choose reference route'));
    if (line && a!=='' && b!=='' && a!==b) {
        N_lines.filter(function (l) {
            return l!==line && l.name!=='N/A' && alignment_span(l.draw_map,Number(a),Number(b));
        }).forEach(function (l) { select.append($('<option>').val(l.id).text(l.name)); });
    }
    if (old!==null && select.find('option[value="'+old+'"]').length) select.val(old);
}

function track_alignment_draft() {
    var from=$('#alignment-from').val(), to=$('#alignment-to').val(), mode=$('#alignment-mode').val();
    if (from===null || to===null || from==='' || to==='' || from===to) return null;
    if (mode==='custom') return {from:Number(from),to:Number(to),mode:mode,waypoints:track_alignment_editor.points.slice()};
    var reference=$('#alignment-reference').val();
    if (reference===null || reference==='' || !N_lines[Number(reference)]) return null;
    return {from:Number(from),to:Number(to),mode:'follow',reference_id:Number(reference),reference_name:N_lines[Number(reference)].name};
}

function track_alignment_preview() {
    track_alignment_clear_preview();
    var line=track_alignment_line(), lock=track_alignment_draft(), custom=$('#alignment-mode').val()==='custom';
    $('#alignment-undo, #alignment-clear').prop('disabled',!track_alignment_editor.points.length);
    $('#alignment-count').text(track_alignment_editor.points.length+' via point'+(track_alignment_editor.points.length===1?'':'s'));
    $('#alignment-reference-row').toggle(!custom);
    $('#alignment-custom-row').toggle(custom);
    $('#alignment-apply').prop('disabled',!line || !lock);
    if (!line || !lock) return;
    var base=track_alignment_base_maps[line.id] || line.draw_map, span=alignment_span(base,lock.from,lock.to);
    if (!span) return;
    var points;
    if (custom) {
        points=[N_stations[lock.from].marker.getLatLng()].concat(lock.waypoints.map(function (p) {return L.latLng(p.lat,p.lng);}),[N_stations[lock.to].marker.getLatLng()]);
    } else {
        var reference=alignment_reference(line,lock), ref_span=reference && alignment_span(reference.draw_map,lock.from,lock.to);
        if (!ref_span) return;
        points=ref_span.points.map(function (id) {return get_track_point(id).marker.getLatLng();});
    }
    var layer=L.layerGroup();
    layer.addLayer(L.polyline(points,{color:'#FFFFFF',weight:8,opacity:.9,clickable:false}));
    layer.addLayer(L.polyline(points,{color:line.color_bg,weight:5,dashArray:'7,5',clickable:false}));
    if(custom) lock.waypoints.forEach(function (p) {
        layer.addLayer(L.circleMarker([p.lat,p.lng],{radius:4,color:'#FFFFFF',weight:2,fillColor:line.color_bg,fillOpacity:1,clickable:false}));
    });
    layer.addTo(map);
    track_alignment_editor.preview=layer;
}

function track_alignment_list() {
    var line=track_alignment_line(), list=$('#alignment-list').empty();
    (line && line.track_alignments || []).forEach(function (lock,i) {
        var text=alignment_anchor_name(lock.from)+' → '+alignment_anchor_name(lock.to)+' · '+
            (lock.mode==='custom'?'Custom path ('+lock.waypoints.length+' via)':lock.reference_name);
        var row=$('<div class="alignment-saved-row">').append($('<span>').text(text));
        if (line.track_alignment_status && line.track_alignment_status[i]) {
            row.append($('<small class="alignment-warning">').text(line.track_alignment_status[i]));
        }
        row.append($('<button type="button">').text('Edit').on('click',function () {
            $('#alignment-from').val(String(lock.from));
            $('#alignment-to').val(String(lock.to));
            $('#alignment-mode').val(lock.mode);
            track_alignment_fill_references();
            if (lock.mode==='follow') $('#alignment-reference').val(String(lock.reference_id));
            track_alignment_editor.points=lock.mode==='custom' ? lock.waypoints.map(function(p){return {lat:p.lat,lng:p.lng};}) : [];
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
    track_alignment_editor.open=true; track_alignment_editor.picking=null; track_alignment_editor.points=[];
    $('#track-alignment-panel').show(); $('#track-alignment-btn').attr('aria-expanded','true');
    track_alignment_fill_routes(); track_alignment_fill_anchors(); track_alignment_fill_references();
    track_alignment_list(); track_alignment_preview(); track_alignment_message('Select two anchors, then choose a reference or draw a custom path.');
}

function close_track_alignment_panel() {
    track_alignment_editor.open=false; track_alignment_editor.picking=null; track_alignment_editor.points=[];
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
        } else track_alignment_message('Choose a station on the selected route.');
    } else track_alignment_message('Use Pick on map to select an anchor, or click empty map space to add a custom via point.');
    return true;
}

function track_alignment_map_click(e) {
    if (!track_alignment_is_open()) return false;
    if (track_alignment_editor.picking) {
        track_alignment_message('Click an existing station marker to select the anchor.');
    } else if ($('#alignment-mode').val()==='custom' && track_alignment_draft()) {
        track_alignment_editor.points.push({lat:Number(e.latlng.lat.toFixed(7)),lng:Number(e.latlng.lng.toFixed(7))});
        track_alignment_preview();
    } else track_alignment_message('Choose both anchors and Custom path before adding via points.');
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
        track_alignment_editor.points=[]; track_alignment_editor.picking=null;
        track_alignment_fill_anchors(); track_alignment_fill_references(); track_alignment_list(); track_alignment_preview();
    });
    $('#alignment-from,#alignment-to').on('change',function () {
        track_alignment_editor.points=[]; track_alignment_fill_references(); track_alignment_preview();
    });
    $('#alignment-mode').on('change',function () {
        track_alignment_editor.points=[]; track_alignment_editor.picking=null; track_alignment_preview();
        track_alignment_message($(this).val()==='custom'?'Click empty map space in travel order from start to end.':'Choose a reference route that passes both anchors.');
    });
    $('#alignment-reference').on('change',track_alignment_preview);
    $('#alignment-pick-from,#alignment-pick-to').on('click',function () {
        track_alignment_editor.picking=this.id.endsWith('from')?'from':'to';
        track_alignment_message('Click the desired station on the map.');
    });
    $('#alignment-undo').on('click',function () {track_alignment_editor.points.pop();track_alignment_preview();});
    $('#alignment-clear').on('click',function () {track_alignment_editor.points=[];track_alignment_preview();});
    $('#alignment-apply').on('click',function () {
        var line=track_alignment_line(),lock=track_alignment_draft();
        if(!lock)return;
        var error=set_track_alignment(line,lock);
        if(error){track_alignment_message(error);return;}
        track_alignment_clear_preview();track_alignment_editor.points=[];track_alignment_editor.picking=null;
        track_alignment_fill_references();track_alignment_list();track_alignment_message('Alignment saved. Service stops unchanged.');
        $('#alignment-apply, #alignment-undo, #alignment-clear').prop('disabled',true);
        $('#alignment-count').text('0 via points');
    });
});
