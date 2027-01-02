// --- Auto-align approaches -------------------------------------------------
// Inserts @track waypoints ~STATION_ALIGN_DIST metres before/after the
// station on each Advanced group service so the final approach segment runs
// parallel to the platform bearing. Idempotent: a side that already has an
// @track waypoint is left alone.
var STATION_ALIGN_DIST = 120;

function station_complex_align_projection(pt, lat, lng, rad) {
    var cosLat = Math.cos(lat * Math.PI / 180);
    var east = (pt.lng - lng) * 111320 * cosLat;
    var north = (pt.lat - lat) * 111320;
    return east * Math.sin(rad) + north * Math.cos(rad);
}

function station_complex_align_waypoint(lat, lng, rad, dist, side) {
    var cosLat = Math.cos(lat * Math.PI / 180);
    var wLat = lat + (Math.cos(rad) * dist * side) / 111320;
    var wLng = lng + (Math.sin(rad) * dist * side) / (111320 * cosLat);
    return '@track:' + wLat.toFixed(7) + ',' + wLng.toFixed(7);
}

function station_complex_align_line(line, stationId, bearing, dist) {
    if (!line || !Array.isArray(line.draw_map)) return {changed:false};
    var dm = line.draw_map, idx = dm.indexOf(stationId);
    if (idx < 0) return {changed:false, skipped:'not in draw_map'};
    if (dm.indexOf(stationId, idx + 1) >= 0) return {changed:false, skipped:'multiple visits'};

    var prevEntry = idx > 0 ? dm[idx - 1] : undefined;
    var nextEntry = idx < dm.length - 1 ? dm[idx + 1] : undefined;
    var prevPt = prevEntry !== undefined ? station_complex_point(prevEntry) : null;
    var nextPt = nextEntry !== undefined ? station_complex_point(nextEntry) : null;

    var stPt = station_complex_point(stationId);
    var lat, lng;
    if (stPt) {
        lat = stPt.lat; lng = stPt.lng;
    } else if (prevPt && nextPt) {
        lat = (prevPt.lat + nextPt.lat) / 2;
        lng = (prevPt.lng + nextPt.lng) / 2;
    } else if (prevPt) {
        lat = prevPt.lat; lng = prevPt.lng;
    } else if (nextPt) {
        lat = nextPt.lat; lng = nextPt.lng;
    } else {
        return {changed:false, skipped:'station has no coordinates'};
    }

    var rad = bearing * Math.PI / 180;
    var prevProj = prevPt ? station_complex_align_projection(prevPt, lat, lng, rad) : 0;
    var nextProj = nextPt ? station_complex_align_projection(nextPt, lat, lng, rad) : 0;

    var prevSide;
    if (Math.abs(prevProj) >= 1) prevSide = prevProj > 0 ? 1 : -1;
    else if (Math.abs(nextProj) >= 1) prevSide = nextProj > 0 ? -1 : 1;
    else prevSide = -1;

    var nextSide = -prevSide;
    if (Math.abs(nextProj) >= 1) nextSide = nextProj > 0 ? 1 : -1;

    function isTrack(e) { return typeof e === 'string' && /^@track:/.test(e); }
    var changed = false;

    if (prevEntry !== undefined && !isTrack(prevEntry)) {
        dm.splice(idx, 0, station_complex_align_waypoint(lat, lng, rad, dist, prevSide));
        changed = true; idx++;
    }
    var idxAfter = dm.indexOf(stationId);
    var after = idxAfter + 1 < dm.length ? dm[idxAfter + 1] : undefined;
    if (after !== undefined && !isTrack(after)) {
        dm.splice(idxAfter + 1, 0, station_complex_align_waypoint(lat, lng, rad, dist, nextSide));
        changed = true;
    }
    return {changed:changed};
}

function station_complex_align_advanced_groups(stationId, groups, dist) {
    dist = dist || STATION_ALIGN_DIST;
    var backup = new Map(), report = [], any = false;
    for (var g of groups) {
        if (g.terminalLayout !== 'advanced' || !g.design?.advanced) continue;
        var bearing = g.design.bearing;
        if (bearing === null || bearing === undefined) {
            var auto = station_complex_group_bearing(stationId, g.services.map(s => s.id));
            if (!auto.ok) { report.push(g.name + ': ' + (auto.message || auto.error)); continue; }
            bearing = auto.bearing;
        }
        for (var s of g.services) {
            var line = N_lines[s.id];
            if (!line) continue;
            if (!backup.has(line.id)) backup.set(line.id, {dm: line.draw_map.slice()});
            var res = station_complex_align_line(line, stationId, bearing, dist);
            if (res.changed) { any = true; report.push((line.name || s.name) + ' aligned @ ' + bearing + '°'); }
            else if (res.skipped) report.push((line.name || s.name) + ': ' + res.skipped);
        }
    }
    return {any:any, backup:backup, report:report};
}

