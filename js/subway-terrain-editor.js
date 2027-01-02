/* Transactional route-terrain editor. The preview follows the existing
 * sampled route, with no passenger/waypoint edits or extra station markers. */
var drive3d_terrain_editor=null;
var drive3d_terrain_marker=null;
function drive3d_terrain_signature(line){return line?JSON.stringify([line.draw_map,line.stations,line.drive_fleet]):'';}
function drive3d_terrain_remove_marker(){
    if(drive3d_terrain_marker){map.removeLayer(drive3d_terrain_marker);drive3d_terrain_marker=null;}
}
function drive3d_terrain_close(){
    drive3d_terrain_remove_marker();
    drive3d_terrain_editor=null;
    $('#drive3d-terrain-editor').prop('hidden',true);
    $('#drive3d-terrain-toggle').attr('aria-expanded','false');
}
function drive3d_terrain_controls(){
    var line=trip_trace_service_mode()?trip_trace_selected_service():null;
    $('#trip-trace-terrain-fields').prop('hidden',!line);
    if(drive3d_terrain_editor&&(drive3d_terrain_editor.line!==line||drive3d_terrain_editor.signature!==drive3d_terrain_signature(line)))drive3d_terrain_close();
}
function drive3d_terrain_status(message){
    $('#drive3d-terrain-status').text(message);
}
function drive3d_terrain_current(){
    return drive3d_terrain_editor?.sections[Number($('#drive3d-terrain-section').val())];
}
function drive3d_terrain_draft(section){
    return {from:section.a.id,to:section.b.id,position:Number($('#drive3d-terrain-position').val()),
        ramp:Number($('#drive3d-terrain-ramp').val()),style:$('#drive3d-terrain-style').val()};
}
function drive3d_terrain_preview(){
    const editor=drive3d_terrain_editor,section=drive3d_terrain_current();
    drive3d_terrain_remove_marker();
    if(!editor||!section)return;
    const draft=drive3d_terrain_draft(section);
    if(!BNSDriveTerrain.validEntry(draft)||$('#drive3d-terrain-ramp').val()===''){
        drive3d_terrain_status('Use 0 for automatic, or a ramp length from 20 to 5000 metres.');
        $('#drive3d-terrain-apply').prop('disabled',true);return;
    }
    $('#drive3d-terrain-apply').prop('disabled',false);
    const {a,b,lo,hi,guardA,guardB}=section,T=BNSDriveTerrain;
    const plan=T.plan(lo,hi,a.environment,b.environment,T.heights[a.environment]+(a.level||0)*7,
        T.heights[b.environment]+(b.level||0)*7,guardA,guardB,{...draft,position:(T.metricPosition(a.pointIndex,b.pointIndex,draft.position,editor.symmetric,editor.distances)-lo)/(hi-lo)*100});
    const p=T.pointAt(editor.snapshot.path,editor.distances,plan.at);
    editor.point=p;
    drive3d_terrain_marker=L.circleMarker(p,{radius:7,color:'#fff',weight:2,fillColor:'#d97706',fillOpacity:1,interactive:false}).addTo(map);
    const requested=Math.round(plan.requested-lo),actual=Math.round(plan.at-lo);
    $('#drive3d-terrain-position-info').text(draft.position+'% · '+requested+' m from '+a.name+
        (actual!==requested?' (fitted: '+actual+' m)':''));
    const grade=Math.abs(plan.toY-plan.fromY)*150/(plan.rampHi-plan.rampLo);
    drive3d_terrain_status('Fitted ramp: '+Math.round(plan.rampHi-plan.rampLo)+' m · peak grade ≈ '+grade.toFixed(1)+'%. '+
        (plan.constrained?'Limited by station clearance or available track. ':'')+'Orange marker shows the transition point. Apply to save.');
}
function drive3d_terrain_selection(){
    const editor=drive3d_terrain_editor,section=drive3d_terrain_current(),saved=editor?.line.terrain_transitions||[];
    $('#drive3d-terrain-settings').prop('hidden',!section);
    $('#drive3d-terrain-reset-all').prop('hidden',!saved.length);
    if(!section){
        drive3d_terrain_remove_marker();
        drive3d_terrain_status('No consecutive stations with different explicit environments on this service. Set station environments in Edit first.');
        return;
    }
    const T=BNSDriveTerrain,key=T.key(section.a.id,section.b.id),record=saved.find(t=>T.key(t.from,t.to)===key);
    const values=T.oriented(record,section.a.id,section.b.id);
    $('#drive3d-terrain-style').val(values.style);
    $('#drive3d-terrain-position').val(values.position);
    $('#drive3d-terrain-ramp').val(values.ramp);
    $('#drive3d-terrain-reset').prop('disabled',!record);
    drive3d_terrain_preview();
}
function drive3d_terrain_open(){
    if(drive3d_terrain_editor){drive3d_terrain_close();return;}
    const line=trip_trace_selected_service();
    if(!line||!trip_trace_service_mode())return;
    // Always label the physical segment in the same available route order.
    // Reversing a run must not move the portal to a different map point.
    const snapshot=drive3d_snapshot(line,false)||drive3d_snapshot(line,true);
    if(!snapshot){$('#drive3d-terrain-editor').prop('hidden',false);$('#drive3d-terrain-toggle').attr('aria-expanded','true');drive3d_terrain_status('No usable connected route.');return;}
    const T=BNSDriveTerrain,visits=[...snapshot.stops,...snapshot.landmarks].sort((a,b)=>a.pointIndex-b.pointIndex),counts=new Map(),distances=T.distances(snapshot.path),sections=[];
    const net=snapshot.network,groups=new Map((net?.complexNodes||[]).map(r=>[r[0],r[4]])),lengths=new Map(net?.stationLengths||[]);
    const trainLength=drive3d_service_length(line),platformHalf=Math.max(BNSTrackStandard.profiles[get_route_category(line)]?.platformHalf||42,(trainLength+6)/2);
    const clearance=st=>T.guard(platformHalf,Math.max(trainLength,lengths.get(st.node??st.id)||0),groups.get(st.node??st.id)?.length);
    for(let i=1;i<visits.length;i++){
        const a=visits[i-1],b=visits[i],k=T.key(a.id,b.id);counts.set(k,(counts.get(k)||0)+1);
        if(a.id!==b.id&&T.environment(a.environment)&&T.environment(b.environment)&&a.environment!==b.environment&&distances[b.pointIndex]>distances[a.pointIndex]){
            sections.push({a,b,lo:distances[a.pointIndex],hi:distances[b.pointIndex],guardA:clearance(a),guardB:clearance(b),key:k});
        }
    }
    drive3d_terrain_editor={line,signature:drive3d_terrain_signature(line),snapshot,distances,symmetric:T.distances(snapshot.path,true),sections:sections.filter(s=>counts.get(s.key)===1)};
    const select=$('#drive3d-terrain-section').empty();
    drive3d_terrain_editor.sections.forEach((s,i)=>select.append($('<option>').val(i).text(s.a.name+' → '+s.b.name+' ('+T.names[s.a.environment]+' → '+T.names[s.b.environment]+')')));
    select.prop('disabled',!select.children().length);
    $('#drive3d-terrain-editor').prop('hidden',false);
    $('#drive3d-terrain-toggle').attr('aria-expanded','true');
    drive3d_terrain_selection();
}
function initialize_drive3d_terrain(){
    $('#drive3d-terrain-toggle').on('click',drive3d_terrain_open);
    $('#drive3d-terrain-section').on('change',drive3d_terrain_selection);
    $('#drive3d-terrain-locate').on('click',()=>{if(drive3d_terrain_marker&&drive3d_terrain_editor?.point)map.panTo(drive3d_terrain_editor.point);});
    $('#drive3d-terrain-style,#drive3d-terrain-position,#drive3d-terrain-ramp').on('input change',drive3d_terrain_preview);
    $('#drive3d-terrain-apply').on('click',()=>{
        const editor=drive3d_terrain_editor,section=drive3d_terrain_current();if(!editor||!section)return;
        if(editor.signature!==drive3d_terrain_signature(editor.line)){drive3d_terrain_close();return;}
        const draft=drive3d_terrain_draft(section),T=BNSDriveTerrain;
        if(!T.validEntry(draft)||$('#drive3d-terrain-ramp').val()==='')return;
        editor.line.terrain_transitions=(editor.line.terrain_transitions||[]).filter(t=>T.key(t.from,t.to)!==section.key);
        editor.line.terrain_transitions.push(draft);
        drive3d_terrain_selection();
        drive3d_terrain_status('Transition saved. Both driving directions use the same portal and ramp.');
    });
    $('#drive3d-terrain-reset').on('click',()=>{
        const editor=drive3d_terrain_editor,section=drive3d_terrain_current();if(!editor||!section)return;
        editor.line.terrain_transitions=(editor.line.terrain_transitions||[]).filter(t=>BNSDriveTerrain.key(t.from,t.to)!==section.key);
        drive3d_terrain_selection();drive3d_terrain_status('Section restored to automatic smooth ramp.');
    });
    $('#drive3d-terrain-reset-all').on('click',()=>{
        if(!drive3d_terrain_editor)return;
        drive3d_terrain_editor.line.terrain_transitions=[];
        drive3d_terrain_selection();drive3d_terrain_status('All saved transitions for this service restored to automatic.');
    });
}
