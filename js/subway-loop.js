// Ordered service itineraries. Passenger stops stay unique in line.stations;
// a service may traverse a physical point/edge any number of times.
var loop_editor = {open: false, points: [], terminals: [], selected: -1, preview: null};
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
function set_loop_path(line, value) {
    var error = !line || line.name === 'N/A' ? 'Choose a service.' : loop_validate(line,value,N_stations);
    if (error) return error;
    line.loop_path = loop_copy(value);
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
// A removed stop can remain a geometric pass-through. A deleted station is
// converted to a geometry-only point by the station deletion handler.
function loop_repair_path(line) {
    if (!line.loop_path) return;
    var points = line.loop_path.points, served = new Set(line.stations);
    if (served.size < 2) {line.loop_path = null; return;}
    // If a circular route loses its chosen start, rotate rather than open it.
    if (loop_points_equal(points[0],points[points.length-1]) && !served.has(points[0])) {
        var cycle = points.slice(0,-1);
        var first = cycle.findIndex(function(p){return served.has(p);});
        if (first >= 0) points = cycle.slice(first).concat(cycle.slice(0,first),[cycle[first]]);
    } else {
        while (points.length && !served.has(points[0])) points.shift();
        while (points.length && !served.has(points[points.length-1])) points.pop();
    }
    line.loop_path.points = points.filter(function(p,i){return !i || !loop_points_equal(p,points[i-1]);});
    if(line.loop_path.terminals)line.loop_path.terminals=line.loop_path.terminals.filter(function(id){return served.has(id);});
    if (loop_validate(line,line.loop_path,N_stations)) line.loop_path = null;
}
function loop_station_deleted(station) {
    var position = station.marker.getLatLng(), coord = {lat:position.lat,lng:position.lng};
    N_lines.forEach(function(line) {
        if (!line.loop_path) return;
        line.loop_path.points = line.loop_path.points.map(function(p){return p === station.id ? coord : p;});
    });
}
function loop_insert_station(line, station_id) {
    if (!line.loop_path) return;
    var points = line.loop_path.points;
    if (points.includes(station_id)) return;
    var pos = N_stations[station_id].marker.getLatLng(), best = Infinity, index = 0;
    function latlng(p) {return Number.isInteger(p) ? N_stations[p].marker.getLatLng() : L.latLng(p);}
    // Select a physical edge, not a visit. All traversals of the same edge
    // receive the new stop, including the reverse traversal of a balloon stem.
    for (var i=1;i<points.length;i++) {
        var a=latlng(points[i-1]), b=latlng(points[i]);
        var cost=a.distanceTo(pos)+pos.distanceTo(b)-a.distanceTo(b);
        if (cost < best) {best=cost;index=i;}
    }
    if (!index) return;
    var u=points[index-1],v=points[index];
    // A station built on an explicitly shared edge also subdivides that
    // geometry on other explicit itineraries, without adding a service stop.
    N_lines.forEach(function(other){
        if(!other.loop_path)return;
        var path=other.loop_path.points,updated=[path[0]];
        for(var j=1;j<path.length;j++){
            if(loop_same_edge(path[j-1],path[j],u,v))updated.push(station_id);
            updated.push(path[j]);
        }
        other.loop_path.points=updated;
    });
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

// ---- Editor ----
function loop_is_open() {return loop_editor.open;}
function loop_selected_line() {
    var val=$('#loop-line').val(); return val===null||val===''?null:N_lines[Number(val)];
}
function loop_status(message) {$('#loop-status').text(message);}
function loop_point_label(point,line) {
    if (Number.isInteger(point)) return N_stations[point].name + (line.has_station(point)?'':' (pass-through)');
    return 'Track point ' + Number(point.lat.toFixed(5)) + ', ' + Number(point.lng.toFixed(5));
}
function loop_clear_preview() {
    if (loop_editor.preview) {map.removeLayer(loop_editor.preview);loop_editor.preview=null;}
}
function loop_preview() {
    loop_clear_preview();
    if (!loop_editor.open) return;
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
    if (!line) {loop_clear_preview();$('#loop-apply,#loop-clear,#loop-close-circle,#loop-return,#loop-revisit,#loop-remove,#loop-up,#loop-down,#loop-split,#loop-move,#loop-terminal').prop('disabled',true);return;}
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
    $('#loop-apply').prop('disabled',!!loop_validate(line,{points:points,direction:$('#loop-direction').val(),terminals:loop_editor.terminals},N_stations));
    $('#loop-count').text(points.length+' travel points · '+line.stations.length+' unique stops');
    loop_preview();
}
function loop_load_draft() {
    var line=loop_selected_line();
    loop_editor.points=line?(line.loop_path?loop_copy(line.loop_path.points):line.draw_map.map(loop_point_from_id)):[];
    loop_editor.selected=loop_editor.points.length-1;
    loop_editor.terminals=line&&line.loop_path?loop_copy(line.loop_path.terminals||[]):[];
    $('#loop-direction').val(line&&line.loop_path?line.loop_path.direction:'both');
    $('#loop-map-mode').val('insert');
    loop_refresh();loop_fill_reference();
    loop_status(line&&line.loop_path?'Saved itinerary loaded. Select a point to edit it.':line&&line.track_alignments.length?'Current aligned tracks loaded. Applying fixes this itinerary; restore automatic route to reactivate alignment locks.':'Select a point, then insert track points or close the circuit.');
}
function loop_open() {
    if (!can_start_game()||!N_game_started) return;
    trip_trace_close();close_track_alignment_panel();close_express_panel();close_edit_line_panel();close_connector_panel();close_delete_line_panel();
    $('#custom-line-options').hide();N_custom_line_shown=false;
    N_transfer_state=0;N_transfer_origin=N_transfer_end=-1;map.closePopup();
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
    loop_clear_preview();loop_editor.open=false;loop_editor.points=[];loop_editor.terminals=[];loop_editor.selected=-1;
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
    ref.draw_map.forEach(function(p,i){
        var label=(i+1)+'. '+loop_point_label(loop_point_from_id(p),line);
        from.append($('<option>').val(i).text(label));to.append($('<option>').val(i).text(label));
    });
    to.val(String(ref.draw_map.length-1));
    $('#loop-reference-wrap').prop('disabled',!loop_is_closed(ref)).prop('checked',false);
}
function loop_copy_reference() {
    var value=$('#loop-reference').val(), ref=value===null?null:N_lines[Number(value)];
    if(!ref)return;
    var a=Number($('#loop-reference-from').val()),b=Number($('#loop-reference-to').val()), n=ref.draw_map.length;
    if(a===b||a<0||b<0||a>=n||b>=n){loop_status('Choose two different reference occurrences.');return;}
    var path;
    if($('#loop-reference-wrap').prop('checked')&&loop_is_closed(ref)){
        // Follow the alternative arc through the saved sequence seam.
        if(a<b) path=ref.draw_map.slice(0,a+1).reverse().concat(ref.draw_map.slice(b,n-1).reverse());
        else path=ref.draw_map.slice(a,n).concat(ref.draw_map.slice(1,b+1));
    }else{
        path=ref.draw_map.slice(Math.min(a,b),Math.max(a,b)+1);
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
    $('#loop-clear').on('click',function(){clear_loop_path(loop_selected_line());loop_load_draft();loop_status('Automatic route restored.');});
    $('#loop-apply').on('click',function(){
        var line=loop_selected_line(), value={direction:$('#loop-direction').val(),points:loop_editor.points};
        if(loop_editor.terminals.length)value.terminals=loop_editor.terminals;
        var error=set_loop_path(line,value);
        if(error){loop_status(error);return;}
        loop_load_draft();loop_status('Travel path saved. Served stations and transfers are unchanged.');
    });
});
