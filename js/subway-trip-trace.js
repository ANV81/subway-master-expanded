// Trip traces are a temporary view of the current game, never part of a save.
// Use served stations for routing. A draw_map may also include express pass-through
// stations, which provide geometry but must not become boarding/transfer points.
var trip_trace = {
    open: false, follow: true, speed: 1, route: null, parts: [], marker: null, markerLine: null, endpoints: [],
    frame: null, elapsed: 0, duration: 0, projectedLength: 0, previousTime: null, refreshTimer: null,
    dwellStops: [], nextDwell: 0, dwell: null, dwellRemaining: 0, repeat: false
};

// Maintain the original compressed timing in overview, but keep the amount
// of scenery passing the camera comfortable when the map is zoomed in.
var TRIP_TRACE_REFERENCE_ZOOM = 13;
var TRIP_TRACE_MAX_PIXELS_PER_SECOND = 120;
var TRIP_TRACE_DWELL_MS = 1000;

function trip_trace_station(id) {
    var station = N_stations[id];
    return station && station.active ? station : null;
}

function trip_trace_distance(from, to) {
    return get_track_point(from).marker.getLatLng().distanceTo(
        get_track_point(to).marker.getLatLng());
}

function trip_trace_reverse_parts(parts) {
    return parts.slice().reverse().map(function (part) {
        return {track: part.track, from: part.to, to: part.from, reverse: !part.reverse, length: part.length};
    });
}

// The forward edges are shared by journey planning and full-service runs.
// The latter uses this exact sequence, never the shortest-path solver.
function trip_trace_line_edges(line) {
    var edges = [];
    if (!line || line.name === 'N/A') return edges;
    var previous = -1, authored_previous = -1, authored_path = line.unexpanded_draw_map;
    loop_visit_stops(line).forEach(function (id) {
        if (!trip_trace_station(id)) { previous = -1; authored_previous = -1; return; }
        var index = line.draw_map.indexOf(id, previous + 1);
        var authored_index = authored_path ? authored_path.indexOf(id,authored_previous+1) : -1;
        if (index === -1) { previous = -1; authored_previous = -1; return; }
        if (previous !== -1) {
            var parts = [];
            for (var i = previous; i < index; i++) {
                var from = line.draw_map[i], to = line.draw_map[i + 1], track = line.tracks[i];
                if (!track || !get_track_point(from) || !get_track_point(to) || !get_track_point(from).active || !get_track_point(to).active) { parts = []; break; }
                parts.push({track: track, from: from, to: to, reverse: !!line.track_reversed[i], length: trip_trace_distance(from, to)});
            }
            if (parts.length && (line.loop_path || line.draw_map[previous] !== id)) {
                var distance = parts.reduce(function (sum, part) { return sum + part.length; }, 0);
                // A generated wye is visual only: keep the original
                // station-to-station distance for Dijkstra. Animation
                // still follows each new geometric part and its length.
                if (authored_path && authored_previous !== -1 && authored_index > authored_previous) {
                    distance = 0;
                    for (var j=authored_previous;j<authored_index;j++) {
                        distance += trip_trace_distance(authored_path[j],authored_path[j+1]);
                    }
                }
                edges.push({from: line.draw_map[previous], to: id, line: line, parts: parts,distance:distance});
            }
        }
        previous = index;
        authored_previous = authored_index;
    });
    return edges;
}

function trip_trace_reverse_edge(edge) {
    return {from: edge.to, to: edge.from, line: edge.line, parts: trip_trace_reverse_parts(edge.parts), distance: edge.distance};
}

function trip_trace_service_route(line, reverse, start) {
    if (!line || line.name === 'N/A' || line.stations.length < 2 || !loop_allows(line,reverse)) return null;
    var edges = trip_trace_line_edges(line), visits = loop_visit_stops(line);
    // Reject partial/broken paths instead of jumping across missing track.
    if (edges.length !== visits.length - 1 || !edges.every(function (edge, i) {
        return edge.from === visits[i] && edge.to === visits[i + 1];
    })) return null;
    if(reverse) edges=edges.reverse().map(trip_trace_reverse_edge);
    if(loop_is_closed(line)&&start!==undefined){
        var at=edges.findIndex(function(edge){return edge.from===start;});
        if(at>=0)edges=edges.slice(at).concat(edges.slice(0,at));
    }
    return edges;
}

