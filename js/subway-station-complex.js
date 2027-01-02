// --- Automatic station bearing from route geometry -----------------------
// A blank bearing in Advanced mode means "derive it from the approaches".
// The platform is straight, so we take the undirected axis of the immediate
// approach segments and orient it to the first service's forward direction.
var STATION_AUTO_BEARING_TOLERANCE = 30;
var station_complex_coord_warned = new Set();

function station_complex_coord_pair(obj) {
 if (obj === null || obj === undefined) return null;
 if (Array.isArray(obj)) {
 if (obj.length < 2) return null;
 var lat = Number(obj[0]), lng = Number(obj[1]);
 return Number.isFinite(lat) && Number.isFinite(lng) ? {lat, lng} : null;
 }
 if (typeof obj !== 'object') return null;
 var lat = Number(obj.lat ?? obj.latitude);
 var lng = Number(obj.lng ?? obj.lon ?? obj.longitude);
 if (Number.isFinite(lat) && Number.isFinite(lng)) return {lat, lng};
 return null;
}
function station_complex_station_object(id) {
 var n = Number(id);
 if (!Number.isFinite(n)) return null;
 if (typeof N_stations === 'undefined' || !N_stations) return null;
 var st = N_stations[n];
 if (st) return st;
 if (Array.isArray(N_stations)) {
 for (var i = 0; i < N_stations.length; i++) {
 var candidate = N_stations[i];
 if (candidate && Number(candidate.id) === n) return candidate;
 }
 }
 return null;
}
function station_complex_station_point(id) {
 var st = station_complex_station_object(id);
 if (!st) return null;
 var direct = station_complex_coord_pair(st);
 if (direct) return direct;
 var nestedKeys = ['latlng', 'latLng', 'coords', 'coordinate', 'location', 'position', 'point'];
 for (var key of nestedKeys) {
 var p = station_complex_coord_pair(st[key]);
 if (p) return p;
 }
 try {
 if (st.marker && typeof st.marker.getLatLng === 'function') {
 var p = station_complex_coord_pair(st.marker.getLatLng());
 if (p) return p;
 }
 } catch (e) {}
 try {
 if (typeof st.getLatLng === 'function') {
 var p = station_complex_coord_pair(st.getLatLng());
 if (p) return p;
 }
 } catch (e) {}
 if (!station_complex_coord_warned.has(Number(id))) {
 station_complex_coord_warned.add(Number(id));
 if (typeof console !== 'undefined' && console.warn)
 console.warn('station_complex: no coordinates found on station ' + id + '; keys:', Object.keys(st));
 }
 return null;
}
function station_complex_point(entry) {
 if (entry === null || entry === undefined) return null;
 if (typeof entry === 'number') return Number.isInteger(entry) ? station_complex_station_point(entry) : null;
 if (typeof entry === 'string') {
 if (/^\d+$/.test(entry)) return station_complex_station_point(Number(entry));
 var m = /^@track:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(entry);
 if (m) return {lat: Number(m[1]), lng: Number(m[2])};
 return null;
 }
 if (typeof entry === 'object') {
 var p = station_complex_coord_pair(entry);
 if (p) return p;
 if (entry.id !== undefined && entry.id !== null) return station_complex_station_point(entry.id);
 }
 return null;
}
function station_complex_bearing_between(a, b) {
 var lat = ((a.lat + b.lat) / 2) * Math.PI / 180;
 var dx = (b.lng - a.lng) * Math.cos(lat), dy = b.lat - a.lat;
 if (Math.abs(dx) < 1e-12 && Math.abs(dy) < 1e-12) return null;
 return (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
}
function station_complex_angle_diff(a, b) {
 var d = Math.abs(((a - b) % 360 + 360) % 360);
 return d > 180 ? 360 - d : d;
}
function station_complex_axis_deg(a) { return ((a % 180) + 180) % 180; }
function station_complex_axis_diff(a, b) {
 var x = station_complex_axis_deg(a), y = station_complex_axis_deg(b), d = Math.abs(x - y);
 return Math.min(d, 180 - d);
}
function station_complex_service_geometry(line, stationId) {
 var path = line?.draw_map || [], occ = [];
 for (var i = 0; i < path.length; i++) if (path[i] === stationId) occ.push(i);
 if (occ.length !== 1) return {error: 'must visit this station exactly once'};
 var idx = occ[0], cur = station_complex_point(stationId);

 var before = [], after = [];
 for (var j = idx - 1; j >= 0 && before.length < 2; j--) {
 var p = station_complex_point(path[j]);
 if (p) before.push(p);
 }
 for (var j = idx + 1; j < path.length && after.length < 2; j++) {
 var p = station_complex_point(path[j]);
 if (p) after.push(p);
 }

 var into = null, out = null, approximate = false;
 if (cur) {
 if (before[0]) into = station_complex_bearing_between(before[0], cur);
 if (after[0]) out = station_complex_bearing_between(cur, after[0]);
 } else if (before[0] && after[0]) {
 // The station itself has no stored coordinates; the chord between the
 // two neighbouring nodes is the best available straight-line tangent.
 var chord = station_complex_bearing_between(before[0], after[0]);
 into = out = chord;
 approximate = true;
 } else if (before[0] && before[1]) {
 into = station_complex_bearing_between(before[1], before[0]);
 approximate = true;
 } else if (after[0] && after[1]) {
 out = station_complex_bearing_between(after[0], after[1]);
 approximate = true;
 }
 if (into == null && out == null)
 return {error: 'station ' + stationId + ' has no coordinates and no usable neighbouring points'};
 var tangents = [];
 if (into != null) tangents.push(into);
 if (out != null) tangents.push(out);
 return {idx, into, out, forward: out != null ? out : into, tangents, approximate};
}
function station_complex_group_bearing(stationId, serviceIds) {
 var items = [], errors = [];
 for (var id of serviceIds) {
 var line = N_lines[id];
 if (!line) { errors.push('service ' + id + ' not found'); continue; }
 var g = station_complex_service_geometry(line, stationId);
 if (g.error) { errors.push((line.name || id) + ': ' + g.error); continue; }
 items.push({id, name: line.name || String(id), ...g});
 }
 if (errors.length) return {ok: false, error: errors.join('; '), perService: items};
 var sx = 0, sy = 0, n = 0;
 for (var it of items) for (var t of it.tangents) {
 var a = 2 * t * Math.PI / 180;
 sx += Math.cos(a);
 sy += Math.sin(a);
 n++;
 }
 if (!n) return {ok: false, error: 'no approach geometry for this group', perService: items};
 var axis = (Math.atan2(sy, sx) * 180 / Math.PI / 2 + 180) % 180;
 var maxDiff = 0;
 for (var it of items) for (var t of it.tangents)
 maxDiff = Math.max(maxDiff, station_complex_axis_diff(t, axis));
 if (maxDiff > STATION_AUTO_BEARING_TOLERANCE) {
 return {ok: false, conflict: true, axis, tolerance: STATION_AUTO_BEARING_TOLERANCE, perService: items,
 message: 'Approaches diverge by ' + maxDiff.toFixed(1) + '° from the shared axis ' + axis.toFixed(1) + '°. Split these services into separate physical groups, or shape the divergent approach with an @track waypoint so its final segment into the station matches the platform bearing.'};
 }
 var ref = items.find(x => x.forward != null);
 var bearing = axis;
 if (ref && station_complex_angle_diff(bearing, ref.forward) > 90) bearing = (bearing + 180) % 360;
 bearing = Math.round(bearing * 10) / 10;
 var approximate = items.some(it => it.approximate);
 var axisRounded = Math.round(axis * 10) / 10;
 return {ok: true, bearing, axis: axisRounded, approximate, perService: items,
 message: 'Bearing ' + bearing + '° (axis ' + axisRounded + '°) from ' + items.map(x => x.name).join(', ') + (approximate ? ' (approximate: station coordinates unavailable, used neighbouring points)' : '') + '.'};
}