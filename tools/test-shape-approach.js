'use strict';
const assert=require('node:assert/strict');
const standard=require('../js/track-standard');
module.exports=(run,snapshot,load)=>{
    const setup=()=>{load(run,{lines:[],stations:[],transfers:[]});
    run(`var shapeA=add_custom_line('Shape A','subway-line-long','#234567','#FFFFFF','subway'),
        shapeB=add_custom_line('Shape B','subway-line-long','#345678','#FFFFFF','subway'),
        shapeC=add_custom_line('Shape C','subway-line-long','#456789','#FFFFFF','subway');
        [[40.70,-74],[40.71,-74],[40.72,-74],[40.71,-74.012],[40.71,-73.988]].forEach((p,i)=>
            N_stations.push(new Station(p[0],p[1],'Shape '+i,'None<br />None')));
        [0,1,2].forEach(id=>[shapeA,shapeB].forEach(l=>l.insert_station_at_pos(id,l.stations.length)));
        [3,1,4].forEach(id=>shapeC.insert_station_at_pos(id,shapeC.stations.length));
        sync_line_color_groups();redraw_all_lines();recalculate_all_ridership(RIDERSHIP_ADD);enter_game();
        station_complex_open(1,true);
        var shapeGroup=Number($('#station-complex-services select[data-service-id="'+shapeA.id+'"]').val());
        $('#station-complex-services select').val(String(shapeGroup)).trigger('change');
        $('#station-complex-layouts select').eq(shapeGroup).val('advanced').trigger('change');
        var shapeField=key=>$('#station-complex-designs .complex-design').eq(shapeGroup).find('[data-design-key="'+key+'"]');
        shapeField('tracks').val('4').trigger('change');
        var shapeAssign=(l,f,r)=>{$('[data-advanced-service="'+l.id+'"] select').eq(0).val(String(f));$('[data-advanced-service="'+l.id+'"] select').eq(1).val(String(r))};
        shapeAssign(shapeA,1,2);shapeAssign(shapeB,1,2);shapeAssign(shapeC,3,4);
        $('#station-complex-groups input').eq(shapeGroup).val('Unified tracks');
        $('#station-complex-apply').trigger('click');`);};
    setup();
    const before=snapshot(run),c=run('shapeC.id');
    assert.match(run("$('#station-complex-status').text()"),/Approaches diverge/);
    assert(!run("$('#station-complex-approach-tools').prop('hidden')"));
    assert.equal(run("$('#station-complex-approach-choice option:enabled').length"),2);
    assert(run("$('#station-complex-approach-choice option:selected').text().includes('Shape C')"));
    run("$('#station-complex-shape-approach').trigger('click')");
    assert(!run('station_complex_is_open()'));
    assert(run('track_alignment_is_open()'));
    assert.equal(run("$('#alignment-line').val()"),String(c));
    assert.equal(run("$('#alignment-from').val()"),'3');
    assert.equal(run("$('#alignment-to').val()"),'1');
    assert.equal(run("$('#alignment-mode').val()"),'custom');
    assert(run("$('#alignment-from').prop('disabled')"));
    assert.equal(run("$('#alignment-close').text()"),'Return to station');
    run("handle_map_click({latlng:L.latLng(40.709,-74)})");
    assert.equal(run('track_alignment_editor.points.length'),1);
    assert.deepEqual(snapshot(run),before,'Waypoint draft does not create a station or save geometry');
    run("$('#alignment-close').trigger('click')");
    assert(run('station_complex_is_open()'));
    assert(!run('track_alignment_is_open()'));
    assert.equal(run("shapeField('tracks').val()"),'4');
    assert.equal(run("shapeField('bearing').val()"),'');
    assert.equal(run("$('#station-complex-groups input').eq(shapeGroup).val()"),'Unified tracks');
    assert.equal(run("$('[data-advanced-service='+shapeC.id+'] select').eq(0).val()"),'3');
    assert.deepEqual(snapshot(run),before,'Returning without Apply retains draft but not waypoints');
    run("$('#station-complex-shape-approach').trigger('click');handle_map_click({latlng:L.latLng(40.709,-74)});$('#alignment-apply').trigger('click')");
    assert.match(run("$('#alignment-message').text()"),/Alignment saved/);
    run("$('#alignment-close').trigger('click')");
    assert.match(run("$('#station-complex-status').text()"),/Approaches diverge/);
    assert.equal(run("$('#station-complex-approach-choice option:enabled').length"),1);
    run("$('#station-complex-shape-approach').trigger('click')");
    assert.equal(run("$('#alignment-from').val()"),'1');
    assert.equal(run("$('#alignment-to').val()"),'4');
    run("handle_map_click({latlng:L.latLng(40.711,-74)});$('#alignment-apply').trigger('click');$('#alignment-close').trigger('click')");
    assert.match(run("$('#station-complex-status').text()"),/Alignment saved/);
    assert(run("$('#station-complex-approach-tools').prop('hidden')"));
    assert.deepEqual(snapshot(run).stations,before.stations,'Station groups are not saved by changing track geometry');
    assert.deepEqual(snapshot(run).lines.map(l=>l.stations),before.lines.map(l=>l.stations));
    run("$('#station-complex-apply').trigger('click')");
    assert.match(run("$('#station-complex-status').text()"),/Groups applied/);
    const saved=snapshot(run);
    assert.equal(saved.stations[1].platform_groups[0].name,'Unified tracks');
    assert.equal(saved.lines.find(l=>l.name==='Shape C').track_alignments.length,2);
    assert.equal(run("track_alignment_station_approach(shapeC,1,-1).lock.waypoints.length"),1,'Existing custom section is preloaded');
    assert.equal(run("track_alignment_station_approach(shapeC,1,1).lock.waypoints.length"),1);
    run('station_complex_close()');load(run,saved);
    assert.deepEqual(snapshot(run),saved);
    // A user may have already satisfied the angle warning with a waypoint
    // much too close to the platform. The proactive tool works even with
    // a saved numerical bearing and prioritizes the short approach.
    run("shapeC=find_line_by_name('Shape C');station_complex_open(1,true);$('[data-approach-group]').first().trigger('click')");
    assert(!run("$('#station-complex-approach-tools').prop('hidden')"));
    assert.match(run("$('#station-complex-approach-choice option:selected').text()"),/Shape C.*short lead/);
    run("$('#station-complex-auto-approach').trigger('click')");
    assert.equal(run("$('#alignment-apply').text()"),'Apply & return');
    assert(run('track_alignment_editor.points.length>1'));
    run("$('#alignment-close').trigger('click');station_complex_close()");
    assert.deepEqual(snapshot(run),saved,'Proactive preview does not replace already saved waypoints');
    // A larger saved section is never silently removed by the shortcut.
    run("shapeC=find_line_by_name('Shape C');remove_track_alignment(shapeC,0);remove_track_alignment(shapeC,0)");
    run("shapeC.track_alignments=[{from:3,to:4,mode:'custom',waypoints:[]}]");
    // The target may no longer visit the station after an invalid manual
    // section; in either case, the shortcut cannot replace that section.
    assert(run("!!track_alignment_station_approach(shapeC,1,-1).error"));
    console.log('Shape approach: warning choices, protected draft, map waypoints, cancel, sequential arrival/departure fixes, explicit group Apply, saved sections and round trip passed.');

    // Fit each transit category to a wide enough section and preserve the
    // authored tangent and radius target. A short section or switchback
    // must not quietly produce a tiny curve just to pass the axis check.
    const station={lat:40.71,lng:-74},neighbor={lat:40.71,lng:-74.025};
    for(const category of Object.keys(standard.profiles)){
        const profile=standard.profile(category),plan=standard.fitStationApproach(station,neighbor,0,category);
        assert(plan&&plan.radius>=profile.radius&&plan.minRadius>=profile.radius);
        assert(plan.straight>=profile.platformHalf);
        assert(plan.waypoints.length>=4&&plan.waypoints[0].lat>station.lat&&Math.abs(plan.waypoints[0].lng-station.lng)<1e-7);
        assert.equal(standard.fitStationApproach(station,{lat:40.7101,lng:-74.0001},0,category),null);
    }
    assert.equal(standard.fitStationApproach(station,{lat:40.69,lng:-74},0,'subway'),null);
    setup();
    const autoBefore=snapshot(run);
    // Automatically preview the proposal; this must still be read-only.
    run("$('#station-complex-auto-approach').trigger('click')");
    assert.equal(run("$('#alignment-apply').text()"),'Apply & return');
    assert.match(run("$('#alignment-approach-summary').text()"),/straight platform approach/);
    assert(run('track_alignment_editor.points.length>=4'));
    assert.deepEqual(snapshot(run),autoBefore);
    // The first conflicting through side has no compatible opposite guide,
    // so it can be flipped deliberately. Restoring the old points is non-destructive.
    const side=run('track_alignment_editor.station_approach.shape.outward');
    assert(!run("$('#alignment-flip-approach').prop('disabled')"));
    run("$('#alignment-flip-approach').trigger('click')");
    assert.equal(run('track_alignment_editor.station_approach.shape.outward'),(side+180)%360);
    run("$('#alignment-restore-approach').trigger('click')");
    assert.equal(run('track_alignment_editor.points.length'),0);
    assert.deepEqual(snapshot(run),autoBefore);
    run("$('#alignment-close').trigger('click')");
    assert.deepEqual(snapshot(run),autoBefore);
    assert.equal(run("shapeField('tracks').val()"),'4');
    // Apply the incoming preview and automatically return. The remaining
    // departure must use the same forward direction, not reverse at the stop.
    run("$('#station-complex-auto-approach').trigger('click');$('#alignment-apply').trigger('click')");
    assert(run('station_complex_is_open()'));
    assert(!run('track_alignment_is_open()'));
    assert.equal(run('shapeC.track_alignments.length'),1);
    assert.match(run("$('#station-complex-status').text()"),/Approaches diverge/);
    run("$('#station-complex-auto-approach').trigger('click')");
    assert(run("$('#alignment-flip-approach').prop('disabled')"));
    assert.equal(run("$('#alignment-from').val()"),'1');
    run("$('#alignment-apply').trigger('click')");
    assert(run('station_complex_is_open()'));
    assert(run('station_complex_group_bearing(1,[shapeA.id,shapeB.id,shapeC.id]).ok'));
    assert(run('station_complex_angle_diff(station_complex_service_geometry(shapeC,1).into,station_complex_service_geometry(shapeC,1).out)<2'));
    assert.deepEqual(snapshot(run).stations,autoBefore.stations);
    assert.deepEqual(snapshot(run).lines.map(l=>l.stations),autoBefore.lines.map(l=>l.stations));
    run("$('#station-complex-apply').trigger('click')");
    assert.match(run("$('#station-complex-status').text()"),/Groups applied/);
    const autoSaved=snapshot(run);
    assert.equal(autoSaved.lines.find(l=>l.name==='Shape C').track_alignments.length,2);
    const model=require('../drive3d/route');
    for(const service of ['shapeA','shapeC'])for(const reverse of [false,true]){
        const ss=JSON.parse(run('JSON.stringify(drive3d_snapshot('+service+','+reverse+'))'));
        const route=model.build(ss),stop=route.stops.find(s=>s.id===1);
        assert.equal(route.network.advancedStations.get(stop.node).tracks.length,4,'Automatic path must fit the actual 3D fan, not just the map bearing');
    }
    run('station_complex_close()');load(run,autoSaved);
    assert.deepEqual(snapshot(run),autoSaved);
    console.log('Auto shape: metric curve fit, category radius, insufficient-space refusal, preview, optional flip, original restore, direction-matched arrivals and departures, automatic return and save/reload passed.');
};