function trip_trace_graph() {
    var graph = new Map();
    function add(edge) {
        if (!graph.has(edge.from)) graph.set(edge.from, []);
        graph.get(edge.from).push(edge);
    }
    function connect(edge) {
        add(edge);
        add(trip_trace_reverse_edge(edge));
    }
    N_lines.forEach(function (line) {
        trip_trace_line_edges(line).forEach(function(edge){
            if(loop_allows(line,false))add(edge);
            if(loop_allows(line,true))add(trip_trace_reverse_edge(edge));
        });
    });
    N_transfers.forEach(function (transfer) {
        var from = Number(transfer.origin), to = Number(transfer.end);
        if (from === to || !trip_trace_station(from) || !trip_trace_station(to) || !transfer.track) return;
        var distance = trip_trace_distance(from, to);
        connect({from: from, to: to, line: null, distance: distance, parts: [{
            track: transfer.track, from: from, to: to, reverse: false, length: distance
        }]});
    });
    return graph;
}

// Dijkstra over (station, last line), so changing lines has a cost only when
// necessary. Cost is distance with a transfer/walking penalty, not a live ETA.
function find_trip_trace_route(origin, destination) {
    if (!trip_trace_station(origin) || !trip_trace_station(destination) || origin === destination) return null;
    var graph = trip_trace_graph();
    var initial = {station: origin, line: null, cost: 0, previous: null, edge: null};
    var queue = [initial], best = new Map();
    function key(station, line) { return station + ':' + (line ? line.id : 'walk'); }
    best.set(key(origin, null), 0);
    while (queue.length) {
        var min = 0;
        for (var i = 1; i < queue.length; i++) if (queue[i].cost < queue[min].cost) min = i;
        var current = queue.splice(min, 1)[0];
        if (current.cost !== best.get(key(current.station, current.line))) continue;
        if (current.station === destination) {
            var edges = [];
            while (current.edge) { edges.push(current.edge); current = current.previous; }
            return edges.reverse();
        }
        (graph.get(current.station) || []).forEach(function (edge) {
            var cost = current.cost + Math.max(1, edge.distance);
            if (!edge.line) cost += edge.distance * 3 + 750;
            else if (current.line && current.line !== edge.line) cost += 750;
            var nextKey = key(edge.to, edge.line);
            if (best.has(nextKey) && best.get(nextKey) <= cost) return;
            best.set(nextKey, cost);
            queue.push({station: edge.to, line: edge.line, cost: cost, previous: current, edge: edge});
        });
    }
    return null;
}

// Interpolate in the Leaflet layer's pixel space, where the existing Curve plugin
// renders the cubic including its multi-line offset. Read the current projection
// every frame so panning and zooming do not detach the dot from the track.
function trip_trace_position(part, fraction) {
    var t = part.reverse ? 1 - fraction : fraction;
    var track = part.track, p = track._points;
    if (p && p.length === 6 && p[0] === 'M' && p[2] === 'C') {
        var a = 1 - t;
        var point = L.point(
            a*a*a*p[1].x + 3*a*a*t*p[3].x + 3*a*t*t*p[4].x + t*t*t*p[5].x,
            a*a*a*p[1].y + 3*a*a*t*p[3].y + 3*a*t*t*p[4].y + t*t*t*p[5].y
        );
        return map.layerPointToLatLng(point);
    }
    // Straight tracks and explicitly drawn pedestrian transfers.
    var from = get_track_point(part.from).marker.getLatLng();
    var to = get_track_point(part.to).marker.getLatLng();
    var start = map.latLngToLayerPoint(from), end = map.latLngToLayerPoint(to);
    return map.layerPointToLatLng(L.point(
        start.x + (end.x - start.x) * fraction,
        start.y + (end.y - start.y) * fraction
    ));
}

function trip_trace_is_open() { return trip_trace.open; }

function trip_trace_cancel_frame() {
    if (trip_trace.frame !== null) window.cancelAnimationFrame(trip_trace.frame);
    trip_trace.frame = null;
    trip_trace.previousTime = null;
}

function trip_trace_reset_dwells() {
    trip_trace.nextDwell = 0;
    trip_trace.dwell = null;
    trip_trace.dwellRemaining = 0;
}

function trip_trace_clear_result() {
    trip_trace_cancel_frame();
    trip_trace.endpoints.forEach(function (marker) { map.removeLayer(marker); });
    trip_trace.endpoints = [];
    if (trip_trace.marker) map.removeLayer(trip_trace.marker);
    trip_trace.marker = null;
    trip_trace.markerLine = null;
    trip_trace.route = null;
    trip_trace.parts = [];
    trip_trace.elapsed = 0;
    trip_trace.projectedLength = 0;
    trip_trace.dwellStops = [];
    trip_trace.repeat = false;
    trip_trace_reset_dwells();
    $('#trip-trace-summary').empty();
    $('#trip-trace-play, #trip-trace-replay').prop('disabled', true);
    $('#trip-trace-play').text('Pause');
    $('#trip-trace-progress').val(0);
}

