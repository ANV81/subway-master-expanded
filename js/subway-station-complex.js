// Passenger station IDs stay unchanged. These opt-in groups describe
// physical 3D corridor nodes, including services that pass without stopping.
function station_complex_valid(groups) {
    if (!Array.isArray(groups) || groups.length > 32) return false;
    var seen = new Set();
    return groups.every(g => g && typeof g.name === 'string' && g.name.trim().length > 0 &&
        g.name.length <= 80 && Number.isInteger(g.level) && Math.abs(g.level) <= 3 &&
        Array.isArray(g.services) && g.services.length > 0 && g.services.every(s => {
            if (!s || !Number.isInteger(s.id) || s.id < 0 || typeof s.name !== 'string' ||
                !s.name || seen.has(s.id)) return false;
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
    return (station.platform_groups || []).map(g => ({name:g.name,level:g.level,
        services:g.services.filter(s => entries.get(s.id)?.name === s.name).map(s=>({...s}))
    })).filter(g => g.services.length);
}

// A station popup reports the applied layout, not the editor's draft or
// inferred suggestions. Include passing services and unassigned branches.
function station_complex_popup_summary(station) {
    var configured=!!station.platform_groups?.length;
    var automatic='<div class="station-platform-summary"><strong>Platforms: </strong>Automatic</div>';
    // Most unconfigured interchanges already have two stopping services.
    // Only scan route paths when pass-throughs or saved assignments matter.
    if(!configured&&station.lines.length>=2)return automatic;
    var entries=new Map();
    for(var line of N_lines){
        if(!line||line.name==='N/A'||!Array.isArray(line.draw_map)||!line.draw_map.includes(station.id))continue;
        entries.set(line.id,{id:line.id,name:line.name,served:line.stations.includes(station.id)});
        if(!configured&&entries.size>=2)return automatic;
    }
    if(!configured)return '';
    var groups=station_complex_live_groups(station,entries),assigned=new Set(groups.flatMap(g=>g.services.map(s=>s.id)));
    var independent=[...entries.values()].filter(e=>!assigned.has(e.id));
    var html='<div class="station-platform-summary"><strong>Platforms: </strong>'+groups.length+
        (groups.length===1?' saved group':' saved groups')+(independent.length?' · '+independent.length+' independent':'')+
        '<div class="station-platform-groups">';
    function service_label(s){
        var e=entries.get(s.id);
        return encode_line_text(s.name+(e?.served?'':' (passes through)'));
    }
    function group_row(name,level,services,unassigned){
        return '<div class="station-platform-group'+(unassigned?' station-platform-independent':'')+'">'+
            '<div class="station-platform-heading"><strong>'+encode_line_text(name)+'</strong><span>Level '+
            (level>0?'+':'')+level+'</span></div><div class="station-platform-services">'+services.map(service_label).join(', ')+'</div></div>';
    }
    for(var g of groups)html+=group_row(g.name,g.level,g.services,false);
    for(var e of independent)html+=group_row('Independent',0,[e],true);
    if(!groups.length&&!independent.length)html+='<div class="station-platform-services">No active service assignments</div>';
    return html+'</div></div>';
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
            info.set(node,{station:id,level:g.level});
            for (var s of g.services) nodes.set(s.id,node);
        }
    }
    return {node:(id,service)=>aliases.get(id)?.get(service)??id,info};
}

// The editor is transactional: its draft never changes a save until Apply.
var station_complex_editor = null;
function station_complex_is_open() {return !!station_complex_editor;}
function station_complex_close() {
    var dialog = document.getElementById('station-complex-dialog');
    if (dialog?.open) {
        if (typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
    }
    station_complex_editor = null;
}
function station_complex_open(id) {
    if (!can_start_game() || !N_game_started) return;
    var rows = station_complex_audit();
    if (Number.isInteger(id) && !rows.some(r=>r.id===id)) return;
    cancel_pending_transfer();
    map.closePopup();
    station_complex_editor = {rows, row:null, groups:[]};
    var dialog=document.getElementById('station-complex-dialog');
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
    var query=document.getElementById('station-complex-search').value.trim().toLowerCase();
    var review=document.getElementById('station-complex-review').checked;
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
    ed.groups=ed.row?(ed.row.configured?station_complex_live_groups(N_stations[id],ed.row.entries):station_complex_suggest(ed.row.entries)):[];
    if (ed.row) {
        var assigned=new Set(ed.groups.flatMap(g=>g.services.map(s=>s.id)));
        for (var e of ed.row.entries.values()) if(!assigned.has(e.id)) ed.groups.push({name:e.name,level:0,services:[{id:e.id,name:e.name}]});
    }
    station_complex_render();
}
function station_complex_render() {
    var ed=station_complex_editor;if(!ed)return;
    var list=document.getElementById('station-complex-groups'), services=document.getElementById('station-complex-services');
    list.replaceChildren(); services.replaceChildren();
    var status=document.getElementById('station-complex-status');
    status.textContent=ed.row?(ed.row.configured?'Saved groups loaded.':'Suggested groups only; review before applying.'):'No multi-service station complexes yet.';
    document.getElementById('station-complex-apply').disabled=!ed.row;
    document.getElementById('station-complex-reset').disabled=!ed.row?.configured;
    document.getElementById('station-complex-add').disabled=!ed.row||ed.groups.length>=32;
    if(!ed.row)return;
    ed.groups.forEach((g,i)=>{
        var row=document.createElement('label');row.className='complex-group';
        var number=document.createElement('span');number.textContent='Group '+(i+1);
        var name=document.createElement('input');name.type='text';name.maxLength=80;name.value=g.name;
        name.setAttribute('aria-label','Group '+(i+1)+' name');
        name.addEventListener('input',()=>{g.name=name.value;services.querySelectorAll('select').forEach(s=>{if(s.options[i])s.options[i].textContent=g.name||'Group '+(i+1);});});
        var level=document.createElement('select');level.setAttribute('aria-label','Group '+(i+1)+' relative level');
        for(var v=-3;v<=3;v++)level.add(new Option(v===0?'Level 0':('Level '+(v>0?'+':'')+v),v));
        level.value=String(g.level);level.addEventListener('change',()=>g.level=Number(level.value));
        row.append(number,name,level);list.append(row);
    });
    for(var e of ed.row.entries.values()){
        var row=document.createElement('label');row.className='complex-service';
        var label=document.createElement('span');label.textContent=e.name+(e.served?'':' (passes through)');
        var select=document.createElement('select');select.setAttribute('aria-label',e.name+' platform group');
        ed.groups.forEach((g,i)=>select.add(new Option(g.name,i)));
        select.value=String(ed.groups.findIndex(g=>g.services.some(s=>s.id===e.id)));
        select.addEventListener('change',()=>{
            ed.groups.forEach(g=>g.services=g.services.filter(s=>s.id!==e.id));
            ed.groups[Number(select.value)].services.push({id:e.id,name:e.name});
        });
        row.append(label,select);services.append(row);
    }
}
function initialize_station_complex_editor(){
    var dialog=document.getElementById('station-complex-dialog');
    L.DomEvent.disableClickPropagation(dialog);
    L.DomEvent.disableScrollPropagation(dialog);
    $('#station-complex-search').on('input',()=>station_complex_filter());
    $('#station-complex-review').on('change',()=>station_complex_filter());
    $('#station-complex-toggle').on('click',()=>station_complex_open());
    $(document).on('click','.station-complex-edit',function(e){e.stopPropagation();station_complex_open(Number(this.dataset.station));});
    $('#station-complex-station').on('change',station_complex_select);
    $('#station-complex-close').on('click',station_complex_close);
    $('#station-complex-dialog').on('cancel',function(e){e.preventDefault();station_complex_close();});
    $('#station-complex-add').on('click',()=>{
        var ed=station_complex_editor;if(!ed||ed.groups.length>=32)return;
        ed.groups.push({name:'Group '+(ed.groups.length+1),level:0,services:[]});station_complex_render();
    });
    $('#station-complex-apply').on('click',()=>{
        var ed=station_complex_editor;if(!ed?.row)return;
        var groups=ed.groups.filter(g=>g.services.length).map(g=>({...g,name:g.name.trim()}));
        if(!station_complex_valid(groups)){
            $('#station-complex-status').text('Every occupied group needs a valid name.');return;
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
        $('#station-complex-status').text('Groups applied. Select another station or continue editing.');
    });
    $('#station-complex-reset').on('click',()=>{
        var ed=station_complex_editor;if(!ed?.row)return;
        delete N_stations[ed.row.id].platform_groups;
        N_stations[ed.row.id].generate_popup();
        station_complex_close();
    });
}
