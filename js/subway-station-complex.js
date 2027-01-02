// Passenger station IDs stay unchanged. These opt-in groups describe
// physical 3D corridor nodes, including services that pass without stopping.
var STATION_TERMINAL_LAYOUTS={
    auto:'Automatic',through:'Through station',single:'Single-track stub',
    double:'Two-track stub',triple:'Three-track stub (buffers)',open:'Service terminal (no buffers)',mixed:'Mixed through / terminal',advanced:'Advanced track assignment'
};
function station_complex_terminal_layout(value){return Object.hasOwn(STATION_TERMINAL_LAYOUTS,value)?value:'auto';}
var STATION_ADVANCED_MAX=12;
var STATION_PLATFORMS={auto:'Automatic',side:'Side platforms',island:'Island platform(s)'};
var STATION_TERMINAL_POSITIONS={auto:'Automatic',center:'Center tracks',outer:'Outer tracks'};
var STATION_TERMINAL_CONTINUATIONS={auto:'Automatic',buffered:'End at buffers',merge:'Continue and merge (no buffers)'};
var STATION_PLATFORM_HEIGHTS={auto:'Automatic (service type)',low:'Low curb (approx. 14 in)',high:'High platform'};
var STATION_ENVIRONMENTS={auto:"Automatic",overground:"Overground",underground:"Underground",elevated:"Elevated",street:"Street running",open_cut:"Open cut"};
function station_design_valid(d){
    if(d===undefined)return true;
    return !!d&&typeof d==='object'&&!Array.isArray(d)&&
        Object.hasOwn(STATION_PLATFORMS,d.platform)&&(d.terminalPosition===undefined||Object.hasOwn(STATION_TERMINAL_POSITIONS,d.terminalPosition))&&(d.terminalContinuation===undefined||Object.hasOwn(STATION_TERMINAL_CONTINUATIONS,d.terminalContinuation))&&(d.height===undefined||Object.hasOwn(STATION_PLATFORM_HEIGHTS,d.height))&&(d.environment===undefined||Object.hasOwn(STATION_ENVIRONMENTS,d.environment))&&Number.isInteger(d.tracks)&&d.tracks>=0&&d.tracks<=(d.advanced?STATION_ADVANCED_MAX:4)&&
        Array.isArray(d.labels)&&d.labels.length<=STATION_ADVANCED_MAX&&
        (!d.labels.length||d.tracks===d.labels.length)&&
        d.labels.every(x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9-]{0,7}$/.test(x))&&
        new Set(d.labels.map(x=>x.toUpperCase())).size===d.labels.length&&
        (d.bearing===null||Number.isFinite(d.bearing)&&d.bearing>=0&&d.bearing<360)&&
        Number.isFinite(d.offset)&&Math.abs(d.offset)<=100&&(d.bearing!==null||d.offset===0)&&
        (d.length===0||Number.isInteger(d.length)&&d.length>=20&&d.length<=300)&&
        (d.advanced===undefined||station_advanced_valid(d));
}
function station_advanced_valid(d){
    var a=d.advanced,n=d.tracks;
    const end=(v,i)=>['auto','buffer','open'].includes(v)||typeof v==='string'&&/^merge:[1-9][0-9]*$/.test(v)&&Number(v.slice(6))<=n&&Number(v.slice(6))!==i+1;
    return !!a&&n>=1&&n<=STATION_ADVANCED_MAX&&!d.terminalPosition&&!d.terminalContinuation&&
        Array.isArray(a.ends)&&a.ends.length===n&&a.ends.every((pair,i)=>Array.isArray(pair)&&pair.length===2&&pair.every(v=>end(v,i)))&&
        Array.isArray(a.gaps)&&new Set(a.gaps).size===a.gaps.length&&a.gaps.every(v=>Number.isInteger(v)&&v>=0&&v<=n);
}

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