function trip_trace_status(message) {
    var status = $('#trip-trace-status');
    // Avoid announcing the same status on every animation frame.
    if (status.text() !== message) status.text(message);
}

function trip_trace_service_mode() {
    return $('#trip-trace-mode').val() === 'service';
}

function trip_trace_selected_service() {
    var id = $('#trip-trace-service').val();
    return id ? find_line_by_id(id) : null;
}

function trip_trace_update_reverse() {
    var from = $('#trip-trace-from').val(), to = $('#trip-trace-to').val();
    var serviceMode = trip_trace_service_mode();
    var line=trip_trace_selected_service();
    $('#trip-trace-reverse').prop('disabled', serviceMode ? !line || !loop_allows(line,false) || !loop_allows(line,true) : !from || !to || from === to);
    $('#trip-trace-run').prop('disabled', serviceMode ? !trip_trace_selected_service() : $('#trip-trace-from option').length < 3);
    drive3d_departures(false);
    drive3d_update_button();
}

function trip_trace_refresh_directions(reset) {
    var select = $('#trip-trace-direction'), previous = select.val(), line = trip_trace_selected_service();
    var start=$('#trip-trace-loop-start'), oldStart=start.val(), closed=loop_is_closed(line);
    $('#trip-trace-loop-fields').prop('hidden',!closed);
    start.empty();
    select.empty().prop('disabled', !line);
    if (!line) return;
    var visits=loop_visit_stops(line);
    var first = trip_trace_station(visits[0]).name;
    var last = trip_trace_station(visits[visits.length - 1]).name;
    if(closed){
        [...new Set(visits)].forEach(function(id){
            start.append($('<option>').val(id).text(trip_trace_station(id).name));
        });
        if(!reset&&start.find('option[value="'+oldStart+'"]').length)start.val(oldStart);
        if(reset)$('#trip-trace-loop-repeat').val('once');
    }
    if (first === last && !closed) {
        first += ' (first terminal)';
        last += ' (last terminal)';
    }
    if(loop_allows(line,false))select.append($('<option>').val('forward').text(closed?'Forward around loop':'To '+last));
    if(loop_allows(line,true))select.append($('<option>').val('reverse').text(closed?'Reverse around loop':'To '+first));
    select.val(!reset&&select.find('option[value="'+previous+'"]').length?previous:select.find('option').first().val());
}

function trip_trace_refresh_services() {
    var select = $('#trip-trace-service'), previous = select.val();
    var lines = $('<optgroup>').attr('label', 'Lines');
    var connectors = $('<optgroup>').attr('label', 'Connectors');
    select.empty().append($('<option>').val('').text('Choose a service'));
    N_lines.forEach(function (line) {
        if (!trip_trace_service_route(line, false) && !trip_trace_service_route(line,true)) return;
        var group = looks_like_connector(line) ? connectors : lines;
        group.append($('<option>').val(line.id).text(line.name + ' · ' + route_category_label(line)));
    });
    if (lines.children().length) select.append(lines);
    if (connectors.children().length) select.append(connectors);
    if (previous && select.find('option').filter(function () { return this.value === previous; }).length) select.val(previous);
    else select.val('');
    trip_trace_refresh_directions(false);
    trip_trace_update_reverse();
}

function trip_trace_prompt() {
    if (trip_trace_service_mode()) {
        if ($('#trip-trace-service option').length < 2) return 'Build a line or connector with at least two connected stations.';
        return 'Choose a line or connector and direction.';
    }
    if ($('#trip-trace-from option').length < 3) return 'Build at least two stations before tracing a trip.';
    return 'Choose two stations, or click them on the map.';
}

function trip_trace_reverse() {
    if (!trip_trace.open || !can_start_game()) return;
    if (trip_trace_service_mode()) {
        var line=trip_trace_selected_service();
        if (!line || !loop_allows(line,false) || !loop_allows(line,true)) return;
        var direction = $('#trip-trace-direction');
        direction.val(direction.val() === 'reverse' ? 'forward' : 'reverse');
    } else {
        var from = $('#trip-trace-from'), to = $('#trip-trace-to');
        var origin = from.val(), destination = to.val();
        if (!origin || !destination || origin === destination) return;
        from.val(destination);
        to.val(origin);
    }
    trip_trace_update_reverse();
    // Rebuild the selected trip/whole service in the opposite direction,
    // keeping the current zoom even when camera follow has been released.
    trip_trace_run(true);
}

