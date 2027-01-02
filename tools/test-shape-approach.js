'use strict';
const assert=require('node:assert/strict');
module.exports=(run,snapshot,load)=>{
    load(run,{lines:[],stations:[],transfers:[]});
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
        $('#station-complex-apply').trigger('click');`);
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
    // A larger saved section is never silently removed by the shortcut.
    run("shapeC=find_line_by_name('Shape C');remove_track_alignment(shapeC,0);remove_track_alignment(shapeC,0)");
    run("shapeC.track_alignments=[{from:3,to:4,mode:'custom',waypoints:[]}]");
    // The target may no longer visit the station after an invalid manual
    // section; in either case, the shortcut cannot replace that section.
    assert(run("!!track_alignment_station_approach(shapeC,1,-1).error"));
    console.log('Shape approach: warning choices, protected draft, map waypoints, cancel, sequential arrival/departure fixes, explicit group Apply, saved sections and round trip passed.');
};
