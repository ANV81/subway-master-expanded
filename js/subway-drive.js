// Drive 3D is an isolated, read-only view of a selected service. Reuse the
// trip tracer's ordered rail parts rather than inventing a parallel router.
var drive3d_session = null;
var DRIVE3D_PROTOCOL = 1;
var DRIVE3D_SAMPLE_METRES = 7;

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

function drive3d_snapshot(line, reverse, loopStart) {
    var edges = trip_trace_service_route(line, !!reverse, loopStart);
    if (!edges || !edges.length) return null;
    var path = [], stops = [], landmarks = [];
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
        stops.push({id: id, name: String(station.name), pointIndex: at,
            lat: Number(position.lat), lng: Number(position.lng)});
    }

    try {
        edges.forEach(function (edge, i) {
            if (!edge.line || !edge.parts.length) throw new Error('Only continuous rail services can be driven.');
            edge.parts.forEach(function (part, j) {
                // Never treat a draw_map pass-through or virtual junction
                // as a station stop. Sample each existing curve directly.
                var sampler = drive3d_part_sampler(part);
                var samples = Math.max(2, Math.min(4096, Math.ceil(Math.max(1, sampler.length) / DRIVE3D_SAMPLE_METRES)));
                for (var k = 0; k <= samples; k++) {
                    var index = pushPosition(sampler.position(k / samples));
                    if (i === 0 && j === 0 && k === 0) addStop(edge.from, index);
                }
                // Only actual active station endpoints, never virtual track
                // points. These are visual-only visits; not boarding stops.
                if (j < edge.parts.length - 1 && Number.isInteger(part.to)) {
                    var pass = trip_trace_station(part.to);
                    if (pass) {
                        var pos = pass.marker.getLatLng();
                        landmarks.push({id: part.to, name: String(pass.name),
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
            closed: loop_is_closed(line),
            reverse: !!reverse
        },
        path: path,
        stops: stops,
        landmarks: landmarks
    };
}

function drive3d_update_button() {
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
    var snapshot = drive3d_snapshot(line, $('#trip-trace-direction').val() === 'reverse',
        loop_is_closed(line) ? Number($('#trip-trace-loop-start').val()) : undefined);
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
    frame.src = 'drive3d/index.html';
    frame.setAttribute('allow', 'fullscreen');
    var session = {frame: frame, snapshot: snapshot, ready: false, focus: document.activeElement, timeout: null};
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
                '3D could not start. Return to the map, or try a browser with WebGL enabled.';
        } else if (event.data.type === 'bns-drive3d-close') {
            drive3d_close();
        }
    });
}