function trip_trace_refresh_stations() {
    var stations = N_stations.filter(function (s) { return s && s.active && s.lines.length; });
    stations.sort(function (a, b) { return a.name.localeCompare(b.name) || a.id - b.id; });
    var labels = new Map();
    function stationLabel(station) {
        var lines = station.lines.map(function (id) { return N_lines[id].name; }).join(', ');
        var borough = station.borough && station.borough !== 'None' ? ' · ' + station.borough : '';
        return station.name + borough + ' (' + lines + ')';
    }
    stations.forEach(function (station) {
        var label = stationLabel(station);
        labels.set(label, (labels.get(label) || 0) + 1);
    });
    var options = stations.map(function (station) {
        var label = stationLabel(station);
        // Only show the internal ID where a duplicate would otherwise be ambiguous.
        if (labels.get(label) > 1) label += ' #' + station.id;
        return $('<option>').val(station.id).text(label);
    });
    $('#trip-trace-from, #trip-trace-to').each(function () {
        var select = $(this), previous = select.val();
        select.empty().append($('<option>').val('').text('Choose a station'));
        options.forEach(function (option) { select.append(option.clone()); });
        if (stations.some(function (s) { return String(s.id) === previous; })) select.val(previous);
    });
    trip_trace_update_reverse();
}

function trip_trace_clear() {
    trip_trace_clear_result();
    $('#trip-trace-from, #trip-trace-to, #trip-trace-service').val('');
    trip_trace_refresh_directions(true);
    trip_trace_update_reverse();
    trip_trace_status(trip_trace_prompt());
}

function trip_trace_open() {
    if (!can_start_game() || !N_game_started) return;
    loop_close();
    close_track_alignment_panel();
    trip_trace.open = true;
    cancel_pending_transfer();
    map.closePopup();
    map_build_block_until=0;
    $('#trip-trace-panel').prop('hidden', false);
    $('#trip-trace-toggle').attr('aria-expanded', 'true');
    trip_trace_refresh_stations();
    trip_trace_refresh_services();
    trip_trace_clear();
}

function trip_trace_close() {
    drive3d_terrain_close();
    drive3d_close(false);
    trip_trace_clear();
    trip_trace.open = false;
    if (trip_trace.refreshTimer !== null) clearTimeout(trip_trace.refreshTimer);
    trip_trace.refreshTimer = null;
    $('#trip-trace-panel').prop('hidden', true);
    $('#trip-trace-toggle').attr('aria-expanded', 'false');
}

function trip_trace_network_changed() {
    drive3d_close(false);
    if (!trip_trace.open) return;
    if (trip_trace.route) trip_trace_clear_result();
    trip_trace_status('Network changed. Select a route and trace again.');
    // Many tracks may redraw during the same edit. Refresh only once, after
    // station membership has been updated.
    if (trip_trace.refreshTimer === null) trip_trace.refreshTimer = setTimeout(function () {
        trip_trace.refreshTimer = null;
        if (trip_trace.open) {
            trip_trace_refresh_stations();
            trip_trace_refresh_services();
            if ((trip_trace_service_mode() && !trip_trace_selected_service()) ||
                (!trip_trace_service_mode() && $('#trip-trace-from option').length < 3)) trip_trace_status(trip_trace_prompt());
        }
    }, 0);
}

function trip_trace_pick_station(id) {
    if (!trip_trace.open) return false;
    // In service mode the line determines the terminals, not map clicks.
    if (trip_trace_service_mode()) return true;
    var station = trip_trace_station(id);
    if (!station || !station.lines.length) return true;
    var from = $('#trip-trace-from'), to = $('#trip-trace-to');
    trip_trace_clear_result();
    if (!from.val() || to.val()) {
        from.val(String(id)); to.val('');
        trip_trace_status('Now choose the destination station.');
    } else {
        to.val(String(id));
        trip_trace_status('Ready to trace. Select Trace route.');
    }
    trip_trace_update_reverse();
    return true;
}

function trip_trace_summary(route) {
    var legs = [];
    route.forEach(function (edge) {
        var previous = legs[legs.length - 1];
        if (edge.line && previous && previous.line === edge.line) {
            previous.to = edge.to; previous.stops++;
        } else {
            legs.push({line: edge.line, from: edge.from, to: edge.to, stops: edge.line ? 1 : 0});
        }
    });
    var list = $('#trip-trace-summary').empty();
    legs.forEach(function (leg) {
        var item = $('<li>');
        var label = leg.line ? leg.line.name : 'Walk transfer';
        $('<strong>').text(label).appendTo(item);
        $('<span>').text(trip_trace_station(leg.from).name + ' → ' + trip_trace_station(leg.to).name +
            (leg.line ? ' (' + leg.stops + (leg.stops === 1 ? ' stop)' : ' stops)') : '')).appendTo(item);
        list.append(item);
    });
}

