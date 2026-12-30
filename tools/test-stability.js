'use strict';
const assert = require('node:assert/strict');

// Runs inside the same DOM/game instance as test-game.js, using actual
// application handlers with deterministic, manually released geocoder calls.
module.exports = function testStability(run, snapshot, load) {
  const blank = () => { load(run, {lines: [], stations: [], transfers: []}); run('enter_game()'); };
  const j = source => JSON.parse(run('JSON.stringify(' + source + ')'));
  const station = (name, lat, lng, line = 0) => run(`
    var qaStation = new Station(${lat},${lng},${JSON.stringify(name)},'Manhattan<br />QA');
    N_stations.push(qaStation); qaStation.borough='Manhattan'; qaStation.neighborhood='QA';
    N_lines[${line}].insert_station_at_pos(qaStation.id,N_lines[${line}].stations.length);
    calculate_ridership(qaStation.id,RIDERSHIP_ADD); qaStation.id`);
  const draw = () => run('redraw_all_lines();regenerate_popups();generate_route_diagram(N_active_line);calculate_total_ridership()');
  const holdGeocoder = () => run(`
    var qaGetGeocoder=get_geocode_service, qaCallbacks=[];
    get_geocode_service=()=>({reverse:()=>({distance(){return this},latlng(){return this},run(cb){qaCallbacks.push(cb)}})});`);
  const restoreGeocoder = () => run('get_geocode_service=qaGetGeocoder');
  const createLine = name => run(`var qaLine=add_custom_line(${JSON.stringify(name)},'subway-line-long','#112233','#FFFFFF','subway');
    add_custom_line_selector(qaLine.name,qaLine.css,qaLine.color_bg,qaLine.color_text,qaLine);qaLine.id`);

  // QA-01: previous-map confirmations cannot delete a route with the same ID.
  blank();
  const oldId = createLine('QA Old');
  run(`open_delete_line_panel();$('#delete-line-select').val('${oldId}').trigger('change');submit_delete_line_panel()`);
  assert.equal(run('delete_line_pending_id'), oldId);
  const newMap = snapshot(run);
  newMap.lines[oldId].name = 'QA New'; newMap.lines[oldId].html = 'QA New';
  load(run, newMap);
  assert.equal(run('delete_line_pending_id'), null);
  assert.equal(run("$('#delete-line-panel').css('display')"), 'none');
  run('submit_delete_line_panel()');
  assert.equal(run(`N_lines[${oldId}].name`), 'QA New');
  assert.deepEqual(snapshot(run), newMap);

  // QA-04: the old connector form cannot create a connector under the new map's parent.
  blank();
  const parentId = createLine('OldParent');
  run(`open_connector_panel();$('#connector-parent').val('${parentId}').trigger('change');$('#connector-suffix').val('OldSuffix').trigger('input')`);
  const newParent = snapshot(run);
  newParent.lines[parentId].name = 'NewParent'; newParent.lines[parentId].html = 'NewParent';
  load(run, newParent);
  assert.equal(run("$('#connector-panel').css('display')"),'none');
  assert.equal(run("$('#connector-suffix').val()"),'');
  run('submit_connector_panel()');
  assert.deepEqual(snapshot(run), newParent);
  run(`open_connector_panel();$('#connector-parent').val('${parentId}').trigger('change');$('#connector-suffix').val('NewSuffix').trigger('input');submit_connector_panel()`);
  assert(run("!!find_line_by_name('NewParent-NewSuffix')"), 'Fresh connector creation remains available');

  // QA-02: route identity, not just ID/name, must survive an async lookup.
  blank();
  holdGeocoder();
  try {
    run("make_connector(N_lines[0],'Old');var qaOld=find_line_by_name('A-Old');new Geocoder(L.latLng(40.75,-74)).geocode(qaOld)");
    assert.equal(run('qaCallbacks.length'), 1);
    run("delete_line(qaOld);make_connector(N_lines[0],'Old');var qaRecreated=find_line_by_name('A-Old')");
    assert(run('qaOld===qaRecreated'),'Recreation uses same object and name');
    run('qaCallbacks[0](true,null)');
    assert.equal(run('qaRecreated.stations.length'),0);
    assert.equal(run('N_stations.length'),0);
    run("new Geocoder(L.latLng(40.75,-74)).geocode(qaRecreated);qaCallbacks[1](true,null)");
    assert.equal(run('qaRecreated.stations.length'),1,'New requests work after reuse');
    // A previous game callback is likewise invalidated even if IDs match.
    run('new Geocoder(L.latLng(40.76,-74)).geocode(qaRecreated)');
    blank();
    run('qaCallbacks[2](true,null)');
    assert.equal(run('N_stations.length'),0);
  } finally { restoreGeocoder(); }

  // QA-05: duplicate pending or already-completed requests on the same
  // platform site are ignored, but separate positions remain buildable.
  blank();
  holdGeocoder();
  try {
    run("handle_map_click({latlng:L.latLng(40.75,-74)});handle_map_click({latlng:L.latLng(40.75,-74)})");
    assert.equal(run('qaCallbacks.length'),1);
    run('qaCallbacks[0](true,null)');
    assert.equal(run('N_stations.length'),1);
    run("map_build_block_until=0;handle_map_click({latlng:L.latLng(40.75,-74)});handle_map_click({latlng:L.latLng(40.751,-74)})");
    assert.equal(run('qaCallbacks.length'),2);
    run('qaCallbacks[1](true,null)');
    assert.equal(run('N_stations.length'),2);
  } finally { restoreGeocoder(); }

  // QA-06: a delayed addition makes an already-open loop draft stale.
  blank(); station('A',40.75,-74);station('B',40.76,-74);station('C',40.76,-73.98);draw();
  assert.equal(run("set_loop_path(N_lines[0],{direction:'forward',points:[0,1,2,0]})"),null);
  holdGeocoder();
  try {
    run("handle_map_click({latlng:L.latLng(40.755,-74)});loop_open();$('#loop-line').val('0').trigger('change')");
    assert(!run("$('#loop-apply').prop('disabled')"));
    run('qaCallbacks[0](true,null)');
    assert.deepEqual(j('loop_editor.points'),[0,1,2,0],'Draft is preserved for inspection');
    assert(run('N_lines[0].loop_path.points.includes(3)'));
    assert(run("$('#loop-apply').prop('disabled')"));
    assert.match(run("$('#loop-status').text()"),/network changed/i);
    const current=snapshot(run);
    run("$('#loop-apply').trigger('click')");
    assert.deepEqual(snapshot(run),current,'Stale Apply cannot replace the newer itinerary');
    run("$('#loop-reload').trigger('click')");
    assert(!run("$('#loop-apply').prop('disabled')"));
    assert(run('loop_editor.points.includes(3)'));
    run("$('#loop-apply').trigger('click');loop_close()");
  } finally { restoreGeocoder(); }

  // QA-07: retain pass-through provenance on unchanged/direction-only edits.
  blank(); station('A',40.75,-74);station('B',40.76,-74);station('C',40.76,-73.98);
  station('Other',40.74,-73.97,1);station('Other end',40.73,-73.97,1);draw();
  run("set_loop_path(N_lines[0],{direction:'forward',points:[0,1,2,3,0]});build_to_station_event.call($('<div id=build-3 class=line-0>')[0])");
  assert.deepEqual(j('N_lines[0].loop_path.service_edits'),[{station:3,kind:'pass_through'}]);
  run("loop_open();$('#loop-line').val('0').trigger('change');$('#loop-direction').val('both').trigger('change');$('#loop-apply').trigger('click');loop_close()");
  assert.deepEqual(j('N_lines[0].loop_path.service_edits'),[{station:3,kind:'pass_through'}]);
  const provenanceSave=snapshot(run);load(run,provenanceSave);
  run("remove_line_from_station_event.call($('<div id=\"3:0\">')[0])");
  assert.deepEqual(j('N_lines[0].loop_path.points'),[0,1,2,3,0]);
  assert(run('N_lines[1].has_station(3) && !N_lines[0].has_station(3)'));

  // QA-08: identical healthy lock with automatically inserted infill is
  // reapplicable without modifying the saved path or service membership.
  blank();station('A',40.75,-74);station('B',40.76,-73.98);draw();
  assert.equal(run("set_track_alignment(N_lines[0],{from:0,to:1,mode:'custom',waypoints:[{lat:40.75,lng:-73.99}]})"),null);
  run("geocode_to_station({latlng:L.latLng(40.753,-73.987),name:'New QA',info:'Manhattan<br />QA'},N_lines[0],'Manhattan','QA')");
  const aligned=snapshot(run);
  assert.deepEqual(j('N_lines[0].draw_map'),[0,'@track:40.75,-73.99',2,1]);
  run("open_track_alignment_panel();$('#alignment-line').val('0').trigger('change');$('#alignment-list .alignment-saved-row button').filter(function(){return $(this).text()==='Edit'}).trigger('click')");
  assert(!run("$('#alignment-apply').prop('disabled')"));
  run("$('#alignment-apply').trigger('click')");
  assert.match(run("$('#alignment-message').text()"),/Alignment saved/);
  assert.deepEqual(snapshot(run),aligned);
  run('close_track_alignment_panel()');

  // QA-03 / QA-09: reject unsafe fields before replacing the active game;
  // preserve real airport symbols and safely encoded user text.
  blank();station('A',40.75,-74);station('B',40.76,-74);
  const bulletId=createLine('QA Label');
  run(`N_lines[${bulletId}].insert_station_at_pos(0,0);N_lines[${bulletId}].insert_station_at_pos(1,1)`);draw();
  const original=snapshot(run);
  for(const [field,value] of [['html','<b data-qa-marker="1">QA Label</b>'],['css','subway-line" data-qa-marker="1'],['css','subway-line unknown-class']]) {
    const bad=JSON.parse(JSON.stringify(original));bad.lines[bulletId][field]=value;
    assert.throws(()=>load(run,bad),/Invalid line/);
    assert.deepEqual(snapshot(run),original);
  }
  for(const [field,value] of [['lat',1e308],['lng',181],['lat',-91]]) {
    const bad=JSON.parse(JSON.stringify(original));bad.stations[0][field]=value;
    assert.throws(()=>load(run,bad),/Invalid station/);
    assert.deepEqual(snapshot(run),original);
  }
  const encoded=JSON.parse(JSON.stringify(original));encoded.lines[bulletId].html='&lt;QA&gt; &amp; test';
  load(run,encoded);
  assert.equal(run(`bullet_text(N_lines[${bulletId}].html)`),'<QA> & test');
  assert.equal(run(`$('<div>').html(N_stations[0].generate_popup().getContent()).find('.content').filter(function(){return $(this).text()==='<QA> & test'}).length`),1);
  assert.equal(run("bullet_text(find_line_by_name('AirTrain JFK').html)"),'✈');

  // QA-10: category changes redraw same-mode track sharing immediately.
  blank();
  run(`for(var j=0;j<20;j++) N_stations.push(new Station(40.75+j*0.001,-73.99,'Mode '+j,'Test'));
    var modeA=find_line_by_name('A'), modeC=find_line_by_name('C');
    var modeRail=add_custom_line('Mode Rail','subway-line-long','#0039A6','#FFFFFF','commuter_rail');
    [0,19].forEach(id=>modeA.insert_station_at_pos(id,modeA.stations.length));
    [0,19].forEach(id=>modeRail.insert_station_at_pos(id,modeRail.stations.length));
    for(var j=0;j<20;j++) modeC.insert_station_at_pos(j,j); redraw_all_lines();`);
  assert.deepEqual(j('modeRail.draw_map'),[0,19]);
  assert.equal(run("apply_line_edit(modeRail,{label:'Mode Rail',bg:'#0039A6',fg:'#FFFFFF',category:'subway'})"),null);
  assert.deepEqual(j('modeRail.draw_map'),Array.from({length:20},(_,i)=>i));
  assert.equal(run("set_route_category(modeRail,'commuter_rail')"),true);
  assert.deepEqual(j('modeRail.draw_map'),[0,19]);

  // Cancel Transfer: persistent selection prompt, real button, Escape, mode
  // switching, successful completion, station deletion, and save loading.
  blank();station('Origin',40.75,-74);station('Destination',40.751,-74,1);draw();
  run("N_stations[0].marker.openPopup();$('.leaflet-popup #transfer-0').trigger('click');map.closePopup()");
  assert.equal(run('N_transfer_state'),1);
  assert(!run("$('#transfer-selection').prop('hidden')"));
  assert.match(run("$('#transfer-selection-message').text()"),/Origin/);
  run("map_build_block_until=0;handle_map_click({latlng:L.latLng(40.754,-74)})");
  assert.equal(run('N_stations.length'),2,'Empty map clicks do not build during transfer selection');
  run("document.getElementById('cancel-transfer').dispatchEvent(new MouseEvent('click',{bubbles:true}))");
  assert.equal(run('N_transfer_state'),0);
  assert.equal(run('N_transfer_origin'),-1);
  assert(run("$('#transfer-selection').prop('hidden')"));
  run("N_stations[1].marker.fire('click')");
  assert.equal(run('N_transfers.length'),0,'Cancelling does not create a transfer');
  run("begin_pending_transfer(0);$(document).trigger($.Event('keydown',{key:'Escape'}))");
  assert.equal(run('N_transfer_state'),0);
  run("begin_pending_transfer(0);N_stations[1].marker.fire('click')");
  assert.equal(run('N_transfers.length'),1,'Normal transfer completion still works');
  assert(run("$('#transfer-selection').prop('hidden')"));
  run('begin_pending_transfer(0);loop_open();loop_close()');
  assert.equal(run('N_transfer_state'),0);
  const transferSave=snapshot(run);
  run('begin_pending_transfer(0)');load(run,transferSave);
  assert.equal(run('N_transfer_state'),0);
  assert(run("$('#transfer-selection').prop('hidden')"));
  run("begin_pending_transfer(0);delete_station_event.call($('<div id=delete-0>')[0])");
  assert.equal(run('N_transfer_state'),0);
  assert(run("$('#transfer-selection').prop('hidden')"));
  console.log('Deep audit repairs: all ten reproductions and Cancel Transfer lifecycle passed.');
};