function station_complex_coord_pair(obj) {
    if (typeof obj === 'string') {
        var m = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(obj);
        if (m) return {lat: Number(m[1]), lng: Number(m[2])};
        return null;
    }
    // Existing code...
}

function station_complex_station_point(stationId) {
    // Existing code...
    var nestedKeys = ['latlng','latLng','_latlng','coordinates','coords','coordinate','location','position','point','pos','loc'];
    // Existing code...
}

function station_design_copy(d){return {...d,labels:[...d.labels],...(d.advanced?{advanced:{ends:d.advanced.ends.map(e=>e.slice()),gaps:d.advanced.gaps.slice()}}:{})};}

function initialize_station_complex_editor() {
    // ... (existing code before the changes)

    var addBtn = document.getElementById('station-complex-add');
    if (addBtn && !document.getElementById('station-complex-auto-align')) {
        var alignBtn = document.createElement('button');
        alignBtn.type = 'button';
        alignBtn.id = 'station-complex-auto-align';
        alignBtn.textContent = 'Auto-align approaches';
        alignBtn.title = 'Insert @track waypoints before/after this station so Advanced groups run parallel to their bearing.';
        alignBtn.className = addBtn.className;
        addBtn.insertAdjacentElement('afterend', alignBtn);
        var undoBtn = document.createElement('button');
        undoBtn.type = 'button';
        undoBtn.id = 'station-complex-undo-align';
        undoBtn.textContent = 'Undo align';
        undoBtn.className = addBtn.className;
        undoBtn.hidden = true;
        alignBtn.insertAdjacentElement('afterend', undoBtn);
        alignBtn.addEventListener('click', function () {
            var ed = station_complex_editor;
            if (!ed?.row) return;
            var draft = station_complex_read_draft();
            if (!draft) {
                document.getElementById('station-complex-status').textContent =
                    'Fix the group settings first: the draft is invalid.';
                return;
            }
            var adv = draft.filter(g => g.terminalLayout === 'advanced' && g.design?.advanced && g.services.length);
            if (!adv.length) {
                document.getElementById('station-complex-status').textContent =
                    'No Advanced groups on this station to align.';
                return;
            }
            ed.groups = draft;
            var result = station_complex_align_advanced_groups(ed.row.id, adv);
            if (!ed.alignBackup) ed.alignBackup = new Map();
            for (var [k, v] of result.backup) if (!ed.alignBackup.has(k)) ed.alignBackup.set(k, v);
            undoBtn.hidden = !ed.alignBackup.size;
            document.getElementById('station-complex-status').textContent = result.any
                ? 'Approaches aligned: ' + result.report.join('; ') + '. Save the game to keep the geometry.'
                : 'Nothing to align: ' + (result.report.join('; ') || 'already aligned.');
        });
        undoBtn.addEventListener('click', function () {
            var ed = station_complex_editor;
            if (!ed?.alignBackup?.size) return;
            for (var [id, snap] of ed.alignBackup) {
                var line = N_lines[id];
                if (line) line.draw_map = snap.dm.slice();
            }
            ed.alignBackup = null;
            undoBtn.hidden = true;
            document.getElementById('station-complex-status').textContent = 'Approach alignment undone.';
        });
    }
}

function station_complex_render() {
    // ... (existing code before the changes)

    document.getElementById('station-complex-apply').disabled=!ed.row;
    document.getElementById('station-complex-reset').disabled=!ed.row?.configured;
    document.getElementById('station-complex-add').disabled=!ed.row||ed.groups.length>=32;
    var alignBtnEl = document.getElementById('station-complex-auto-align');
    if (alignBtnEl) alignBtnEl.disabled = !ed.row;
    var undoBtnEl = document.getElementById('station-complex-undo-align');
    if (undoBtnEl) undoBtnEl.hidden = !(ed.alignBackup && ed.alignBackup.size);
}

function station_complex_select() {
    var ed=station_complex_editor;if(!ed)return;
    var prevRowId=ed.row?ed.row.id:null;
    // Existing code...
    if (!ed.row || (prevRowId !== null && ed.row.id !== prevRowId)) ed.alignBackup = null;
    station_complex_render();
}