// Use the actual service assigned to this routing segment, not a station's
// list of lines (which can include local and express trains sharing tracks).
function trip_trace_bullet_icon(line) {
    var bullet = document.createElement('span');
    bullet.className = 'trip-trace-bullet';
    var label = 'XFER';
    if (line) {
        // Existing airport bullets use a numeric HTML entity. Decode labels
        // in an inert textarea and render as text, never as saved-game HTML.
        var decoder = document.createElement('textarea');
        decoder.innerHTML = String(line.html || line.name);
        label = decoder.value || String(line.name);
        bullet.style.backgroundColor = is_css_color(line.color_bg) ? line.color_bg : '#17212b';
        bullet.style.color = is_css_color(line.color_text) ? line.color_text : '#FFFFFF';
    } else {
        bullet.classList.add('trip-trace-bullet-walk');
    }
    if (line && is_diamond_bullet(line.css)) {
        bullet.classList.add('trip-trace-bullet-diamond');
    } else if (Array.from(label).length > 2 || (line && /(?:^|\s)subway-line-long(?:\s|$)/.test(line.css || ''))) {
        bullet.classList.add('trip-trace-bullet-long');
    }
    bullet.textContent = label;
    bullet.setAttribute('role', 'img');
    bullet.setAttribute('aria-label', line ? String(line.name) + ' route' : 'Walking transfer');
    // All icons have the same centered anchor. Long bullets expand on both
    // sides of it, keeping the moving marker precisely on the track.
    return L.divIcon({className: 'trip-trace-marker', html: bullet.outerHTML,
        iconSize: [28, 28], iconAnchor: [14, 14]});
}

function trip_trace_update_bullet(line) {
    if (trip_trace.markerLine === line) return;
    trip_trace.markerLine = line;
    trip_trace.marker.setIcon(trip_trace_bullet_icon(line));
}

function trip_trace_endpoint(id, label) {
    return L.marker(trip_trace_station(id).marker.getLatLng(), {
        icon: L.divIcon({className: 'trip-trace-endpoint', html: label, iconSize: [18, 18], iconAnchor: [9, 9]}),
        interactive: false, keyboard: false, zIndexOffset: 900
    }).addTo(map);
}

// Center in the usable map area, not underneath the trip planner or the
// game sidebar. In fullscreen the game sidebar is outside the map.
function trip_trace_camera_target() {
    var size = map.getSize();
    var control = document.getElementById('trip-trace-control');
    var left = control.offsetLeft + document.getElementById('trip-trace-panel').offsetWidth;
    var right = size.x - ((map.isFullscreen && map.isFullscreen()) ? 0 : document.getElementById('options').offsetWidth);
    var x = right - left >= 24 ? (left + right) / 2 : size.x / 2;
    return L.point(x, size.y / 2);
}

function trip_trace_follow_marker() {
    if (!trip_trace.open || !trip_trace.follow || !trip_trace.marker) return;
    // Avoid interrupting Leaflet's zoom transition or a touch pinch.
    if (map._animatingZoom || (map.touchZoom && map.touchZoom._zooming)) return;
    var offset = map.latLngToContainerPoint(trip_trace.marker.getLatLng())
        .subtract(trip_trace_camera_target()).round();
    // Follow on the same animation frame as the marker. A second animated
    // pan would lag behind the dot and repeatedly restart its easing.
    if (offset.x || offset.y) map.panBy(offset, {animate: false, noMoveStart: true});
}

function trip_trace_set_follow(enabled) {
    trip_trace.follow = enabled;
    $('#trip-trace-follow').prop('checked', enabled);
    if (enabled && trip_trace.marker) {
        map.stop();
        trip_trace_follow_marker();
    }
}

function trip_trace_render_marker(part, partFraction, overallFraction) {
    trip_trace_update_bullet(part.line);
    trip_trace.marker.setLatLng(trip_trace_position(part, partFraction));
    $('#trip-trace-progress').val(Math.round(overallFraction * 100));
    trip_trace_follow_marker();
}

function trip_trace_set_progress(fraction) {
    var parts = trip_trace.parts, position = Math.max(0, Math.min(1, fraction));
    var distance = position * trip_trace.totalLength;
    var part = parts[parts.length - 1];
    for (var i = 0; i < parts.length; i++) {
        part = parts[i];
        if (distance < part.animationLength || i === parts.length - 1) break;
        distance -= part.animationLength;
    }
    trip_trace_render_marker(part, Math.min(1, distance / part.animationLength), position);
}