function station_design_copy(d){return {...d,labels:[...d.labels],...(d.advanced?{advanced:{ends:d.advanced.ends.map(e=>e.slice()),gaps:d.advanced.gaps.slice()}}:{})};}
function station_service_copy(s){return {...s,...(s.tracks?{tracks:s.tracks.slice()}:{})};}
function station_complex_copy_group(g){
    return {name:g.name,level:g.level,...(g.terminalLayout&&g.terminalLayout!=='auto'?{terminalLayout:g.terminalLayout}:{}),...(g.design?{design:station_design_copy(g.design)}:{}),services:g.services.map(station_service_copy)};
}
// Interpret a group's actual route visits, not the station's name or
// service bullet. An end of one service need not be a physical dead end.
function station_complex_layout_error(station,group){
    var mode=station_complex_terminal_layout(group.terminalLayout);
    var d=group.design;
    if(mode==='advanced'){
        if(!d?.advanced||!station_advanced_valid(d))return 'Advanced layout needs a track count, bearing, platform gaps and valid track ends.';
        const category=new Set(group.services.map(item=>get_route_category(N_lines[item.id])));
        if(category.size!==1)return 'Advanced tracks must use one compatible transit category per physical group.';
        let bearing=d.bearing;
        if(bearing===null){
            const auto=station_complex_group_bearing(station,group.services.map(s=>s.id));
            if(!auto.ok)return auto.message||auto.error||'Could not determine a station bearing from the route approaches.';
            bearing=auto.bearing;
        }
        if(!Number.isFinite(bearing))return 'Advanced layout needs a numeric station bearing.';
        for(const item of group.services){
            const line=N_lines[item.id],path=line?.draw_map||[],visits=path.filter(id=>id===station).length;
            if(!line||visits!==1||loop_is_closed(line))return item.name+': advanced assignments currently require a non-loop service visiting this station once.';
            if(!Array.isArray(item.tracks)||item.tracks.length!==2)return item.name+': choose forward and reverse tracks.';
            const terminal=path[0]===station||path.at(-1)===station;
            for(const [i,track] of item.tracks.entries()){
                if(!loop_allows(line,!!i)){if(track!==0)return item.name+': this travel direction is unavailable.';continue;}
                if(!Number.isInteger(track)||track<1||track>d.tracks)return item.name+': choose an available track for each travel direction.';
                if(line.stations.includes(station)&&!d.advanced.gaps.includes(track-1)&&!d.advanced.gaps.includes(track))return item.name+': Track '+track+' needs an adjacent platform.';
            }
            if(terminal&&item.tracks.every(Boolean)&&item.tracks[0]!==item.tracks[1])return item.name+': a reversing terminal service must arrive and depart on the same berth.';
        }
        return '';
    }
    if(d?.advanced)return 'Select Advanced track assignment to use the track-by-track design.';
    if(d?.platform==='island'&&(d.tracks===1||mode==='single'))return 'An island needs at least two tracks.';
    if(d?.tracks&&((mode==='single'&&d.tracks!==1)||(mode==='double'&&d.tracks!==2)||(mode==='triple'&&d.tracks!==3)))return 'Track count must match the stub type.';
    const mixed=d?.terminalPosition&&d.terminalPosition!=='auto'||d?.terminalContinuation&&d.terminalContinuation!=='auto';
    if(mixed&&mode!=='mixed')return 'Center/outer terminal tracks and continuation require Mixed through / terminal.';
    if(mixed&&d.tracks&&d.tracks<3)return 'A mixed terminal needs three or four physical tracks.';
    if(mixed&&d.platform==='side'&&d.terminalPosition!=='outer')return 'Center terminal tracks need island platforms or Automatic.';
    if(mode==='auto')return '';
    var through=false,ending=false,arms=new Set();
    for(var item of group.services){
        var line=N_lines[item.id],path=line?.draw_map||[],closed=!!line&&loop_is_closed(line),last=path.length-1;
        for(var i=0;i<path.length;i++)if(path[i]===station){
            if(closed&&i===last&&path[0]===station)continue;
            var a=i?path[i-1]:closed?path[last-1]:undefined,b=i<last?path[i+1]:closed?path[1]:undefined;
            if(a!==undefined&&a!==station)arms.add(a);
            if(b!==undefined&&b!==station)arms.add(b);
            if(a!==undefined&&b!==undefined&&a!==b)through=true;
            else ending=true;
        }
    }
    if(mode==='open'&&(!ending||through))return 'An unbuffered service terminal needs an ending service; use Through or Mixed for continuing routes.';
    if(mode==='through'&&!through)return 'Through station needs a continuing route.';
    if(mode==='mixed'&&!(through&&ending))return 'Mixed layout needs both a continuing and a terminating service.';
    if((['single','double','triple'].includes(mode))&&(!ending||through))return 'A buffered stub cannot block a continuing route.';
    if(mode==='single'&&arms.size!==1)return 'Single-track stub needs one physical approach.';
    if(mode==='triple'&&arms.size!==1)return 'Three-track stub needs one physical approach; put independent approaches in separate platform groups.';
    if(mode==='double'&&arms.size<1)return 'Two-track stub needs an approach.';
    return '';
}
function station_complex_placement_error(groups){
    for(var i=0;i<groups.length;i++)for(var j=i+1;j<groups.length;j++){
        var a=groups[i],b=groups[j],x=a.design,y=b.design;
        if(a.level!==b.level||!x||!y||x.bearing===null||y.bearing===null)continue;
        var angle=(x.bearing-y.bearing+360)%360;
        if(angle!==0&&angle!==180)continue;
        var half=d=>d.advanced?((d.tracks-1)*4+d.advanced.gaps.filter(i=>i>0&&i<d.tracks).length*4.24)/2+Math.max(d.advanced.gaps.includes(0)?4:0,d.advanced.gaps.includes(d.tracks)?4:0):d.tracks===1?0:d.tracks>=3?9:d.platform==='island'?4.12:2,
            minimum=half(x)+half(y)+4;
        if(Math.abs(x.offset-(angle===180?-y.offset:y.offset))<minimum)
            return a.name+' and '+b.name+': parallel platform groups need at least '+minimum.toFixed(2)+' m between their centres.';
    }
    return '';
}
function station_complex_valid(groups) {
    if (!Array.isArray(groups) || groups.length > 32) return false;
    var seen = new Set();
    return groups.every(g => g && typeof g.name === 'string' && g.name.trim().length > 0 &&
        g.name.length <= 80 && station_design_valid(g.design) && (g.terminalLayout==='advanced')===!!g.design?.advanced && (g.terminalLayout===undefined||Object.hasOwn(STATION_TERMINAL_LAYOUTS,g.terminalLayout)) && Number.isInteger(g.level) && Math.abs(g.level) <= 3 &&
        Array.isArray(g.services) && g.services.length > 0 && g.services.every(s => {
            if (!s || !Number.isInteger(s.id) || s.id < 0 || typeof s.name !== 'string' ||
                !s.name || seen.has(s.id) || (g.design?.advanced ? !Array.isArray(s.tracks)||s.tracks.length!==2||!s.tracks.every(t=>Number.isInteger(t)&&t>=0&&t<=g.design.tracks) : s.tracks!==undefined)) return false;
            seen.add(s.id); return true;
        }));
}

function station_complex_index() {
    var index = new Map();
    for (var line of N_lines) {
        if (!line || line.name === 'N/A' || !Array.isArray(line.draw_map)) continue;
        for (var i = 0; i < line.draw_map.length; i++) {
            var id = line.draw_map[i];
            if (!Number.isInteger(id) || !N_stations[id]?.active) continue;
            if (!index.has(id)) index.set(id, new Map());
            var entries = index.get(id);
            if (!entries.has(line.id)) entries.set(line.id, {
                id: line.id, name: line.name, category: get_route_category(line),
                served: line.stations.includes(id), approaches: new Set()
            });
            var e = entries.get(line.id);
            for (var next of [line.draw_map[i-1], line.draw_map[i+1]])
                if (next !== undefined && next !== id) e.approaches.add(next);
        }
    }
    return index;
}

