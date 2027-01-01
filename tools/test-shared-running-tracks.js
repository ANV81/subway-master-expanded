'use strict';
const assert=require('node:assert/strict'),model=require('../drive3d/route');
module.exports=function(run,snapshot,load){
    load(run,{lines:[],stations:[],transfers:[]});
    run(`var sharingLocal=add_custom_line('Shared local','subway-line-long','#123456','#FFFFFF','subway'),
        sharingExpress=add_custom_line('Shared express','subway-line-long','#234567','#FFFFFF','subway'),
        sharingThird=add_custom_line('Shared third','subway-line-long','#345678','#FFFFFF','subway');
        for(var n=0;n<7;n++)N_stations.push(new Station(40.7+n*.005,-74,'Running track station '+n,'None<br />None'));
        [0,1,2,3,4,5,6].forEach(id=>sharingLocal.insert_station_at_pos(id,sharingLocal.stations.length));
        [0,3,6].forEach(id=>{sharingExpress.insert_station_at_pos(id,sharingExpress.stations.length);sharingThird.insert_station_at_pos(id,sharingThird.stations.length);});
        sync_line_color_groups();redraw_all_lines();
        function loadSharingNames(){sharingLocal=find_line_by_name('Shared local');sharingExpress=find_line_by_name('Shared express');sharingThird=find_line_by_name('Shared third');}
        function sharingLock(from,to){return {from,to,mode:'follow',reference_id:sharingLocal.id,reference_name:sharingLocal.name,running_tracks:'shared'};}`);
    const snap=(line,reverse=false)=>JSON.parse(run(`JSON.stringify(drive3d_snapshot(${line},${reverse}))`));
    load(run,snapshot(run));run('loadSharingNames()');
    const original=snapshot(run), expressId=run('sharingExpress.id'),localId=run('sharingLocal.id'),thirdId=run('sharingThird.id');
    const partition=(snap,id,lo,hi,express)=>{
        const edges=snap.network.edges.filter(e=>Math.min(e.a,e.b)>=lo&&Math.max(e.a,e.b)<=hi);
        return edges.length===hi-lo&&edges.every(e=>e.services.every((services,d)=>services.includes(id)&&e.express[d].includes(id)===express));
    };
    const auto=snap('sharingExpress');
    assert(auto.network.edges.some(e=>e.express.some(ids=>ids.includes(expressId))),'Auto inferred express lanes before sharing');
    run(`open_track_alignment_panel();$('#alignment-line').val(String(sharingExpress.id)).trigger('change');
      $('#alignment-mode').val('follow').trigger('change');$('#alignment-from').val('0').trigger('change');$('#alignment-to').val('3').trigger('change');
      $('#alignment-reference').val(String(sharingLocal.id)).trigger('change');$('#alignment-running-tracks').val('shared').trigger('change');
      $('#alignment-apply').trigger('click');`);
    assert.match(run("$('#alignment-message').text()"),/Same running tracks saved/);
    assert.equal(run('sharingExpress.track_alignments[0].running_tracks'),'shared');
    run("$('#alignment-list button').filter(function(){return $(this).text()==='Edit'}).trigger('click')");
    assert.equal(run("$('#alignment-running-tracks').val()"),'shared');
    run('close_track_alignment_panel()');
    for(const line of ['sharingLocal','sharingExpress','sharingThird'])for(const reverse of [false,true]){
        const ss=snap(line,reverse);
        assert.equal(ss.network.explicitSharing,true);
        assert(partition(ss,expressId,0,3,false),'Local and express share a lane on the selected stretch');
        assert(partition(ss,localId,0,3,false));
        assert(partition(ss,thirdId,0,3,true),'Unassigned third express service stays separate');
        assert(partition(ss,expressId,3,6,true),'Outside the request, automatic express track is unchanged');
        const route=model.build(ss);
        assert(route.useNetwork);
        assert.equal(route.stops.length,line==='sharingLocal'?7:3);
    }
    assert.deepEqual(snapshot(run).stations,original.stations);
    assert.deepEqual(snapshot(run).lines.map(l=>l.stations),original.lines.map(l=>l.stations));
    const saved=snapshot(run);
    load(run,saved);run('loadSharingNames()');
    assert.deepEqual(snapshot(run),saved);
    assert(partition(snap('sharingExpress'),expressId,0,3,false));
    // Sharing is transitive: another explicitly linked express service uses
    // the same pair in that stretch, without changing the rest of the route.
    assert.equal(run(`set_track_alignment(sharingThird,{...sharingLock(0,3),reference_id:sharingExpress.id,reference_name:sharingExpress.name})`),null);
    const three=snap('sharingThird');
    assert(partition(three,thirdId,0,3,false)&&partition(three,expressId,0,3,false));
    assert(partition(three,thirdId,3,6,true));
    assert(model.build(three).network.edges.filter(e=>Math.min(e.a,e.b)>=0&&Math.max(e.a,e.b)<=3).every(e=>e.lanes.length===2));
    // Conflicting station platform groups cannot be silently joined.
    load(run,original);run('loadSharingNames()');
    run(`N_stations[1].platform_groups=[{name:'Local',level:0,services:[{id:sharingLocal.id,name:sharingLocal.name}]},
       {name:'Express',level:0,services:[{id:sharingExpress.id,name:sharingExpress.name},{id:sharingThird.id,name:sharingThird.name}]}]`);
    const before=snapshot(run);
    assert.match(run('set_track_alignment(sharingExpress,sharingLock(0,3))'),/same physical platform group/);
    assert.deepEqual(snapshot(run),before);
    assert(!run("valid_track_alignment({...sharingLock(0,3),running_tracks:'invalid'})"));
    // Repeatedly test a chained request limited to two distinct spans.
    load(run,original);run('loadSharingNames()');
    assert.equal(run(`set_track_alignment(sharingExpress,{from:0,to:6,mode:'chain',running_tracks:'shared',
      sections:[{reference_id:sharingLocal.id,reference_name:sharingLocal.name,reference_from:0,reference_to:3},
       {reference_id:sharingThird.id,reference_name:sharingThird.name,reference_from:3,reference_to:6}],connectors:[[],[],[]]})`),null);
    const chain=snap('sharingExpress');
    assert(partition(chain,expressId,0,3,false));
    assert(partition(chain,expressId,3,6,true));
    console.log('Shared running tracks: bounded sections, both travel directions, third-service isolation, chained and transitive sharing, save/reload, independent stops and conflicting platform groups passed.');
};