function trip_trace_render_current() {
    var fraction = Math.min(1, trip_trace.elapsed / trip_trace.duration);
    if (trip_trace.dwell) {
        // Hold on the incoming train's track at the stop. In particular, do
        // not switch to the next train/XFER icon until the dwell has ended.
        trip_trace_render_marker(trip_trace.dwell.part, 1, fraction);
    } else trip_trace_set_progress(fraction);
}

function trip_trace_set_speed(value) {
    var speed = Number(value);
    if (!Number.isFinite(speed)) return;
    // Match the range control's bounds and quarter-speed increments.
    trip_trace.speed = Math.max(0.25, Math.min(4, Math.round(speed * 4) / 4));
    $('#trip-trace-speed').val(trip_trace.speed).attr('aria-valuetext', trip_trace.speed + ' times normal speed');
    $('#trip-trace-speed-value').text(trip_trace.speed + '×');
}

// Progress uses a virtual movement clock, so speed and zoom changes are
// continuous. Apply the chosen pace to the existing zoom-adjusted rate:
// even when zoomed in, every slider setting has an effect.
function trip_trace_playback_rate() {
    var pixels = trip_trace.projectedLength * map.getZoomScale(map.getZoom(), TRIP_TRACE_REFERENCE_ZOOM);
    var zoomRate = pixels > 0 ? Math.min(1, TRIP_TRACE_MAX_PIXELS_PER_SECOND * trip_trace.duration / (pixels * 1000)) : 1;
    return trip_trace.speed * zoomRate;
}

function trip_trace_playing_status() {
    if (trip_trace.dwell) {
        trip_trace_status('Stopped at ' + trip_trace_station(trip_trace.dwell.station).name + '.');
        return;
    }
    // Route edges end at served stations, unlike drawing parts which can
    // include express pass-through stops. Walking edges have endpoints too.
    var route = trip_trace.route;
    var next = route.find(function (edge) { return trip_trace.elapsed < edge.endElapsed; }) || route[route.length - 1];
    trip_trace_status('Next Stop: ' + trip_trace_station(next.to).name);
}

function trip_trace_advance(delta) {
    // The dwell clock is real playback time, independent of map zoom. It
    // stops when the user pauses because no animation frames are advanced.
    if (trip_trace.dwell) {
        if (delta < trip_trace.dwellRemaining) {
            trip_trace.dwellRemaining -= delta;
            return;
        }
        delta -= trip_trace.dwellRemaining;
        trip_trace.dwell = null;
        trip_trace.dwellRemaining = 0;
    }
    var stops = trip_trace.dwellStops;
    // Normally exactly the next stop is reached. Also tolerate an externally
    // moved progress cursor without jumping backwards to a passed stop.
    while (trip_trace.nextDwell < stops.length && stops[trip_trace.nextDwell].elapsed < trip_trace.elapsed) {
        trip_trace.nextDwell++;
    }
    var next = stops[trip_trace.nextDwell];
    var proposed = trip_trace.elapsed + delta * trip_trace_playback_rate();
    if (next && proposed >= next.elapsed) {
        trip_trace.elapsed = next.elapsed;
        trip_trace.dwell = next;
        trip_trace.dwellRemaining = TRIP_TRACE_DWELL_MS;
        trip_trace.nextDwell++;
        // Start the full second when the arrival frame becomes visible.
    } else trip_trace.elapsed = Math.min(trip_trace.duration, proposed);
    if (trip_trace.elapsed < trip_trace.duration || trip_trace.dwell) trip_trace_playing_status();
}

function trip_trace_tick(time) {
    trip_trace.frame = null;
    if (!trip_trace.route) return;
    var previousDwell = trip_trace.dwell;
    if (trip_trace.previousTime !== null) {
        // Do not skip an entire journey when the tab is in the background.
        trip_trace_advance(Math.max(0, Math.min(100, time - trip_trace.previousTime)));
    }
    trip_trace.previousTime = time;
    var fraction = Math.min(1, trip_trace.elapsed / trip_trace.duration);
    // A stopped marker does not need to be reprojected every frame; hold
    // its exact position (zoomend still realigns it on the drawn track).
    if (trip_trace.dwell && trip_trace.dwell === previousDwell) trip_trace_follow_marker();
    else trip_trace_render_current();
    if (fraction >= 1 && trip_trace.repeat) {
        if(!trip_trace.dwell){
            trip_trace.elapsed=0;
            trip_trace_reset_dwells();
            trip_trace_set_progress(0);
            trip_trace_playing_status();
        }
        trip_trace.frame=window.requestAnimationFrame(trip_trace_tick);
    } else if (fraction >= 1) {
        trip_trace.previousTime = null;
        $('#trip-trace-play').prop('disabled', true).text('Pause');
        trip_trace_status('Arrived at ' + trip_trace_station(trip_trace.route[trip_trace.route.length - 1].to).name + '.');
    } else {
        trip_trace.frame = window.requestAnimationFrame(trip_trace_tick);
    }
}