function station_complex_suggest(entries) {
    var groups = [];
    for (var e of entries.values()) {
        var matches = groups.filter(g => g.category === e.category &&
            [...e.approaches].some(a => g.approaches.has(a)));
        var g = {category:e.category, approaches:new Set(e.approaches), services:[{id:e.id,name:e.name}]};
        for (var old of matches) {
            old.approaches.forEach(a => g.approaches.add(a));
            g.services.push(...old.services);
            groups.splice(groups.indexOf(old),1);
        }
        groups.push(g);
    }
    return groups.map((g,i) => ({name:ROUTE_CATEGORY_LABELS[g.category]+' '+(i+1), level:0, services:g.services}));
}

function station_complex_live_groups(station, entries) {
    return (station.platform_groups || []).map(g => station_complex_copy_group({...g,services:g.services.filter(s => entries.get(s.id)?.name === s.name)})).filter(g => g.services.length);
}

// Even a single-service station can have a physical terminal layout.
function station_complex_can_edit(station) {
    if(station.platform_groups?.length||station.lines.length>=1)return true;
    for(var line of N_lines){
        if(line&&line.name!=='N/A'&&Array.isArray(line.draw_map)&&line.draw_map.includes(station.id))return true;
    }
    return false;
}

function station_complex_audit(index) {
    index = index || station_complex_index();
    return [...index].filter(([id,entries]) => entries.size >= 2 || N_stations[id].platform_groups?.length)
        .map(([id,entries]) => ({id, name:N_stations[id].name, entries,
            suggested:station_complex_suggest(entries),
            configured:!!N_stations[id].platform_groups?.length}))
        .sort((a,b)=>a.name.localeCompare(b.name)||a.id-b.id);
}

// Synthetic numeric nodes cannot collide with real stations or virtual
// alignment points. Build once per snapshot, never persist synthetic IDs.
// Newly added services remain independent until explicitly assigned.
function station_complex_remove_service(id) {
    for (var station of N_stations) {
        if (!station.platform_groups?.length) continue;
        // Keep surviving assignments, never let a reused numeric slot
        // inherit the deleted service's physical group.
        station.platform_groups=station.platform_groups.map(g=>({...g,services:g.services.filter(s=>s.id!==id)})).filter(g=>g.services.length);
        if(!station.platform_groups.length)delete station.platform_groups;
    }
}
function station_complex_topology() {
    var aliases = new Map(), info = new Map(), next = N_stations.length;
    if (!N_stations.some(st=>st.active && st.platform_groups?.length))
        return {node:(id)=>id,info};
    var index = station_complex_index();
    for (var [id, entries] of index) {
        var station = N_stations[id];
        if (!station.platform_groups?.length) continue;
        var groups = station_complex_live_groups(station,entries), assigned = new Set();
        for (var g of groups) g.services.forEach(s=>assigned.add(s.id));
        for (var e of entries.values()) if (!assigned.has(e.id))
            groups.push({name:e.name,level:0,services:[{id:e.id,name:e.name}]});
        var nodes = new Map(); aliases.set(id,nodes);
        for (var g of groups) {
            var node = next++;
            const problem=station_complex_layout_error(id,g),advanced=g.terminalLayout==='advanced';
            info.set(node,{station:id,level:g.level,...(g.design?{design:station_design_copy(g.design)}:{}),...((!problem||advanced)&&g.terminalLayout?{terminalLayout:g.terminalLayout}:{}),
                ...(advanced?{assignments:g.services.map(s=>[s.id,...(s.tracks||[0,0])]),advancedError:problem||undefined}:{})});
            for (var s of g.services) nodes.set(s.id,node);
        }
    }
    return {node:(id,service)=>aliases.get(id)?.get(service)??id,info};
}

