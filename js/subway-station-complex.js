// Passenger station IDs stay unchanged. These opt-in groups describe
// physical 3D corridor nodes, including services that pass without stopping.
var STATION_TERMINAL_LAYOUTS={
    auto:'Automatic',through:'Through station',single:'Single-track stub',
    double:'Two-track stub',triple:'Three-track stub (buffers)',open:'Service terminal (no buffers)',mixed:'Mixed through / terminal'
};
function station_complex_terminal_layout(value){return Object.hasOwn(STATION_TERMINAL_LAYOUTS,value)?value:'auto';}
var STATION_PLATFORMS={auto:'Automatic',side:'Side platforms',island:'Island platform(s)'};
var STATION_TERMINAL_POSITIONS={auto:'Automatic',center:'Center tracks',outer:'Outer tracks'};
var STATION_TERMINAL_CONTINUATIONS={auto:'Automatic',buffered:'End at buffers',merge:'Continue and merge (no buffers)'};
var STATION_PLATFORM_HEIGHTS={auto:'Automatic (service type)',low:'Low curb (approx. 14 in)',high:'High platform'};
var STATION_ENVIRONMENTS={auto:"Automatic",overground:"Overground",underground:"Underground",elevated:"Elevated",street:"Street running",open_cut:"Open cut"};
function station_design_valid(d){
    if(d===undefined)return true;
    return !!d&&typeof d==='object'&&!Array.isArray(d)&&
        Object.hasOwn(STATION_PLATFORMS,d.platform)&&(d.terminalPosition===undefined||Object.hasOwn(STATION_TERMINAL_POSITIONS,d.terminalPosition))&&(d.terminalContinuation===undefined||Object.hasOwn(STATION_TERMINAL_CONTINUATIONS,d.terminalContinuation))&&(d.height===undefined||Object.hasOwn(STATION_PLATFORM_HEIGHTS,d.height))&&(d.environment===undefined||Object.hasOwn(STATION_ENVIRONMENTS,d.environment))&&[0,1,2,3,4].includes(d.tracks)&&
        Array.isArray(d.labels)&&d.labels.length<=4&&
        (!d.labels.length||d.tracks===d.labels.length)&&
        d.labels.every(x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9-]{0,7}$/.test(x))&&
        new Set(d.labels.map(x=>x.toUpperCase())).size===d.labels.length&&
        (d.bearing===null||Number.isFinite(d.bearing)&&d.bearing>=0&&d.bearing<360)&&
        Number.isFinite(d.offset)&&Math.abs(d.offset)<=100&&(d.bearing!==null||d.offset===0)&&
        (d.length===0||Number.isInteger(d.length)&&d.length>=20&&d.length<=300);
}
function station_design_copy(d){return {...d,labels:[...d.labels]};}
function station_complex_copy_group(g){
    return {name:g.name,level:g.level,...(g.terminalLayout&&g.terminalLayout!=='auto'?{terminalLayout:g.terminalLayout}:{}),...(g.design?{design:station_design_copy(g.design)}:{}),services:g.services.map(s=>({...s}))};
}
// Interpret a group's actual route visits, not the station's name or
// service bullet. An end of one service need not be a physical dead end.
function station_complex_layout_error(station,group){
    var mode=station_complex_terminal_layout(group.terminalLayout);
    var d=group.design;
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
        var half=d=>d.tracks===1?0:d.tracks>=3?9:d.platform==='island'?4.12:2,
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
        g.name.length <= 80 && station_design_valid(g.design) && (g.terminalLayout===undefined||Object.hasOwn(STATION_TERMINAL_LAYOUTS,g.terminalLayout)) && Number.isInteger(g.level) && Math.abs(g.level) <= 3 &&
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
            info.set(node,{station:id,level:g.level,...(g.design?{design:station_design_copy(g.design)}:{}),...(!station_complex_layout_error(id,g)&&g.terminalLayout?{terminalLayout:g.terminalLayout}:{})});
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
function station_complex_open(id, stationOnly=false) {
    if (!can_start_game() || !N_game_started) return;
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
    var list=document.getElementById('station-complex-groups'), services=document.getElementById('station-complex-services');
    var layouts=document.getElementById('station-complex-layouts'),designs=document.getElementById('station-complex-designs');
    list.replaceChildren(); services.replaceChildren();layouts.replaceChildren();designs.replaceChildren();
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
        $(name).on('input change',()=>services.querySelectorAll('select').forEach(s=>{if(s.options[i])s.options[i].textContent=name.value||'Group '+(i+1);}));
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
        choose('Platform type','platform',Object.entries(STATION_PLATFORMS),d.platform);
        choose('Platform height','height',Object.entries(STATION_PLATFORM_HEIGHTS),d.height||'auto');
        choose('Station environment','environment',Object.entries(STATION_ENVIRONMENTS),d.environment||'auto');
        choose('Terminating track position','terminalPosition',Object.entries(STATION_TERMINAL_POSITIONS),d.terminalPosition||'auto');
        choose('Terminating tracks beyond station','terminalContinuation',Object.entries(STATION_TERMINAL_CONTINUATIONS),d.terminalContinuation||'auto');
        choose('Physical tracks','tracks',[[0,'Automatic'],[1,'1 track'],[2,'2 tracks'],[3,'3 tracks'],[4,'4 tracks']],d.tracks);
        var labels=document.createElement('input');labels.placeholder='e.g. 7, 8';labels.maxLength=35;labels.value=d.labels.join(', ');field('Track numbers / labels','labels',labels);
        function numericField(caption,key,value,min,max,placeholder){
            var control=document.createElement('input');control.type='number';control.min=min;control.max=max;control.step=1;
            control.placeholder=placeholder;control.value=value===null?'':value;return field(caption,key,control);
        }
        numericField('Platform length (m)','length',d.length||null,20,300,'Automatic');
        numericField('Station bearing (°)','bearing',d.bearing,0,359,'Automatic');
        numericField('Lateral offset (m)','offset',d.offset,-100,100,'0');
        designs.append(panel);
    });
    for(var e of ed.row.entries.values()){
        var row=document.createElement('label');row.className='complex-service';
        var label=document.createElement('span');label.textContent=e.name+(e.served?'':' (passes through)');
        var select=document.createElement('select');select.setAttribute('aria-label',e.name+' platform group');
        select.dataset.serviceId=String(e.id);
        ed.groups.forEach((g,i)=>select.add(new Option(g.name,i)));
        select.value=String(ed.groups.findIndex(g=>g.services.some(s=>s.id===e.id)));
        row.append(label,select);services.append(row);
    }
}
// Capture the actual visible form before saving or rerendering it. A
// programmatic selection, autofill or missed DOM event must never silently
// restore the earlier draft. Preserve existing service order on no-op Apply.
function station_complex_read_draft() {
    var ed=station_complex_editor;
    if(!ed?.row)return null;
    var rows=[...document.querySelectorAll('#station-complex-groups .complex-group')];
    var selections=[...document.querySelectorAll('#station-complex-services select')],layouts=[...document.querySelectorAll('#station-complex-layouts select')];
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
        if(!Object.hasOwn(STATION_PLATFORM_HEIGHTS,values.height)||!Object.hasOwn(STATION_ENVIRONMENTS,values.environment)||!Object.hasOwn(STATION_TERMINAL_POSITIONS,values.terminalPosition)||!Object.hasOwn(STATION_TERMINAL_CONTINUATIONS,values.terminalContinuation)||!station_design_valid(d)||values.tracks===''||values.offset==='')return null;
        var custom=d.platform!=='auto'||d.height||d.environment||d.terminalPosition||d.terminalContinuation||d.tracks||d.labels.length||d.bearing!==null||d.offset||d.length;
        groups.push({name:name.value,level:Number(level.value),...(mode!=='auto'?{terminalLayout:mode}:{}),...(custom?{design:d}:{}),services:[]});
    }
    for(var select of selections){
        var id=Number(select.dataset.serviceId), group=Number(select.value);
        if(!ed.row.entries.has(id)||assignments.has(id)||select.value===''||
            !Number.isInteger(group)||group<0||group>=groups.length)return null;
        assignments.set(id,group);
    }
    function assign(e){
        groups[assignments.get(e.id)].services.push({id:e.id,name:e.name});
        seen.add(e.id);
    }
    ed.groups.forEach((g,i)=>g.services.forEach(s=>{
        if(assignments.get(s.id)===i&&!seen.has(s.id))assign(ed.row.entries.get(s.id));
    }));
    for(var e of ed.row.entries.values())if(!seen.has(e.id))assign(e);
    return groups;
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
            if(error){$('#station-complex-status').text(g.name+': '+error);return;}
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