function trip_trace_play() {
    if (!trip_trace.route || trip_trace.frame !== null) return;
    trip_trace.previousTime = null;
    $('#trip-trace-play').prop('disabled', false).text('Pause');
    trip_trace_playing_status();
    trip_trace.frame = window.requestAnimationFrame(trip_trace_tick);
}

function trip_trace_toggle_play() {
    if (!trip_trace.route) return;
    if (trip_trace.frame !== null) {
        trip_trace_cancel_frame();
        $('#trip-trace-play').text('Resume');
        trip_trace_status('Paused.');
    } else trip_trace_play();
}

function trip_trace_replay() {
    if (!trip_trace.route) return;
    trip_trace_cancel_frame();
    trip_trace.elapsed = 0;
    trip_trace_reset_dwells();
    trip_trace_set_progress(0);
    trip_trace_play();
}

function trip_trace_fit(route) {
    var bounds = L.latLngBounds([]);
    route.forEach(function (edge) {
        edge.parts.forEach(function (part) { bounds.extend(part.track.getBounds()); });
    });
    var sidebar = document.getElementById('options').offsetWidth;
    var panel = document.getElementById('trip-trace-panel').offsetWidth + 66;
    // Leave both existing sidebars visible, without asking Leaflet for a
    // negative viewing area on a small screen.
    if (map.getSize().x > sidebar + panel + 120) {
        map.fitBounds(bounds, {paddingTopLeft: [panel, 24], paddingBottomRight: [sidebar + 24, 24], maxZoom: 15, animate: false});
    } else {
        map.fitBounds(bounds, {padding: [24, 24], maxZoom: 15, animate: false});
    }
}

function trip_trace_run(preserveZoom) {
    if (!trip_trace.open || !can_start_game()) return;
    var previousRoute = trip_trace.route, route, from, to;
    trip_trace_clear_result();
    if (trip_trace_service_mode()) {
        var line = trip_trace_selected_service();
        if (!line) { trip_trace_status('Choose a line or connector.'); return; }
        route = trip_trace_service_route(line, $('#trip-trace-direction').val() === 'reverse',loop_is_closed(line)?Number($('#trip-trace-loop-start').val()):undefined);
        if (!route) { trip_trace_status('This service does not have a complete connected route.'); return; }
        from = route[0].from;
        to = route[route.length - 1].to;
        trip_trace.repeat=loop_is_closed(line)&&$('#trip-trace-loop-repeat').val()==='repeat';
    } else {
        var origin = $('#trip-trace-from').val(), destination = $('#trip-trace-to').val();
        if (!origin || !destination) { trip_trace_status('Choose a starting station and a destination.'); return; }
        if (origin === destination) { trip_trace_status('Choose two different stations.'); return; }
        from = Number(origin); to = Number(destination);
        route = find_trip_trace_route(from, to);
        if (!route) { trip_trace_status('No connected route between those stations.'); return; }
    }
    // Pressing Trace route again for the same selection is a restart.
    preserveZoom = preserveZoom === true || (previousRoute &&
        previousRoute[0].from === from && previousRoute[previousRoute.length - 1].to === to);
    trip_trace.route = route;
    var distance = 0;
    route.forEach(function (edge, edgeIndex) {
        edge.parts.forEach(function (part) {
            part.line = edge.line;
            part.animationLength = Math.max(1, part.length);
            trip_trace.parts.push(part);
            distance += part.animationLength;
        });
        edge.endDistance = distance;
        // Each rail edge ends at a served station, even if its drawing has
        // several parts for express pass-through stops. Walking edges are
        // not train stops, and the final destination already stops playback.
        if (edge.line && (edgeIndex < route.length - 1 || trip_trace.repeat)) {
            trip_trace.dwellStops.push({station: edge.to, distance: distance,
                part: edge.parts[edge.parts.length - 1]});
        }
    });
    trip_trace.totalLength = distance;
    // A compressed preview, not an estimate of actual travel time. Dwell
    // seconds are separate from movement duration (and from zoom slowing).
    trip_trace.duration = Math.max(5000, Math.min(45000, trip_trace.totalLength / 0.8));
    route.forEach(function (edge) {
        edge.endElapsed = edge.endDistance / trip_trace.totalLength * trip_trace.duration;
    });
    trip_trace.dwellStops.forEach(function (stop) {
        stop.elapsed = stop.distance / trip_trace.totalLength * trip_trace.duration;
    });
    // Store projected segment lengths at a fixed reference zoom, so there is
    // no need to reproject every track on every animation frame.
    trip_trace.projectedLength = trip_trace.parts.reduce(function (sum, part) {
        var start = map.project(get_track_point(part.from).marker.getLatLng(), TRIP_TRACE_REFERENCE_ZOOM);
        var end = map.project(get_track_point(part.to).marker.getLatLng(), TRIP_TRACE_REFERENCE_ZOOM);
        return sum + start.distanceTo(end);
    }, 0);
    // Fit only a new trip requested in overview mode. Restarts and returns
    // retain the zoom and the user's choice of whether the camera follows.
    if (!trip_trace.follow && !preserveZoom) trip_trace_fit(route);
    else map.stop();
    trip_trace.endpoints = from===to ? [trip_trace_endpoint(Number(from), '↻')] : [trip_trace_endpoint(Number(from), 'A'), trip_trace_endpoint(Number(to), 'B')];
    trip_trace.markerLine = trip_trace.parts[0].line;
    trip_trace.marker = L.marker(trip_trace_station(Number(from)).marker.getLatLng(), {
        icon: trip_trace_bullet_icon(trip_trace.markerLine),
        interactive: false, keyboard: false, zIndexOffset: 2000
    }).addTo(map);
    trip_trace_summary(route);
    trip_trace_set_progress(0);
    $('#trip-trace-replay').prop('disabled', false);
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        $('#trip-trace-play').prop('disabled', false).text('Play');
        trip_trace_status('Route ready. Select Play to animate.');
    } else trip_trace_play();
}