// The editor is transactional: its draft never changes a save until Apply.
var station_complex_editor = null;
var station_complex_suspended_approach = null;
function station_complex_abandon_approach(){station_complex_suspended_approach=null;}
function station_complex_hide_approach_tools(){
    $('#station-complex-approach-tools').prop('hidden',true);
    $('#station-complex-approach-choice').empty();
    $('#station-complex-shape-approach,#station-complex-auto-approach').off('click');
}
function station_complex_is_open() {return !!station_complex_editor;}
function station_complex_close() {
    var dialog = document.getElementById('station-complex-dialog');
    if (dialog?.open) {
        if (typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
    }
    station_complex_editor = null;
    station_complex_abandon_approach();
    station_complex_hide_approach_tools();
}
function station_complex_open(id, stationOnly=false) {
    if (!can_start_game() || !N_game_started) return;
    if(track_alignment_is_open())close_track_alignment_panel();
    var rows = station_complex_audit();
    if (Number.isInteger(id) && !rows.some(r=>r.id===id)){
        var entries=station_complex_index().get(id);
        if(!entries?.size)return;
        rows.push({id,name:N_stations[id].name,entries,suggested:station_complex_suggest(entries),configured:false});
    }
    cancel_pending_transfer();
    map.closePopup();
    stationOnly=stationOnly&&Number.isInteger(id);
    if(stationOnly)rows=rows.filter(r=>r.id===id);
    station_complex_editor = {rows, row:null, groups:[], stationOnly};
    var dialog=document.getElementById('station-complex-dialog');
    document.getElementById('station-complex-heading').textContent=stationOnly?'Edit: '+rows[0].name:'Station complexes';
    document.getElementById('station-complex-navigation').hidden=stationOnly;
    document.getElementById('station-complex-switch-note').hidden=stationOnly;
    document.getElementById('station-complex-search').value='';
    document.getElementById('station-complex-review').checked=id===undefined&&rows.some(r=>r.suggested.length>1||r.configured);
    station_complex_update_summary();
    station_complex_filter(id);
    if (!dialog.open) {
        if (typeof dialog.showModal==='function') dialog.showModal(); else dialog.setAttribute('open','');
    }
}
function station_complex_update_summary() {
    var rows=station_complex_editor.rows;
    document.getElementById('station-complex-summary').textContent =
        rows.filter(r=>r.suggested.length>1&&!r.configured).length+' suggested multi-corridor stations to review; '+rows.filter(r=>r.configured).length+' configured.';
}
function station_complex_filter(id) {
    var ed=station_complex_editor;if(!ed)return;
    var picker=document.getElementById('station-complex-station');
    var query=ed.stationOnly?'':document.getElementById('station-complex-search').value.trim().toLowerCase();
    var review=!ed.stationOnly&&document.getElementById('station-complex-review').checked;
    var old=id===undefined?picker.value:String(id);
    var rows=ed.rows.filter(r=>(!review||r.configured||r.suggested.length>1)&&
        (!query||r.name.toLowerCase().includes(query)||String(r.id)===query.replace(/^#/,'') ));
    picker.replaceChildren(...rows.map(r=>new Option(r.name+' (#'+r.id+') · '+(r.configured?'configured':r.suggested.length>1?'review '+r.suggested.length+' groups':'shared approaches'),r.id)));
    if(rows.some(r=>String(r.id)===old))picker.value=old;
    if(!ed.row||String(ed.row.id)!==picker.value)station_complex_select();
}
function station_complex_select() {
    var ed=station_complex_editor;if(!ed)return;
    var value=document.getElementById('station-complex-station').value,id=value===''?NaN:Number(value);
    ed.row=ed.rows.find(r=>r.id===id)||null;
    if(ed.row)ed.row.configured=!!N_stations[id].platform_groups?.length;
    ed.groups=ed.row?(ed.row.configured?station_complex_live_groups(N_stations[id],ed.row.entries):station_complex_suggest(ed.row.entries)):[];
    if (ed.row) {
        var assigned=new Set(ed.groups.flatMap(g=>g.services.map(s=>s.id)));
        for (var e of ed.row.entries.values()) if(!assigned.has(e.id)) ed.groups.push({name:e.name,level:0,services:[{id:e.id,name:e.name}]});
    }
    station_complex_render();
}
function station_complex_render() {
    var ed=station_complex_editor;if(!ed)return;
    station_complex_hide_approach_tools();
    var list=document.getElementById('station-complex-groups'), services=document.getElementById('station-complex-services');
    var layouts=document.getElementById('station-complex-layouts'),designs=document.getElementById('station-complex-designs');
    list.replaceChildren(); services.replaceChildren();layouts.replaceChildren();designs.replaceChildren();
    const assignmentArea=document.getElementById('station-complex-advanced-assignments'),assignmentRows=document.getElementById('station-complex-advanced-service-rows');
    assignmentArea.hidden=true;assignmentRows.replaceChildren();
    const groupControls=[],assignmentMemory=new Map();
    var status=document.getElementById('station-complex-status');
    status.textContent=ed.row?(ed.row.configured?'Saved groups loaded.':'Automatic layout. Suggested groups only; review before applying.'):'No multi-service station complexes yet.';
    document.getElementById('station-complex-apply').disabled=!ed.row;
    document.getElementById('station-complex-reset').disabled=!ed.row?.configured;
    document.getElementById('station-complex-add').disabled=!ed.row||ed.groups.length>=32;
    if(!ed.row)return;
    ed.groups.forEach((g,i)=>{
        var row=document.createElement('label');row.className='complex-group';
        var number=document.createElement('span');number.textContent='Group '+(i+1);
        var name=document.createElement('input');name.type='text';name.maxLength=80;name.value=g.name;
        name.setAttribute('aria-label','Group '+(i+1)+' name');
        $(name).on('input change',()=>services.querySelectorAll('select[data-service-id]').forEach(s=>{if(s.options[i])s.options[i].textContent=name.value||'Group '+(i+1);}));
        var level=document.createElement('select');level.setAttribute('aria-label','Group '+(i+1)+' relative level');
        for(var v=-3;v<=3;v++)level.add(new Option(v===0?'Level 0':('Level '+(v>0?'+':'')+v),v));
        level.value=String(g.level);
        row.append(number,name,level);list.append(row);
        var layoutRow=document.createElement('label');layoutRow.className='complex-service';
        var groupLabel=document.createElement('span');groupLabel.textContent=g.name;
        $(name).on('input change',()=>groupLabel.textContent=name.value||'Group '+(i+1));
        var layout=document.createElement('select');layout.setAttribute('aria-label','Group '+(i+1)+' terminal layout');
        for(var [key,caption] of Object.entries(STATION_TERMINAL_LAYOUTS))layout.add(new Option(caption,key));
        layout.value=station_complex_terminal_layout(g.terminalLayout);
        layoutRow.append(groupLabel,layout);layouts.append(layoutRow);
        var d=g.design||{platform:'auto',tracks:0,labels:[],bearing:null,offset:0,length:0};
        var panel=document.createElement('fieldset');panel.className='complex-design';
        var legend=document.createElement('legend');legend.textContent=g.name;
        $(name).on('input change',()=>legend.textContent=name.value||'Group '+(i+1));panel.append(legend);
        function field(caption,key,control){
            var label=document.createElement('label');label.textContent=caption;
            control.dataset.designKey=key;control.setAttribute('aria-label','Group '+(i+1)+' '+caption);
            label.append(control);panel.append(label);return control;
        }
        function choose(caption,key,items,value){
            var control=document.createElement('select');for(var [k,v] of items)control.add(new Option(v,k));
            control.value=String(value);return field(caption,key,control);
        }
        const platform=choose('Platform type','platform',Object.entries(STATION_PLATFORMS),d.platform);
        choose('Platform height','height',Object.entries(STATION_PLATFORM_HEIGHTS),d.height||'auto');
        choose('Station environment','environment',Object.entries(STATION_ENVIRONMENTS),d.environment||'auto');
        const terminalPosition=choose('Terminating track position','terminalPosition',Object.entries(STATION_TERMINAL_POSITIONS),d.terminalPosition||'auto');
        const terminalContinuation=choose('Terminating tracks beyond station','terminalContinuation',Object.entries(STATION_TERMINAL_CONTINUATIONS),d.terminalContinuation||'auto');
        const tracks=choose('Physical tracks','tracks',[[0,'Automatic'],...Array.from({length:STATION_ADVANCED_MAX},(_,i)=>[i+1,(i+1)+' track'+(i?'s':'')])],d.tracks);
        var labels=document.createElement('input');labels.placeholder='e.g. 7, 8';labels.maxLength=107;labels.value=d.labels.join(', ');field('Track numbers / labels','labels',labels);
        function numericField(caption,key,value,min,max,placeholder){
            var control=document.createElement('input');control.type='number';control.min=min;control.max=max;control.step=1;
            control.placeholder=placeholder;control.value=value===null?'':value;return field(caption,key,control);
        }
        numericField('Platform length (m)','length',d.length||null,20,300,'Automatic');
        const bearing=numericField('Station bearing (°)','bearing',d.bearing,0,359,'Automatic (route)');
        numericField('Lateral offset (m)','offset',d.offset,-100,100,'0');
        const advanced=document.createElement('div');advanced.className='complex-advanced';panel.append(advanced);
        let savedEnds=d.advanced?.ends.map(e=>e.slice())||[],savedGaps=d.advanced?.gaps.slice()||null;
        function captureTrackRows(){
            if(!advanced.querySelector('[data-track-end]'))return;
            savedEnds=[...advanced.querySelectorAll('.complex-track-row')].map(row=>[...row.querySelectorAll('select')].map(c=>c.value));
            savedGaps=[...advanced.querySelectorAll('[data-track-gap]:checked')].map(c=>Number(c.dataset.trackGap));
        }
        function trackLabel(i){const names=labels.value.split(',').map(v=>v.trim());return names[i-1]||String(i);}
        function refreshTrackRows(){
            captureTrackRows();advanced.replaceChildren();
            const on=layout.value==='advanced';advanced.hidden=!on;
            terminalPosition.disabled=terminalContinuation.disabled=platform.disabled=on;
            if(!on){for(const opt of tracks.options)opt.disabled=Number(opt.value)>4;return;}
            for(const opt of tracks.options)opt.disabled=opt.value==='0';
            if(!Number(tracks.value))tracks.value='2';
            // Leave bearing blank as "Automatic (route)" so Apply can derive it.
            terminalPosition.value=terminalContinuation.value=platform.value='auto';
            const n=Number(tracks.value),note=document.createElement('p');
            note.textContent='Facing the station bearing: tracks are numbered left to right. End A is behind you; End B is ahead. Auto connects a used end, or adds buffers at an unused end. Open rail is unconnected. Merge joins another connected track beyond the platform.';advanced.append(note);
            const shapeButton=document.createElement('button');shapeButton.type='button';shapeButton.dataset.approachGroup=String(i);
            shapeButton.textContent='Check & auto-shape approaches';
            shapeButton.addEventListener('click',()=>{
                const draft=station_complex_read_draft(false),group=draft?.[i];
                if(!group?.services.length){$('#station-complex-status').text('Choose valid track settings and assign services to this group first.');return;}
                $('#station-complex-status').text(group.name+': Choose an approach to preview or reshape.');
                station_complex_offer_approaches(group,true);
                document.getElementById('station-complex-approach-tools').scrollIntoView?.({block:'nearest'});
            });advanced.append(shapeButton);
            for(let k=0;k<n;k++){
                const row=document.createElement('div');row.className='complex-track-row';const label=document.createElement('span');label.textContent='Track '+trackLabel(k+1);row.append(label);
                for(let side=0;side<2;side++){
                    const select=document.createElement('select');select.dataset.trackEnd=String(k)+':'+side;
                    select.setAttribute('aria-label','Track '+trackLabel(k+1)+' end '+(side?'B':'A'));
                    for(const [v,t] of [['auto','Auto'],['buffer','Buffer'],['open','Open rail'],...Array.from({length:n},(_,j)=>j===k?null:['merge:'+(j+1),'Merge into '+trackLabel(j+1)]).filter(Boolean)])select.add(new Option((side?'B: ':'A: ')+t,v));
                    if(savedEnds[k]&&[...select.options].some(o=>o.value===savedEnds[k][side]))select.value=savedEnds[k][side];row.append(select);
                }
                advanced.append(row);
            }
            const deckText=document.createElement('span');deckText.textContent='Platform locations (choose the gaps or outside edges)';advanced.append(deckText);
            const gaps=document.createElement('div');gaps.className='complex-gaps';
            for(let j=0;j<=n;j++){
                const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.dataset.trackGap=String(j);
                check.checked=savedGaps&&j<=savedEnds.length?savedGaps.includes(j):n===1?j===1:j%2===1;label.append(check,document.createTextNode(j===0?'Left of '+trackLabel(1):j===n?'Right of '+trackLabel(n):trackLabel(j)+' / '+trackLabel(j+1)));gaps.append(label);
            }
            advanced.append(gaps);
        }
        groupControls.push({layout,tracks,trackLabel,advanced});
        for(const control of [layout,tracks,labels])$(control).on('change',()=>{refreshTrackRows();refreshAssignments();});
        refreshTrackRows();designs.append(panel);
    });
    for(var e of ed.row.entries.values()){
        var row=document.createElement('label');row.className='complex-service';
        var label=document.createElement('span');label.textContent=e.name+(e.served?'':' (passes through)');
        var select=document.createElement('select');select.setAttribute('aria-label',e.name+' platform group');
        select.dataset.serviceId=String(e.id);
        ed.groups.forEach((g,i)=>select.add(new Option(g.name,i)));
        select.value=String(ed.groups.findIndex(g=>g.services.some(s=>s.id===e.id)));
        row.append(label,select);services.append(row);
        const group=ed.groups[Number(select.value)],saved=group?.services.find(s=>s.id===e.id)?.tracks;
        if(saved)assignmentMemory.set(e.id,{group:Number(select.value),values:saved.slice()});
        $(select).on('change',refreshAssignments);
    }
    function refreshAssignments(){
        for(const row of assignmentRows.querySelectorAll('[data-advanced-service]')){
            const id=Number(row.dataset.advancedService);assignmentMemory.set(id,{group:Number(row.dataset.group),values:[...row.querySelectorAll('select')].map(c=>Number(c.value))});
        }
        assignmentRows.replaceChildren();
        for(const sel of services.querySelectorAll('select[data-service-id]')){
            const id=Number(sel.dataset.serviceId),g=Number(sel.value),control=groupControls[g],entry=ed.row.entries.get(id),line=N_lines[id];
            if(control?.layout.value!=='advanced')continue;
            const row=document.createElement('div');row.className='complex-track-row';row.dataset.advancedService=String(id);row.dataset.group=String(g);
            const title=document.createElement('span');title.textContent=entry.name;row.append(title);
            const previous=assignmentMemory.get(id),n=Number(control.tracks.value);
            for(let dir=0;dir<2;dir++){
                const select=document.createElement('select');select.dataset.trackDirection=String(dir);
                const word=dir?'Reverse':'Forward',path=line.draw_map||[];
                const first=N_stations[path[dir?path.length-1:0]]?.name,last=N_stations[path[dir?0:path.length-1]]?.name;
                select.setAttribute('aria-label',entry.name+' '+word+' track');select.title=word+(first&&last?': '+first+' to '+last:'');
                select.add(new Option(word+': '+(loop_allows(line,!!dir)?'Choose track':'Unavailable'),0));
                if(loop_allows(line,!!dir))for(let k=1;k<=n;k++)select.add(new Option(word+': '+control.trackLabel(k),k));else select.disabled=true;
                if(previous?.group===g&&previous.values[dir]<=n&&loop_allows(line,!!dir))select.value=String(previous.values[dir]);
                const field=document.createElement('label'),destination=document.createElement('small');
                destination.textContent=word+(last?' to '+last:'');field.append(destination,select);row.append(field);
            }
            assignmentRows.append(row);
        }
        assignmentArea.hidden=!assignmentRows.children.length;
    }
    refreshAssignments();
}
// Capture the actual visible form before saving or rerendering it. A
// programmatic selection, autofill or missed DOM event must never silently
// restore the earlier draft. Preserve existing service order on no-op Apply.
function station_complex_read_draft(resolveBearing=true) {
    var ed=station_complex_editor;
    if(!ed?.row)return null;
    var rows=[...document.querySelectorAll('#station-complex-groups .complex-group')];
    var selections=[...document.querySelectorAll('#station-complex-services select[data-service-id]')],layouts=[...document.querySelectorAll('#station-complex-layouts select')];
    if(rows.length!==ed.groups.length||layouts.length!==rows.length||selections.length!==ed.row.entries.size)return null;
    var designRows=[...document.querySelectorAll('#station-complex-designs .complex-design')];
    if(designRows.length!==rows.length)return null;
    var groups=[], assignments=new Map(), seen=new Set();
    for(var row of rows){
        var name=row.querySelector('input'), level=row.querySelector('select');
        if(!name||!level||level.value===''||!Number.isInteger(Number(level.value))||Math.abs(Number(level.value))>3)return null;
        var mode=layouts[groups.length].value;if(!Object.hasOwn(STATION_TERMINAL_LAYOUTS,mode))return null;
        var values=Object.fromEntries([...designRows[groups.length].querySelectorAll('[data-design-key]')].map(c=>[c.dataset.designKey,c.value]));
        var d={platform:values.platform,...(values.height==='auto'?{}:{height:values.height}),...(values.environment==='auto'?{}:{environment:values.environment}),...(values.terminalPosition==='auto'?{}:{terminalPosition:values.terminalPosition}),...(values.terminalContinuation==='auto'?{}:{terminalContinuation:values.terminalContinuation}),tracks:Number(values.tracks),labels:values.labels.split(',').map(v=>v.trim()).filter(Boolean),
            bearing:values.bearing===''?null:Number(values.bearing),offset:Number(values.offset),length:values.length===''?0:Number(values.length)};
        if(mode==='advanced'){
            const panel=designRows[groups.length];
            d.advanced={ends:[...panel.querySelectorAll('.complex-track-row')].map(row=>[...row.querySelectorAll('select')].map(c=>c.value)),gaps:[...panel.querySelectorAll('[data-track-gap]:checked')].map(c=>Number(c.dataset.trackGap))};
        }
        if(!Object.hasOwn(STATION_PLATFORM_HEIGHTS,values.height)||!Object.hasOwn(STATION_ENVIRONMENTS,values.environment)||!Object.hasOwn(STATION_TERMINAL_POSITIONS,values.terminalPosition)||!Object.hasOwn(STATION_TERMINAL_CONTINUATIONS,values.terminalContinuation)||!station_design_valid(d)||values.tracks===''||values.offset==='')return null;
        var custom=d.advanced||d.platform!=='auto'||d.height||d.environment||d.terminalPosition||d.terminalContinuation||d.tracks||d.labels.length||d.bearing!==null||d.offset||d.length;
        groups.push({name:name.value,level:Number(level.value),...(mode!=='auto'?{terminalLayout:mode}:{}),...(custom?{design:d}:{}),services:[]});
    }
    for(var select of selections){
        var id=Number(select.dataset.serviceId), group=Number(select.value);
        if(!ed.row.entries.has(id)||assignments.has(id)||select.value===''||
            !Number.isInteger(group)||group<0||group>=groups.length)return null;
        assignments.set(id,group);
    }
    function assign(e){
        const group=groups[assignments.get(e.id)],row=document.querySelector('[data-advanced-service="'+e.id+'"]');
        group.services.push({id:e.id,name:e.name,...(group.design?.advanced?{tracks:row?[...row.querySelectorAll('select')].map(c=>Number(c.value)):[0,0]}:{})});
        seen.add(e.id);
    }
    ed.groups.forEach((g,i)=>g.services.forEach(s=>{
        if(assignments.get(s.id)===i&&!seen.has(s.id))assign(ed.row.entries.get(s.id));
    }));
    for(var e of ed.row.entries.values())if(!seen.has(e.id))assign(e);
    // Resolve blank bearings in Advanced groups from route geometry.
    for(var g of resolveBearing?groups:[]){
        if(g.terminalLayout!=='advanced'||!g.design?.advanced)continue;
        if(g.design.bearing===null){
            var auto=station_complex_group_bearing(ed.row.id,g.services.map(s=>s.id));
            if(auto.ok)g.design.bearing=auto.bearing;
        }
    }
    return groups;
}

// Offer individual arrival/departure sections, identified by the same tangent
// test that produced the warning. Do not guess which perpendicular corridor
// the player intends to keep, or modify geometry until they explicitly apply.
function station_complex_report_layout_error(group,error){
    $('#station-complex-status').text(group.name+': '+error);
    station_complex_offer_approaches(group,false);
}
function station_complex_offer_approaches(group,showAll){
    const ed=station_complex_editor;
    station_complex_hide_approach_tools();
    if(group.terminalLayout!=='advanced'||!group.design?.advanced||!showAll&&group.design.bearing!==null)return;
    const auto=station_complex_group_bearing(ed.row.id,group.services.map(s=>s.id));
    if(!auto.conflict&&(!showAll||!auto.ok))return;
    // Do not let the perpendicular route pull the proposed platform axis
    // away from the compatible approaches. Average only the tangents that
    // already agree with the inferred corridor. In a completely ambiguous
    // group use the first assigned service as the explicit reference.
    const tangents=auto.perService.flatMap(s=>s.tangents);
    const tolerance=STATION_AUTO_BEARING_TOLERANCE;
    let compatible=tangents.filter(t=>station_complex_axis_diff(t,auto.axis)<=tolerance);
    if(!compatible.length)compatible=tangents.filter(t=>station_complex_axis_diff(t,tangents[0])<=tolerance);
    const sum=compatible.reduce((r,t)=>[r[0]+Math.cos(2*t*Math.PI/180),r[1]+Math.sin(2*t*Math.PI/180)],[0,0]);
    const axis=group.design.bearing!==null?station_complex_axis_deg(group.design.bearing):station_complex_axis_deg(Math.atan2(sum[1],sum[0])*90/Math.PI);
    const length=Math.max(0,...group.services.map(s=>drive3d_service_length(N_lines[s.id])));
    const half=Math.max((length+8)/2,(group.design.length||0)/2,20);
    const gaps=new Set(group.design.advanced.gaps),width=Array.from({length:group.design.tracks-1},(_,i)=>gaps.has(i+1)?8.24:BNSTrackStandard.trackSpacing).reduce((a,b)=>a+b,0);
    // Match the advanced model's 48%-of-edge fan reach. A generous
    // lateral transition allowance also covers outer platform berths.
    const lateral=width/2+Math.abs(group.design.offset||0)+BNSTrackStandard.trackSpacing/2;
    const minimumFirst=(half+Math.max(35,Math.sqrt(6*12*lateral)+12))/.48+8;
    const candidates=[];
    for(const service of auto.perService)for(const [side,angle] of [[-1,service.into],[1,service.out]]){
        if(angle===null)continue;
        const divergent=station_complex_axis_diff(angle,axis)>tolerance;
        if(!showAll&&!divergent)continue;
        const line=N_lines[service.id],target=track_alignment_station_approach(line,ed.row.id,side);
        const near=station_complex_point(line.draw_map[service.idx+side]),here=station_complex_point(ed.row.id);
        const shortLead=near&&here&&L.latLng(near.lat,near.lng).distanceTo(L.latLng(here.lat,here.lng))<minimumFirst;
        if(!target.error){
            const opposite=side<0?service.out:service.into;
            const guided=opposite!==null&&station_complex_axis_diff(opposite,axis)<=tolerance;
            const other=target.from===ed.row.id?target.to:target.from;
            const here=station_complex_point(ed.row.id),there=station_complex_point(other);
            const chord=here&&there?station_complex_bearing_between(here,there):null;
            // Use the direction of the other side of this same service, if
            // compatible, so a through train cannot be shaped into a reversal.
            const desired=guided?(opposite+(side<0?180:0))%360:(chord??(angle+(side<0?180:0))%360);
            const outward=station_complex_angle_diff(axis,desired)>90?axis+180:axis;
            target.shape={station:ed.row.id,other,outward,guided,platformLength:group.design.length||0,minimumFirst};
        }
        const label=service.name+' · '+(side<0?'Approach from previous stop':'Departure to next stop')+' ('+Math.round(station_complex_axis_deg(angle))+'° axis)';
        const route=target.error?'':alignment_anchor_name(target.from)+' → '+alignment_anchor_name(target.to);
        candidates.push({target,label:(route?label+' · '+route:label)+(showAll&&shortLead?' · short lead':'')+(showAll&&divergent?' · divergent':''),priority:Number(divergent)*2+Number(!!shortLead)});
    }
    if(showAll)candidates.sort((a,b)=>b.priority-a.priority);
    const select=$('#station-complex-approach-choice');
    candidates.forEach((item,i)=>select.append($('<option>').val(i).text(item.label+(item.target.error?' · unavailable':'')).prop('disabled',!!item.target.error)));
    const first=candidates.findIndex(item=>!item.target.error);
    select.val(first<0?'':String(first));
    const help='Suggested platform axis: '+axis.toFixed(1)+'°. Auto-shape previews a straight platform approach and a curved connection. Check it before saving, or shape it manually.';
    $('#station-complex-approach-help').text(first<0?'No independent approach can be edited here. '+[...new Set(candidates.map(item=>item.target.error))].join(' '):help+(candidates.some(item=>item.target.error)?' Unavailable sections must be edited in their existing track or travel path editor.':''));
    $('#station-complex-approach-tools').prop('hidden',false);
    $('#station-complex-shape-approach,#station-complex-auto-approach').prop('disabled',first<0).on('click',function(){
        const item=candidates[Number(select.val())];
        if(!item||item.target.error)return;
        const draft=station_complex_read_draft(false);
        if(!draft){$('#station-complex-status').text('Correct the invalid station settings before shaping an approach.');return;}
        const scroll=document.querySelector('#station-complex-dialog .complex-scroll');
        const suspended={editor:ed,draft,generation:game_generation,station:N_stations[ed.row.id],scroll:scroll.scrollTop};
        // Close the modal without the normal cancellation path. While the
        // track panel is active, map clicks must reach the waypoint editor.
        const dialog=document.getElementById('station-complex-dialog');
        if(typeof dialog.close==='function')dialog.close();else dialog.removeAttribute('open');
        station_complex_editor=null;
        station_complex_suspended_approach=suspended;
        if(!open_station_approach_alignment(item.target,this.id==='station-complex-auto-approach'))station_complex_return_from_approach(false);
    });
}

function station_complex_return_from_approach(saved){
    const suspended=station_complex_suspended_approach;
    close_track_alignment_panel();
    station_complex_suspended_approach=null;
    if(!suspended||suspended.generation!==game_generation||!can_start_game()||N_stations[suspended.editor.row.id]!==suspended.station||!suspended.station.active)return;
    const ed=suspended.editor,entries=station_complex_index().get(ed.row.id);
    if(!entries||entries.size!==ed.row.entries.size||[...entries.keys()].some(id=>!ed.row.entries.has(id))){
        station_complex_open(ed.row.id,ed.stationOnly);
        $('#station-complex-status').text('Services at this station changed. Review the refreshed groups before applying.');return;
    }
    ed.row.entries=entries;ed.groups=suspended.draft;station_complex_editor=ed;
    station_complex_render();
    const dialog=document.getElementById('station-complex-dialog');
    if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
    dialog.querySelector('.complex-scroll').scrollTop=suspended.scroll;
    $('#station-complex-status').text(saved?'Alignment saved. Review and apply your station groups.':'Returned to your station draft. Unapplied waypoints were discarded.');
    // Recheck the geometry, not the station save. More than one approach
    // may need adjustment, so make the next correction available immediately.
    for(const group of ed.groups.filter(g=>g.services.length)){
        const error=station_complex_layout_error(ed.row.id,group);
        if(error){station_complex_report_layout_error(group,error);break;}
    }
}

function initialize_station_complex_editor(){
    var dialog=document.getElementById('station-complex-dialog');
    L.DomEvent.disableClickPropagation(dialog);
    L.DomEvent.disableScrollPropagation(dialog);
    $('#station-complex-search').on('input',()=>station_complex_filter());
    $('#station-complex-review').on('change',()=>station_complex_filter());
    $('#station-complex-toggle').on('click',()=>station_complex_open());
    $(document).on('click','.station-complex-edit',function(e){e.stopPropagation();station_complex_open(Number(this.dataset.station),true);});
    $('#station-complex-station').on('change',station_complex_select);
    $('#station-complex-close').on('click',station_complex_close);
    $('#station-complex-dialog').on('cancel',function(e){e.preventDefault();station_complex_close();});
    $('#station-complex-dialog .complex-scroll').on('input change',station_complex_hide_approach_tools);
    $('#station-complex-add').on('click',()=>{
        var ed=station_complex_editor;if(!ed?.row||ed.groups.length>=32)return;
        var draft=station_complex_read_draft();
        if(!draft){
            $('#station-complex-status').text('Choose a valid level, platform design and group for each service. Track labels must match the selected track count.');return;
        }
        ed.groups=draft;
        ed.groups.push({name:'Group '+(ed.groups.length+1),level:0,services:[]});station_complex_render();
    });
    $('#station-complex-apply').on('click',()=>{
        var ed=station_complex_editor;if(!ed?.row)return;
        var draft=station_complex_read_draft();
        if(!draft){
            $('#station-complex-status').text('Choose a valid level, platform design and group for each service. Track labels must match the selected track count.');return;
        }
        var groups=draft.filter(g=>g.services.length).map(g=>({...g,name:g.name.trim()}));
        if(!station_complex_valid(groups)){
            $('#station-complex-status').text('Every occupied group needs a valid name.');return;
        }
        var placement=station_complex_placement_error(groups);
        if(placement){$('#station-complex-status').text(placement);return;}
        for(var g of groups){
            var error=station_complex_layout_error(ed.row.id,g);
            if(error){station_complex_report_layout_error(g,error);return;}
        }
        N_stations[ed.row.id].platform_groups=groups;
        N_stations[ed.row.id].generate_popup();
        // Refresh the applied station in place, preserving the current
        // search and review filter. Reload a detached draft from the save
        // so subsequent edits do not mutate the applied groups.
        ed.row.configured=!!groups.length;
        station_complex_update_summary();
        station_complex_filter(ed.row.id);
        station_complex_select();
        $('#station-complex-status').text(ed.stationOnly?'Groups applied. Continue editing or close.':'Groups applied. Select another station or continue editing.');
    });
    $('#station-complex-reset').on('click',()=>{
        var ed=station_complex_editor;if(!ed?.row)return;
        delete N_stations[ed.row.id].platform_groups;
        N_stations[ed.row.id].generate_popup();
        station_complex_close();
    });
}