function initialize_trip_trace() {
    // The panel is inside the map so it also works in fullscreen. Keep
    // its buttons, selects and scrolling separate from map-build gestures.
    var control = document.getElementById('trip-trace-control');
    L.DomEvent.disableClickPropagation(control);
    L.DomEvent.disableScrollPropagation(control);
    initialize_drive3d();
    $('#trip-trace-toggle').on('click', function () {
        if (trip_trace.open) trip_trace_close(); else trip_trace_open();
    });
    $('#trip-trace-close').on('click', trip_trace_close);
    $('#trip-trace-clear').on('click', trip_trace_clear);
    $('#trip-trace-run').on('click', function () { trip_trace_run(); });
    $('#trip-trace-reverse').on('click', trip_trace_reverse);
    $('#trip-trace-play').on('click', trip_trace_toggle_play);
    $('#trip-trace-replay').on('click', trip_trace_replay);
    $('#trip-trace-speed').on('input change', function () { trip_trace_set_speed(this.value); });
    trip_trace_set_speed(trip_trace.speed);
    $('#trip-trace-follow').on('change', function () { trip_trace_set_follow(this.checked); });
    // A manual map drag releases the camera without interrupting playback.
    map.on('dragstart', function () {
        if (trip_trace.open && trip_trace.marker && trip_trace.follow) trip_trace_set_follow(false);
    });
    map.on('resize fullscreenchange', trip_trace_follow_marker);
    $('#trip-trace-mode').on('change', function () {
        trip_trace_clear_result();
        var serviceMode = trip_trace_service_mode();
        $('#trip-trace-station-fields').prop('hidden', serviceMode);
        $('#trip-trace-service-fields').prop('hidden', !serviceMode);
        if (serviceMode) trip_trace_refresh_services();
        trip_trace_update_reverse();
        trip_trace_status(trip_trace_prompt());
    });
    $('#trip-trace-service, #trip-trace-direction, #trip-trace-loop-start, #trip-trace-loop-repeat').on('change', function () {
        trip_trace_clear_result();
        if (this.id === 'trip-trace-service') {trip_trace_refresh_directions(true);drive3d_departures(true);}
        trip_trace_update_reverse();
        if(this.id==='trip-trace-loop-start'){
            var id=String($(this).val());
            var departure=$('#trip-trace-drive-start option').filter(function(){return $(this).attr('data-station')===id;}).first();
            if(departure.length)$('#trip-trace-drive-start').val(departure.val());
        }
        trip_trace_status(trip_trace_selected_service() ? 'Ready to trace the entire service.' : trip_trace_prompt());
    });
    $('#trip-trace-from, #trip-trace-to').on('change', function () {
        trip_trace_clear_result();
        trip_trace_update_reverse();
        trip_trace_status('Select Trace route when both stations are chosen.');
    });
    // Keep a paused trip marker aligned after zoom changes, too.
    map.on('zoomend', function () {
        if (trip_trace.route && trip_trace.marker) {
            trip_trace_render_current();
        }
    });
}
