'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const { JSDOM, VirtualConsole } = require('jsdom');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const json = file => JSON.parse(read(file));
const html = read('index.html');
const scripts = [...html.matchAll(/<script\s+src=["']([^"']+)["']/g)].map(m => m[1].split('?')[0]);

async function makeGame(fail = false) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', e => errors.push(e.message));
  const dom = new JSDOM(html, { url: 'http://localhost:8001/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const { window } = dom;
  const context = dom.getInternalVMContext();
  const run = source => vm.runInContext(source, context);
  // Leaflet runs with SVG support; jsdom has no layout engine.
  window.SVGSVGElement.prototype.createSVGRect = () => ({});
  Object.defineProperties(window.document.getElementById('map'), {
    clientWidth: { value: 1024 }, clientHeight: { value: 768 },
  });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  window.fetch = async name => {
    await gate;
    if (fail && name === 'geojson/neighborhoods.geojson') return { ok: false, status: 404 };
    return { ok: true, json: async () => json(name) };
  };
  window.alert = message => errors.push(message);
  window.console.error = (...args) => errors.push(args.join(' '));
  // Load the actual HTML script sequence. No remote scripts, browser, or CDN.
  for (const file of scripts) vm.runInContext(read(file), context, { filename: file });
  // Wait until document-ready startup has executed, but leave asset fetches pending.
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(run('startup_ready'), false);
  assert.equal(run("$('#game-start-load').prop('disabled')"),true);
  assert.equal(run("$('#game-start-2027-regional').prop('disabled')"),true);
  run("$('#game-start-scratch').trigger('click'); $('#game-start-2027').trigger('click'); $('#game-start-2027-regional').trigger('click'); $('#metro-preset').val('40.7357,-74.1724').trigger('change'); handle_server_file('game-starters/not-ready.json'); handle_files([{}])");
  assert.equal(run('N_game_started'), false, 'Starter must not begin before data resolves');
  assert.equal(run('game_loading'), false);
  release();
  const deadline = Date.now() + 15000;
  while (!run('startup_ready') && !run("$('#startup-status').text().includes('Could not load')")) {
    if (Date.now() > deadline) throw new Error('Startup timed out');
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  return { dom, run, errors };
}

function snapshot(run) {
  return JSON.parse(run('JSON.stringify(serialize_game())'));
}

function score(run) {
  run("calculate_total_ridership()");
  return JSON.parse(run(`JSON.stringify({
    riders: N_stations.reduce((sum, station) => sum + (station.active ? station.riders : 0), 0),
    fare: $('#omny-cost').text(),
    grade: $('#system-rating').text(),
    rating: calculate_total_ridership()
  })`));
}
function load(run, map) { run('load_game_json(' + JSON.stringify(map) + ')'); }
function assertNoInactiveLinks(run) {
  assert(run('Object.values(N_demand_station_links).every(row => Object.values(row).every(ids => ids.every(id => N_stations[id].active) && new Set(ids).size === ids.length))'));
}

(async () => {
  // Optional private map test; the save is loaded locally and never
  // embedded in, or required by, the repository's regular test suite.
  if(process.env.BNS_CUSTOM_DRIVE_MAP){
    const custom=await makeGame();
    try {
      load(custom.run,JSON.parse(fs.readFileSync(process.env.BNS_CUSTOM_DRIVE_MAP,'utf8')));
      require('./test-drive3d-custom')(custom.run);
      assert.deepEqual(custom.errors,[],'Unexpected custom map runtime errors');
    } finally {custom.dom.window.close();}
    return;
  }
  const failed = await makeGame(true);
  assert.equal(failed.run('startup_ready'), false);
  assert.match(failed.run("$('#startup-status').text()"), /Could not load/);
  failed.dom.window.close();

  // Exercise the actual 2027 startup button and asynchronous load path,
  // using the exact bundled file without an HTTP server in jsdom.
  const starter = await makeGame();
  try {
    const run = starter.run;
    // Verify the regional hub labels and coordinates without changing the
    // starter-map path or invoking a different regional start.
    assert.deepEqual(Array.from(starter.dom.window.document.querySelectorAll('#metro-preset option'),
      option => [option.textContent, option.value]), [
        ['Choose a location', ''],
        ['New York City', '40.713,-74.006'],
        ['New Jersey (Newark)', '40.7357,-74.1724'],
        ['Long Island (Hempstead)', '40.7062,-73.6187'],
        ['Westchester (White Plains)', '41.034,-73.7629'],
        ['Connecticut (Stamford)', '41.0534,-73.5387']
      ]);
    assert.equal(starter.dom.window.document.title,'NYC Metro Train Builder');
    assert.equal(run("$('#game-header').text()"),'NYC Metro Train Builder');
    assert.equal(run("$('#game-start-load').prop('disabled')"),false);
    assert(run("$('#map').is('[inert]') && $('#options').is('[inert]')"));
    run("var filePickerOpens = 0; $('#fileElem')[0].click = function(){ filePickerOpens++; }; $('#game-start-load').trigger('click')");
    assert.equal(run('filePickerOpens'),1);
    assert.equal(run("$('#omny .game-icon-description').text()"),'Single-ride OMNY fare');
    assert.equal(run("$('#omny-cost').length"),1);
    const data = json('game-starters/game-start-2027.json');
    assert.equal(data.stations.length,463);
    assert.equal(data.stations.filter(s=>s.active).length,463);
    assert.equal(data.lines.filter(l=>l.stations.length>0).length,30);
    assert.equal(data.transfers.length,14);
    assert.equal(run("$('#game-start-2027').text()"),'2027 NYC Subway Map');
    assert.equal(run("$('[data-starter-file]').length"),2);
    assert.equal(run("$('#game-start-2027').attr('data-starter-file')"),'game-starters/game-start-2027.json');
    assert.equal(run("$('#game-start-2027').prop('disabled')"),false);
    assert.equal(run("$('#game-start-2027-regional').text()"),'2027 NYC Regional Map');
    assert.equal(run("$('#game-start-2027-regional').attr('data-starter-file')"),'game-starters/game-start-2027-regional.json');
    assert.equal(run("$('#game-start-2027-regional').prop('disabled')"),false);
    starter.dom.window.starter2027JSON = JSON.stringify(data);
    run(`var starterRequests = [], starterDeferred;
      $.getJSON = function(path) {
        starterRequests.push(path);
        starterDeferred = $.Deferred();
        return starterDeferred.promise();
      };
      $('#game-start-2027').trigger('click');`);
    assert.equal(run('game_loading'),true);
    assert.equal(run('N_game_started'),false);
    assert(run("$('#game-start-scratch').prop('disabled') && $('#game-start-2027').prop('disabled') && $('#game-start-2027-regional').prop('disabled')"));
    run("$('#game-start-scratch').trigger('click'); $('#game-start-2027').trigger('click'); $('#game-start-2027-regional').trigger('click')");
    assert.equal(run('starterRequests.length'),1);
    assert.equal(run('starterRequests[0]'),'game-starters/game-start-2027.json');
    run('starterDeferred.resolve(JSON.parse(starter2027JSON))');
    assert.equal(run('game_loading'),false);
    assert.equal(run('N_game_started'),true);
    assert.equal(run("$('#starter').css('display')"),'none');
    assert(run("!$('#map').is('[inert]') && !$('#options').is('[inert]')"));
    assert.equal(run("$('#trip-trace-toggle').prop('disabled')"),false);
    assert.equal(run("$('#game-start-2027').prop('disabled')"),false);

    const verifyNetwork = saved => {
      // Drawing maps and riders are derived on load; the authored data must
      // survive without changes to stations, route identity/order or transfers.
      assert.deepEqual(saved.lines.map(l=>({id:l.id,name:l.name,stations:l.stations,category:l.category,color_bg:l.color_bg,loop_path:l.loop_path||null,track_alignments:l.track_alignments||[]})),
        data.lines.map(l=>({id:l.id,name:l.name,stations:l.stations,category:l.category,color_bg:l.color_bg,loop_path:l.loop_path||null,track_alignments:l.track_alignments||[]})));
      const stationFields = ({id,name,lat,lng,info,active,lines})=>({id,name,lat,lng,info,active,lines});
      assert.deepEqual(saved.stations.map(stationFields),data.stations.map(stationFields));
      assert.deepEqual(saved.transfers,data.transfers);
    };
    const saved = snapshot(run);
    verifyNetwork(saved);
    require('./test-drive3d-network')(run, starter.dom.window, '2027 NYC');
    assertNoInactiveLinks(run);
    assert.equal(run('N_stations.length'),463);
    assert.equal(run('N_transfers.length'),14);
    assert.equal(run("find_line_by_name('SIRR').category"),'light_rail');
    for (const line of data.lines.filter(l=>l.stations.length>=2)) {
      // Loops may revisit served stations, and geometry-only points are not
      // passenger stops. Compare actual trace edges against the authored path.
      const visits = line.loop_path
        ? line.loop_path.points.filter(p=>Number.isInteger(p)&&line.stations.includes(p))
        : line.stations;
      const pairs = visits.slice(1).map((to,i)=>[visits[i],to]);
      const actual = JSON.parse(run(`JSON.stringify(trip_trace_service_route(N_lines[${line.id}],false).map(e=>[e.from,e.to]))`));
      assert.deepEqual(actual,pairs,line.name+' follows its authored station visits');
      if (line.loop_path) {
        assert.equal(line.loop_path.direction,'forward');
        assert(run(`loop_is_closed(N_lines[${line.id}])`));
        assert.equal(run(`trip_trace_service_route(N_lines[${line.id}],true)`),null);
        for (const sid of line.loop_path.terminals||[]) {
          assert(run(`loop_station_is_terminal(N_lines[${line.id}],${sid})`));
        }
      }
    }
    assert.deepEqual(data.lines.filter(l=>l.loop_path).map(l=>l.name),
      ['AirTrain JFK','AirTrain JFK-Howard','AirTrain JFK-Archer']);
    // The refreshed starter explicitly straightens the E express section
    // between 36 St and 65 St, with the F following the E's geometry.
    assert.deepEqual(data.lines.filter(l=>l.track_alignments?.length).map(l=>l.name),['E','F']);
    const assertExpressAlignment = () => {
      for (const name of ['E','F']) {
        const line = data.lines.find(l=>l.name===name), lock=line.track_alignments[0];
        assert.equal(run(`N_lines[${line.id}].track_alignment_status[0]`),null);
        const points=JSON.parse(run(`JSON.stringify(alignment_span(N_lines[${line.id}].draw_map,${lock.from},${lock.to}).points)`));
        assert.deepEqual(points.slice().sort((a,b)=>a-b),[lock.from,lock.to].sort((a,b)=>a-b));
      }
      assert(run("shared_track_lines(274,270).includes(4) && shared_track_lines(274,270).includes(5)"));
    };
    assertExpressAlignment();
    // Preserve the original progressive shuttle selector even when the save
    // already contains several active shuttle services.
    const assertInitialShuttles = () => {
      assert.equal(run("$('#S-1 .content').text()"),'S');
      assert.equal(run("$('#S-2 .content').text()"),'+');
      assert(run("$('#S-2').hasClass('subway-shuttle-add')"));
      assert.equal(run("$('#S-3, #S-4').length"),0);
      assert.equal(run('number_of_shuttles'),1);
    };
    assertInitialShuttles();
    for(const id of ['S-2','S-3','S-4']){
      assert.equal(run("$('#"+id+" .content').text()"),'+');
      run("$('#"+id+"').trigger('click')");
      assert.equal(run('N_active_line.name'),id);
      assert.equal(run("$('#"+id+" .content').text()"),'S');
      assert.equal(run("$('#"+id+"').hasClass('subway-shuttle-add')"),false);
    }
    assert.equal(run('number_of_shuttles'),4);
    assert.equal(run("$('.subway-shuttle-add').length"),0);
    verifyNetwork(snapshot(run));
    const baseline=score(run);
    assert.equal(baseline.fare, '$3.00');
    assert(Math.abs(baseline.riders - 6347298.420553753) < 1e-6);
    assert(Math.abs(baseline.rating - 89.94239971801) < 1e-9);
    assert.equal(baseline.grade, 'B+');
    assert.equal(run('subway_fare_inputs().platforms'), 772);
    assert(Math.abs(run('subway_fare_inputs().riders') - 6234695.716228558) < 1e-6);
    assert.equal(run('calculate_omny_fare()'), 3);
    console.log('2027 starter',baseline);
    load(run,saved);
    assert.deepEqual(score(run),baseline);
    assert.deepEqual(snapshot(run),saved);
    assertExpressAlignment();
    assertInitialShuttles();
    run("$('#S-2').trigger('click')");
    assert.equal(run("$('#S-3 .content').text()"),'+');
    load(run,{lines:[],stations:[],transfers:[]});
    assertInitialShuttles();
    assert.deepEqual(starter.errors,[]);
  } finally {
    starter.dom.window.close();
  }

  // The regional starter is an independent sample, loaded by its actual
  // menu button. Preserve its authored network, including inactive ID slots.
  const regional = await makeGame();
  try {
    const run = regional.run;
    const data = json('game-starters/game-start-2027-regional.json');
    assert.equal(data.stations.length,1401);
    assert.equal(data.stations.filter(s=>s.active).length,898);
    assert.equal(data.lines.filter(l=>l.stations.length).length,91);
    assert.equal(data.transfers.length,31);
    regional.dom.window.regionalJSON = JSON.stringify(data);
    run(`var regionalRequests = [], regionalDeferred;
      $.getJSON = function(path) {
        regionalRequests.push(path);
        regionalDeferred = $.Deferred();
        return regionalDeferred.promise();
      };
      $('#game-start-2027-regional').trigger('click');`);
    assert.equal(run('game_loading'),true);
    assert.equal(run('N_game_started'),false);
    assert(run("$('#game-start-scratch, [data-starter-file]').toArray().every(el=>el.disabled)"));
    run("$('#game-start-scratch, [data-starter-file]').trigger('click')");
    assert.equal(run('regionalRequests.length'),1);
    assert.equal(run('regionalRequests[0]'),'game-starters/game-start-2027-regional.json');
    run('regionalDeferred.resolve(JSON.parse(regionalJSON))');
    assert.equal(run('game_loading'),false);
    assert.equal(run('N_game_started'),true,run("$('#startup-status').text()"));
    assert.equal(run("$('#starter').css('display')"),'none');
    assert(run("!$('#map').is('[inert]') && !$('#options').is('[inert]')"));
    assert.equal(run("$('#trip-trace-toggle').prop('disabled')"),false);
    const saved=snapshot(run);
    require('./test-drive3d-network')(run, regional.dom.window, '2027 regional');
    const routeFields=({id,name,html,css,color_bg,color_text,stations,category,is_connector,connector_parent,loop_path,track_alignments,alignment_infill})=>
      ({id,name,html,css,color_bg,color_text,stations,category,is_connector,connector_parent,loop_path:loop_path||null,track_alignments:track_alignments||[],alignment_infill:alignment_infill||[]});
    assert.deepEqual(saved.lines.filter(l=>l.stations.length).map(routeFields),data.lines.filter(l=>l.stations.length).map(routeFields));
    const stationFields=({id,name,lat,lng,info,active,lines})=>({id,name,lat,lng,info,active,lines:lines.slice().sort((a,b)=>a-b)});
    assert.deepEqual(saved.stations.map(stationFields),data.stations.map(stationFields));
    assert.deepEqual(saved.transfers,data.transfers);
    assertNoInactiveLinks(run);
    for (const line of data.lines.filter(l=>l.loop_path)) {
      assert(run(`loop_is_closed(N_lines[${line.id}])`));
      const visits=line.loop_path.points.filter(p=>Number.isInteger(p)&&line.stations.includes(p));
      const pairs=visits.slice(1).map((to,i)=>[visits[i],to]);
      const actual=JSON.parse(run(`JSON.stringify(trip_trace_service_route(N_lines[${line.id}],false).map(e=>[e.from,e.to]))`));
      assert.deepEqual(actual,pairs,line.name);
      assert.equal(run(`trip_trace_service_route(N_lines[${line.id}],true)`),null);
    }
    const baseline=score(run);
    console.log('2027 regional starter',baseline);
    load(run,saved);
    assert.deepEqual(score(run),baseline);
    assert.deepEqual(snapshot(run),saved);
    // AirTrain models are assigned through the actual route planner and
    // preserved with the map without changing any route, station or score.
    run("trip_trace_open();$('#trip-trace-mode').val('service').trigger('change')");
    for(const [name,id] of [['AirTrain JFK','jfk-airtrain-2'],['AirTrain EWR','ewr-airtrain-6']]){
        const ref='find_line_by_name('+JSON.stringify(name)+')';
        run("$('#trip-trace-service').val(String("+ref+".id)).trigger('change')");
        assert(run("$('#trip-trace-fleet option[value=jfk-airtrain-4]').length===1 && $('#trip-trace-fleet option[value=ewr-airtrain-6]').length===1"));
        assert.equal(run("$('#trip-trace-fleet option[value=r160-10]').length"),0);
        assert.equal(run('drive3d_fleet_id('+ref+')'),'legacy');
        run("$('#trip-trace-fleet').val("+JSON.stringify(id)+").trigger('change')");
        assert.equal(run('drive3d_snapshot('+ref+',false).service.fleet'),id);
        assert.equal(run(ref+'.to_json().drive_fleet'),id);
    }
    const airportSave=snapshot(run);load(run,airportSave);
    assert.equal(run("drive3d_fleet_id(find_line_by_name('AirTrain JFK'))"),'jfk-airtrain-2');
    assert.equal(run("drive3d_fleet_id(find_line_by_name('AirTrain EWR'))"),'ewr-airtrain-6');
    assert.deepEqual(score(run),baseline);
    load(run,saved);assert.deepEqual(snapshot(run),saved);
    assert.deepEqual(regional.errors,[]);
  } finally {
    regional.dom.window.close();
  }

  // Isolate the click lifecycle from earlier map drags, zoom animations
  // and synthetic pointer events in other regression tests.
  const clickGame=await makeGame();
  try {
    const run=clickGame.run;
    // A real map click must never create multiple stations after opening
    // alignment tools. Leaflet 1.0 RC appends duplicate contextless handlers.
    // Use its actual DOM dispatcher and the offline geocoder, not a direct
    // call to handle_map_click or geocode_to_station.
    load(run,{lines:[],stations:[],transfers:[]});
    run(`enter_game();Object.defineProperty(navigator,'onLine',{configurable:true,value:false});
      var clickLine=find_line_by_name('E');N_active_line=clickLine;
      map.setView([40.74,-73.93],13,{animate:false});
      function mapClickListeners(){return (map._events.click||[]).filter(handler=>handler.fn===handle_map_click).length;}
      function clickMapDom(x,y){map.getContainer().dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:x,clientY:y}));}
      function clickStationDom(id){N_stations[id].marker.getElement().dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:400,clientY:400}));}`);
    assert.equal(run('mapClickListeners()'),1);
    run("clickMapDom(440,350);map.closePopup();map.stop();clickMapDom(570,380)");
    assert.equal(run('N_stations.length'),2);
    assert.equal(run('clickLine.stations.length'),2);
    for(let cycle=0;cycle<6;cycle++){
      run("$('#track-alignment-btn').trigger('click')");
      assert(run('track_alignment_is_open()'));
      assert.equal(run('mapClickListeners()'),1,'Opening alignment must not register another map callback');
      if(cycle%3===0)run("$('#alignment-close').trigger('click')");
      else if(cycle%3===1)run("$('#track-alignment-btn').trigger('click')");
      else run("$('#track-alignment-panel').trigger($.Event('keydown',{key:'Escape'}))");
      assert(!run('track_alignment_is_open()'));
      assert.equal(run('mapClickListeners()'),1);
    }
    run("$('#track-alignment-btn').trigger('click');$('#alignment-line').val(String(clickLine.id)).trigger('change');"+
      "$('#alignment-mode').val('custom').trigger('change');$('#alignment-pick-from').trigger('click');clickStationDom(0);"+
      "$('#alignment-pick-to').trigger('click');clickStationDom(1);clickMapDom(510,330)");
    assert.equal(run('track_alignment_editor.points.length'),1,'One background click adds exactly one via point');
    assert.equal(run('N_stations.length'),2);
    run("$('#alignment-close').trigger('click');clickMapDom(640,390)");
    assert.equal(run('N_stations.length'),3,'First build after alignment closes creates exactly one station');
    assert.equal(run('clickLine.stations.length'),3);
    // Opening and closing from a regular popup must neither strand nor add
    // a delayed listener. Clicking a marker is not a station build.
    run("clickStationDom(0)");
    assert.equal(run('N_stations.length'),3);
    assert(run('N_stations[0].marker.isPopupOpen()'),'Normal marker popup still opens');
    assert.equal(run('mapClickListeners()'),1);
    run("$('#track-alignment-btn').trigger('click');$('#alignment-close').trigger('click');clickMapDom(690,410)");
    assert.equal(run('N_stations.length'),4,'Editor closes the popup grace period without blocking a legitimate build');
    await new Promise(resolve=>setTimeout(resolve,1100));
    assert.equal(run('mapClickListeners()'),1,'No timeout re-registers the click handler');
    run("clickMapDom(730,420)");
    assert.equal(run('N_stations.length'),5);
    // The ordinary popup grace period still exists. It must expire normally
    // even when an invalid same-station transfer causes an early return.
    run("N_transfer_origin=0;N_transfer_state=1;clickStationDom(0);clickMapDom(755,400)");
    assert.equal(run('N_stations.length'),5,'Popup guard suppresses immediate accidental construction');
    assert.equal(run('N_transfer_state'),0);
    assert.equal(run('mapClickListeners()'),1);
    await new Promise(resolve=>setTimeout(resolve,1100));
    run("clickMapDom(755,400)");
    assert.equal(run('N_stations.length'),6,'Invalid transfer cannot leave map building permanently disabled');
    // Switching tools must keep the dispatcher singular. Loop editing receives
    // one point; trip tracing does not build stations at all.
    run("$('#track-alignment-btn').trigger('click');$('#loop-btn').trigger('click');"+
      "var loopClickBefore=loop_editor.points.length;clickMapDom(580,330)");
    assert(run('loop_is_open()&&!track_alignment_is_open()'));
    assert.equal(run('loop_editor.points.length'),run('loopClickBefore')+1);
    assert.equal(run('N_stations.length'),6);
    run("$('#trip-trace-toggle').trigger('click');clickMapDom(580,330)");
    assert(run('trip_trace_is_open()&&!loop_is_open()'));
    assert.equal(run('N_stations.length'),6);
    run("$('#trip-trace-close').trigger('click');clickMapDom(800,420)");
    assert.equal(run('N_stations.length'),7);
    assert.equal(run('mapClickListeners()'),1);
    const clickSave=snapshot(run);
    run("$('#track-alignment-btn').trigger('click')");
    load(run,clickSave);
    assert(!run('track_alignment_is_open()'),'Loading closes the editor');
    assert.equal(run('mapClickListeners()'),1);
    assert.deepEqual(snapshot(run),clickSave);
    run("N_active_line=find_line_by_name('E');clickMapDom(840,420)");
    assert.equal(run('N_stations.length'),8,'Map building recovers after loading without a page restart');
    assert.equal(run('mapClickListeners()'),1);
    run("N_active_line=null;clickMapDom(880,420)");
    assert.equal(run('N_stations.length'),8,'No selected service means no new station');
    console.log('Single map click dispatcher, station build/waypoint counts, popup cooldown, editor switching and load/reload passed.');

    assert.deepEqual(clickGame.errors, [], 'Map click lifecycle runtime errors');
  } finally {
    clickGame.dom.window.close();
  }

  const { dom, run, errors } = await makeGame();
  try {
    assert.equal(run('startup_ready'), true);
    assert.equal(run('demand.length'), 1625 * 1700);
    const binary = zlib.gunzipSync(fs.readFileSync(path.join(root, 'json/demand.u32.gz')));
    dom.window.testBinary = Uint8Array.from(binary).buffer;
    run('demand = demand_from_binary(testBinary)');
    assert.deepEqual(score(run), {riders: 0, fare: '$0.00', grade: 'F', rating: 0});
    // All starting choices are offered; the scratch choice stays empty.
    assert.equal(run("$('#game-start-scratch').length"), 1);
    assert.equal(run("$('#game-start-1972, #game-start-2016, #game-start-2025, #game-start-1963').length"), 0);
    assert.equal(run("$('#game-start-scratch').attr('aria-disabled')"), 'false');
    assert.equal(run("$('#game-load').attr('aria-disabled')"), 'false');
    run("$('#game-start-scratch').trigger('click')");
    assert.equal(run('N_game_started'), true);
    assert.equal(run('N_stations.length'), 0);
    assert.equal(run('N_transfers.length'), 0);
    assert(run('N_lines.every(line => line.stations.length === 0)'));
    assert.equal(run("$('#starter').css('display')"), 'none');
    assert.equal(run("$('#trip-trace-toggle').prop('disabled')"), false);
    // Built-in M, H and V use the new color groups without changing their IDs,
    // selector visibility or behavior when an older save contains old colors.
    const assertUpdatedPalette = () => {
      const expected = [
        {name:'M', id:9, color:'#FF6319', rgb:'rgb(255, 99, 25)', hidden:false, group:[1,3,5,9,39]},
        {name:'H', id:37, color:'#0039A6', rgb:'rgb(0, 57, 166)', hidden:true, group:[0,2,4,37,38]},
        {name:'V', id:39, color:'#FF6319', rgb:'rgb(255, 99, 25)', hidden:true, group:[1,3,5,9,39]}
      ];
      for (const {name,id,color,rgb,hidden,group} of expected) {
        assert.equal(run('N_lines['+id+'].name'), name);
        assert.equal(run('N_lines['+id+'].color_bg'), color);
        assert.equal(run('N_line_groups.filter(g=>g.lines.includes('+id+')).length'), 1);
        assert.equal(run('N_line_groups.find(g=>g.lines.includes('+id+')).name'), color);
        const button = "$('#option-section-lines [data-line-id="+id+"]')";
        assert.equal(run(button+'.length'),1);
        assert.equal(run(button+'[0].style.backgroundColor'),rgb);
        assert.equal(run(button+".hasClass('subway-hidden')"),hidden);
        assert.deepEqual(JSON.parse(run('JSON.stringify('+button+".parent().children('[data-line-id]').map(function(){return Number(this.dataset.lineId)}).get())")),group);
        assert.equal(run('trip_trace_bullet_icon(N_lines['+id+']).createIcon().firstElementChild.style.backgroundColor'),rgb);
      }
      assert.deepEqual(JSON.parse(run("JSON.stringify(N_line_groups.find(g=>g.name==='#0039A6').lines)")),[0,42,2,4,37,38,24]);
      assert.deepEqual(JSON.parse(run("JSON.stringify(N_line_groups.find(g=>g.name==='#FF6319').lines)")),[1,3,5,9,39]);
      assert.deepEqual(JSON.parse(run("JSON.stringify(N_line_groups.find(g=>g.name==='#996633').lines)")),[7,16]);
      assert.deepEqual(JSON.parse(run("JSON.stringify(N_line_groups.find(g=>g.name==='#00ADD0').lines)")),[40,27]);
    };
    assertUpdatedPalette();
    const paletteSave = snapshot(run);
    const legacyPaletteSave = JSON.parse(JSON.stringify(paletteSave));
    for (const [id, oldColor] of [[9,'#996633'],[37,'#FF6319'],[39,'#00ADD0']]) {
      legacyPaletteSave.lines[id].color_bg = oldColor;
      delete legacyPaletteSave.lines[id].appearance_customized;
    }
    load(run, legacyPaletteSave);
    assertUpdatedPalette();
    assert.deepEqual(snapshot(run), paletteSave, 'Legacy unedited colors should migrate to the new default palette');
    load(run, paletteSave);
    assertUpdatedPalette();

    // The four retired built-in IDs stay reserved without exposing routes.
    const retiredRoutes = {28: 'BQX', 41: 'MJ', 45: 'AirTrain JFK-Connectors', 46: 'TriboroRX'};
    const blankAfterRetirement = snapshot(run);
    assert.equal(run("N_lines.filter(l => l.name !== 'N/A').length"), 45);
    assert.equal(run("N_lines.length"), 97);
    assert.equal(run("find_line_by_name('A-Euclid').id"), 42);
    assert.equal(run("find_line_by_name('5-Nereid').id"), 48);
    assert.equal(run("find_line_by_name('AirTrain JFK-Howard').id"), 43);
    assert.equal(run("find_line_by_name('AirTrain JFK-Archer').id"), 44);
    assert.equal(run("find_line_by_name('AirTrain EWR').id"), 47);
    for (const [id, name] of Object.entries(retiredRoutes)) {
      assert.equal(run('find_line_by_name(' + JSON.stringify(name) + ')'), null);
      assert.equal(run('N_lines[' + id + '].name'), 'N/A');
      assert.equal(run('N_lines[' + id + '].category'), 'unassigned');
      assert.equal(run("$('#option-section-lines [data-line-id=" + id + "]').length"), 0);
      assert(run('N_line_groups.every(g => !g.lines.includes(' + id + '))'));
    }
    run("fill_connector_parent_list(); $('#add-lines').trigger('click')");
    for (const id of Object.keys(retiredRoutes)) {
      assert.equal(run("$('#connector-parent option[value=" + id + "]').length"), 0);
    }
    for (const id of [42,43,44,48]) assert.equal(run("$('#connector-group [data-line-id=" + id + "]').length"), 1);
    run("$('#add-lines').trigger('click')");
    assert.equal(run("add_custom_line('BQX','subway-line-long','#212121','#FFFFFF','light_rail').id"), 97, 'A new user route must not reuse a retired ID');
    assert.equal(run("make_connector(find_line_by_name('AirTrain JFK'),'Connectors')"), null);
    assert.equal(run("find_line_by_name('AirTrain JFK-Connectors').id"), 49);
    assert.equal(run("make_connector(N_lines[28],'Branch')"), 'Pick a line.');
    load(run, blankAfterRetirement);
    assert.deepEqual(snapshot(run), blankAfterRetirement, 'Blank saves must not recreate retired defaults');

    // Synthetic older save with all four retired routes in use. Preserve use
    // at original IDs as editable/deletable custom routes, including the
    // inherited AirTrain connector, with no automatic resurrection on delete.
    const retiredSave = JSON.parse(JSON.stringify(blankAfterRetirement));
    const fixture = json('tools/test-fixtures/legacy-starters/game-start-2025.json');
    retiredSave.stations = [{id:0,lat:40.75,lng:-73.99,name:'Legacy station',info:'Manhattan<br />Test',active:true,lines:[]}];
    for (const id of Object.keys(retiredRoutes)) {
      retiredSave.lines[id] = {...fixture.lines[id], stations:[0], draw_map:[]};
    }
    load(run, retiredSave);
    for (const [id, name] of Object.entries(retiredRoutes)) {
      assert.equal(run('find_line_by_name(' + JSON.stringify(name) + ').id'), Number(id));
      assert(run('is_user_added_line(N_lines[' + id + '])'));
      assert.equal(run('editable_line(N_lines[' + id + '])'), Number(id) !== 45);
      assert.equal(run('N_stations[0].lines.includes(' + id + ')'), true);
      const group = Number(id) === 45 ? '#custom-connector-group' : '#custom-lines';
      assert.equal(run("$('" + group + " [data-line-id=" + id + "]').length"), 1);
    }
    assert.equal(run("find_connector_parent(N_lines[45]).name"), 'AirTrain JFK');
    assert.equal(run("N_lines[28].category"), 'light_rail');
    assert.equal(run("N_lines[45].category"), 'airtrain');
    const restored = snapshot(run);
    load(run, restored);
    assert.deepEqual(snapshot(run), restored, 'Restored retired routes survive round trips');
    run("delete_line(N_lines[45]); delete_line(N_lines[28])");
    assert.equal(run("find_line_by_name('AirTrain JFK-Connectors')"), null);
    assert.equal(run("find_line_by_name('BQX')"), null);
    assert.equal(run("N_stations[0].active"), true);
    const afterRetiredDelete = snapshot(run);
    load(run, afterRetiredDelete);
    assert.deepEqual(snapshot(run), afterRetiredDelete, 'Deleted retired routes stay retired');
    load(run, blankAfterRetirement);

    // The legacy example saves remain test-only fixtures for compatibility and
    // ridership regression checks, not choices in the actual game.
    const expected = {
      1972: { riders: 6286073.249489939, fare: '$3.13', grade: 'B+', rating: 89.75252213698666 },
      2016: { riders: 6085822.915713152, fare: '$2.98', grade: 'B+', rating: 89.17044659185204 },
      2025: { riders: 6396987.664335847, fare: '$3.07', grade: 'B+', rating: 89.05554770948808 },
    };
    for (const year of [1972, 2016, 2025]) {
      const data = json('tools/test-fixtures/legacy-starters/game-start-' + year + '.json');
      load(run, data);
      const first = score(run);
      console.log(year, first);
      assert(Math.abs(first.riders - expected[year].riders) < 1e-6);
      assert(Math.abs(first.rating - expected[year].rating) < 1e-9);
      assert.equal(first.fare, expected[year].fare);
      assert.equal(first.grade, expected[year].grade);
      assertNoInactiveLinks(run);
      assert.equal(run('N_transfers.length'), data.transfers.length);
      for (const [id, name] of Object.entries(retiredRoutes)) {
        const used = data.lines[id].stations.some(sid => data.stations[sid].active);
        assert.equal(run('N_lines[' + id + '].name'), used ? name : 'N/A', 'Only occupied legacy retired routes are restored');
      }
      run('recalculate_all_ridership(RIDERSHIP_ADD)');
      assert.deepEqual(score(run), first, 'Recalculation must be deterministic and idempotent');
      const saved = snapshot(run);
      load(run, saved);
      assert.deepEqual(score(run), first, 'Save/load changed the score');
      assert.deepEqual(snapshot(run), saved, 'Save/load changed the network');
    }
    // The trip planner uses the currently drawn network, not a fixed NYC dataset.
    // Every served adjacency on the 2025 map must be represented in both directions.
    assert(run(`Array.from(trip_trace_graph().values()).flat().filter(edge => edge.line).length ===
      N_lines.reduce((count, line) => count + Math.max(0, line.stations.length - 1) * 2, 0)`));
    assert(run(`N_lines.filter(line => line && line.name !== 'N/A' && line.stations.length >= 2).every(line => {
      const route = trip_trace_service_route(line, false);
      return route && route.length === line.stations.length - 1 && route.every((edge,i) =>
        edge.line === line && edge.from === line.stations[i] && edge.to === line.stations[i+1]);
    })`), 'Every complete legacy fixture service follows its exact served station order');
    run(`N_game_started = true; trip_trace_open();
      var routeA = N_lines[0].stations[0], routeB = N_lines[0].stations[3];`);
    assert(run("$('#trip-trace-reverse').prop('disabled')"));
    run("N_stations[routeA].marker.fire('click')");
    assert(run("$('#trip-trace-reverse').prop('disabled')"));
    run("N_stations[routeB].marker.fire('click')");
    assert(!run("$('#trip-trace-reverse').prop('disabled')"));
    assert.equal(run("Number($('#trip-trace-from').val())"), run('routeA'));
    assert.equal(run("Number($('#trip-trace-to').val())"), run('routeB'));
    const beforeTrace = snapshot(run);
    const traceStatus = () => run("$('#trip-trace-status').text()");
    const nextStop = index => 'Next Stop: ' + run('trip_trace_station(trip_trace.route[' + index + '].to).name');
    run("trip_trace_run();");
    assert.equal(traceStatus(), nextStop(0));
    run("trip_trace_toggle_play();");
    assert(run('trip_trace.route.length > 0 && trip_trace.marker && trip_trace.frame === null'));
    assert(run("$('#trip-trace-summary li').length > 0"));
    const bulletLabel = () => run("trip_trace.marker.getElement().querySelector('.trip-trace-bullet').textContent");
    const bulletColors = () => JSON.parse(run("JSON.stringify([trip_trace.marker.getElement().firstElementChild.style.backgroundColor, trip_trace.marker.getElement().firstElementChild.style.color])"));
    assert.equal(bulletLabel(), 'A');
    assert.deepEqual(bulletColors(), ['rgb(0, 57, 166)', 'rgb(255, 255, 255)']);
    assert(run("trip_trace.marker.getElement().firstElementChild.getAttribute('aria-label') === 'A route'"));
    run('var iconBeforeProgress = trip_trace.marker.options.icon; trip_trace_set_progress(0.1)');
    assert(run('trip_trace.marker.options.icon === iconBeforeProgress'), 'Do not recreate the icon on each animation frame');
    run("var airportIcon = trip_trace_bullet_icon(find_line_by_name('AirTrain JFK')).createIcon()");
    assert.equal(run('airportIcon.textContent'), '✈');
    assert.equal(run('airportIcon.firstElementChild.style.color'), 'rgb(0, 0, 0)');
    // User-provided label text must not be inserted as executable markup.
    run(`var escapedBullet = trip_trace_bullet_icon({name:'Custom test',html:'<img src=x onerror=alert(1)>',css:'subway-line-long',color_bg:'#112233',color_text:'#FFFFFF'}).createIcon()`);
    assert.equal(run('escapedBullet.textContent'), '<img src=x onerror=alert(1)>');
    assert.equal(run("escapedBullet.querySelector('img')"), null);
    assert.deepEqual(snapshot(run), beforeTrace, 'Tracing must not change the save');
    assert(run("$('#trip-trace-follow').prop('checked') && trip_trace.follow"));
    assert(run("trip_trace.speed === 1 && Number($('#trip-trace-speed').val()) === 1 && $('#trip-trace-speed-value').text() === '1×'"));
    const centered = () => assert(run('map.latLngToContainerPoint(trip_trace.marker.getLatLng()).distanceTo(trip_trace_camera_target()) <= 1.5'), 'Follow should keep the dot centered');
    centered();
    const traceZoom = run('map.getZoom()');
    assert(run('trip_trace.dwellStops.length > 0 && trip_trace.dwell === null && trip_trace.nextDwell === 0'));
    assert(run('JSON.stringify(trip_trace.dwellStops.map(stop => stop.station)) === JSON.stringify(trip_trace.route.slice(0,-1).filter(edge => edge.line).map(edge => edge.to))'), 'Only intermediate served train stops should dwell');
    // Approach the first stop and advance exactly one second of playback
    // time while holding the incoming train, its station, and progress.
    run('trip_trace.elapsed = trip_trace.dwellStops[0].elapsed - 0.01; trip_trace_advance(100); trip_trace_render_current()');
    assert(run('trip_trace.dwell === trip_trace.dwellStops[0] && trip_trace.dwellRemaining === 1000 && trip_trace.nextDwell === 1'));
    assert.equal(traceStatus(), 'Stopped at ' + run('trip_trace_station(trip_trace.dwell.station).name') + '.');
    const dwellElapsed = run('trip_trace.elapsed');
    const dwellProgress = run("Number($('#trip-trace-progress').val())");
    const dwellPosition = JSON.stringify(run('trip_trace.marker.getLatLng()'));
    run("$('#trip-trace-speed').val('4').trigger('input')");
    assert(run("trip_trace.speed === 4 && $('#trip-trace-speed-value').text() === '4×'"));
    assert.equal(run('trip_trace.dwellRemaining'), 1000, 'Speed changes must not reset the station dwell');
    run('trip_trace_advance(400); trip_trace_render_current()');
    assert.equal(run('trip_trace.dwellRemaining'), 600);
    assert.equal(run('trip_trace.elapsed'), dwellElapsed);
    assert.equal(JSON.stringify(run('trip_trace.marker.getLatLng()')), dwellPosition);
    run('trip_trace_play(); trip_trace_toggle_play()');
    assert.match(run("$('#trip-trace-status').text()"), /Paused/);
    assert(run('trip_trace.frame === null && trip_trace.dwellRemaining === 600'));
    run('map.setZoom(18, {animate:false})');
    assert.equal(run('trip_trace.elapsed'), dwellElapsed);
    assert.equal(run("Number($('#trip-trace-progress').val())"), dwellProgress);
    assert(run('trip_trace.markerLine === trip_trace.dwell.part.line && trip_trace.dwellRemaining === 600'));
    centered();
    run("$('#trip-trace-speed').val('0.25').trigger('input')");
    assert.equal(run('trip_trace.dwellRemaining'), 600);
    assert.equal(run('trip_trace.speed'), 0.25);
    run('trip_trace_play()');
    assert.match(run("$('#trip-trace-status').text()"), /^Stopped at /);
    run('trip_trace_cancel_frame(); trip_trace_advance(599); trip_trace_render_current()');
    assert(run('trip_trace.dwellRemaining === 1 && trip_trace.dwell !== null'));
    assert.equal(run('trip_trace.elapsed'), dwellElapsed);
    run('trip_trace_advance(1); trip_trace_render_current()');
    assert(run('trip_trace.dwell === null && trip_trace.dwellRemaining === 0'));
    assert.equal(run('trip_trace.elapsed'), dwellElapsed);
    assert.equal(traceStatus(), nextStop(1), 'Announce the next served station as soon as the dwell ends');
    run('trip_trace_advance(100); trip_trace_render_current()');
    assert(run('trip_trace.elapsed') > dwellElapsed, 'Movement resumes automatically after one second');
    run(`map.setZoom(${traceZoom}, {animate:false}); trip_trace_replay(); trip_trace_cancel_frame()`);
    assert(run('trip_trace.elapsed === 0 && trip_trace.nextDwell === 0 && trip_trace.dwell === null'));
    assert.equal(run('trip_trace.speed'), 0.25, 'Replay must preserve the selected speed');
    assert.equal(traceStatus(), nextStop(0), 'Replay announces the first upcoming station');
    run("$('#trip-trace-speed').val('1').trigger('change')");
    run('trip_trace_set_progress(0.5)');
    centered();
    assert.equal(run('map.getZoom()'), traceZoom);
    // Zoom-aware timing slows the virtual clock, rather than changing the
    // total duration or jumping to a different point on the trip.
    run('map.setZoom(12, {animate:false}); trip_trace.elapsed = trip_trace.duration * 0.25; trip_trace_set_progress(0.25)');
    const overviewRate = run('trip_trace_playback_rate()');
    const preservedElapsed = run('trip_trace.elapsed');
    const beforeSpeedPosition = JSON.stringify(run('trip_trace.marker.getLatLng()'));
    run("$('#trip-trace-speed').val('0.5').trigger('input')");
    assert.equal(run('trip_trace_playback_rate()'), overviewRate * 0.5);
    assert.equal(run("$('#trip-trace-speed-value').text()"), '0.5×');
    assert.equal(run('trip_trace.elapsed'), preservedElapsed);
    assert.equal(JSON.stringify(run('trip_trace.marker.getLatLng()')), beforeSpeedPosition);
    run("$('#trip-trace-speed').val('4').trigger('input')");
    assert.equal(run('trip_trace_playback_rate()'), overviewRate * 4);
    run("$('#trip-trace-speed').val('1').trigger('change')");
    run('map.setZoom(18, {animate:false})');
    const closeRate = run('trip_trace_playback_rate()');
    assert(closeRate > 0 && closeRate < overviewRate, 'Close zoom must slow playback');
    run("$('#trip-trace-speed').val('2').trigger('input')");
    assert.equal(run('trip_trace_playback_rate()'), closeRate * 2, 'Speed must adjust even at high zoom');
    assert.equal(run('trip_trace.elapsed'), preservedElapsed);
    run("$('#trip-trace-speed').val('0.25').trigger('input')");
    assert.equal(run('trip_trace_playback_rate()'), closeRate * 0.25);
    run("$('#trip-trace-speed').val('1').trigger('change')");
    assert.equal(run('trip_trace.elapsed'), preservedElapsed, 'Zoom must not jump progress');
    assert.equal(run("Number($('#trip-trace-progress').val())"), 25);
    run('trip_trace.previousTime = 1000; trip_trace_tick(1100); trip_trace_cancel_frame()');
    assert(Math.abs(run('trip_trace.elapsed') - preservedElapsed - 100 * closeRate) < 1e-7, 'Tick must apply the zoom-dependent speed');
    run(`map.setZoom(${traceZoom}, {animate:false})`);
    assert(run('trip_trace_playback_rate() > 0'));
    centered();
    run("$('#trip-trace-follow').prop('checked', false).trigger('change')");
    const freeCenter = JSON.stringify(run('map.getCenter()'));
    run('trip_trace_set_progress(0.9)');
    assert.equal(JSON.stringify(run('map.getCenter()')), freeCenter, 'Overview mode should not move the map');
    run("$('#trip-trace-follow').prop('checked', true).trigger('change')");
    centered();
    run("map.fire('dragstart')");
    assert(run("!trip_trace.follow && !$('#trip-trace-follow').prop('checked')"));
    run("$('#trip-trace-follow').prop('checked', true).trigger('change'); trip_trace_set_progress(1); trip_trace_replay();");
    centered();
    assert(run('trip_trace.frame !== null'));
    // Reversing during playback must start a new return journey immediately.
    run("map.setZoom(17, {animate:false}); $('#trip-trace-speed').val('1.5').trigger('input'); $('#trip-trace-reverse').trigger('click')");
    assert.equal(run('map.getZoom()'), 17, 'Reverse with follow on must retain zoom');
    assert(run("trip_trace.speed === 1.5 && $('#trip-trace-speed-value').text() === '1.5×'"));
    assert(run("Number($('#trip-trace-from').val()) === routeB && Number($('#trip-trace-to').val()) === routeA"));
    assert(run('trip_trace.route[0].from === routeB && trip_trace.route[trip_trace.route.length - 1].to === routeA'));
    assert.equal(traceStatus(), nextStop(0), 'The return trip announces its own next station');
    assert(run('trip_trace.frame !== null && trip_trace.elapsed === 0 && trip_trace.endpoints.length === 2'));
    centered();
    // A map drag releases follow. The return trip must not fit to overview
    // just because follow is off, or silently re-enable it.
    run("map.fire('dragstart'); map.setZoom(18,{animate:false}); $('#trip-trace-reverse').trigger('click')");
    assert(run('trip_trace.route[0].from === routeA && trip_trace.route[trip_trace.route.length - 1].to === routeB'));
    assert.equal(run('map.getZoom()'), 18, 'Reverse after a map drag retains close zoom');
    assert(run("!trip_trace.follow && !$('#trip-trace-follow').prop('checked') && trip_trace.frame !== null"));
    const returnView = JSON.stringify(run('map.getCenter()'));
    run("$('#trip-trace-run').trigger('click')");
    assert.equal(run('map.getZoom()'), 18, 'Tracing the same return route again retains zoom');
    assert.equal(JSON.stringify(run('map.getCenter()')), returnView, 'Free camera view stays put');
    run("$('#trip-trace-replay').trigger('click')");
    assert.equal(run('map.getZoom()'), 18);
    assert.deepEqual(snapshot(run), beforeTrace, 'Reversing must not change the save');
    // An explicitly new journey with follow off still fits its full route.
    run("$('#trip-trace-to').val(String(N_lines[0].stations[4])).trigger('change'); $('#trip-trace-run').trigger('click')");
    assert(run('map.getZoom() <= 15 && !trip_trace.follow'), 'A new overview trip should still fit its route');
    run("$('#trip-trace-follow').prop('checked', true).trigger('change')");
    centered();
    run("$('#trip-trace-clear').trigger('click')");
    assert(run("$('#trip-trace-reverse').prop('disabled') && trip_trace.frame === null"));
    assert.equal(run('trip_trace.speed'), 1.5, 'Clearing a trip keeps the speed preference');
    run("$('#trip-trace-speed').val('1').trigger('change')");
    run("$('#trip-trace-from').val(String(routeA)).trigger('change'); $('#trip-trace-to').val(String(routeA)).trigger('change')");
    assert(run("$('#trip-trace-reverse').prop('disabled')"));
    run('trip_trace_close();');
    assert(run('!trip_trace.open && trip_trace.frame === null && trip_trace.marker === null && trip_trace.endpoints.length === 0'));
    load(run, {lines: [], stations: [], transfers: []});
    run(`var traceStations = [
       [40.75,-73.99,'Origin'], [40.751,-73.989,'Local Only'], [40.752,-73.99,'Junction'],
       [40.754,-73.99,'Walk To'], [40.756,-73.989,'Destination'], [40.76,-73.98,'Disconnected'], [40.757,-73.987,'Direct transfer destination']
       ];
       traceStations.forEach(function(p) { var station = new Station(p[0],p[1],p[2],'Test'); N_stations.push(station); });
       var express = find_line_by_name('A'), local = find_line_by_name('C'), onward = find_line_by_name('1'), yellow = find_line_by_name('Q');
       [0,2].forEach(id => express.insert_station_at_pos(id,express.stations.length));
       [0,1,2].forEach(id => local.insert_station_at_pos(id,local.stations.length));
       [3,4].forEach(id => onward.insert_station_at_pos(id,onward.stations.length));
       [4,6].forEach(id => yellow.insert_station_at_pos(id,yellow.stations.length));
       find_line_by_name('G').insert_station_at_pos(5,0);
       var traceWalk = new Transfer('2',3); traceWalk.draw(); N_transfers.push(traceWalk);
       redraw_all_lines();`);
    assert(run('express.draw_map.indexOf(1) !== -1'), 'Express test requires a pass-through stop');
    assert(run('trip_trace_graph().get(1).every(edge => edge.line !== express)'), 'Express may not board at skipped stops');
    assert(run('find_trip_trace_route(0,4).some(edge => edge.line === null)'), 'Route must include the explicit walking transfer');
    assert(run('find_trip_trace_route(4,0).some(edge => edge.parts[0].reverse)'), 'Reverse travel must reverse the drawn tracks');
    assert.equal(run('find_trip_trace_route(0,5)'), null);
    assert.equal(run('find_trip_trace_route(0,0)'), null);
    run(`trip_trace_open(); $('#trip-trace-from').val('0'); $('#trip-trace-to').val('5'); trip_trace_run();`);
    assert.match(run("$('#trip-trace-status').text()"), /No connected route/);
    run(`$('#trip-trace-to').val('4').trigger('change'); trip_trace_run(); trip_trace_cancel_frame();`);
    // Select the middle of each type of segment and confirm route identity.
    const selectTraceLeg = expr => run(`(function () {
      var distance = 0;
      for (var part of trip_trace.parts) {
        if (${expr}) { trip_trace_set_progress((distance + part.animationLength / 2) / trip_trace.totalLength); return true; }
        distance += part.animationLength;
      }
      return false;
    })()`);
    // A shared-station change switches directly to the next train bullet,
    // without displaying a XFER marker when no walking edge exists.
    run(`$('#trip-trace-from').val('3').trigger('change'); $('#trip-trace-to').val('6').trigger('change'); trip_trace_run(); trip_trace_cancel_frame();`);
    assert.equal(bulletLabel(), '1');
    assert.equal(traceStatus(), 'Next Stop: Destination');
    assert(run('trip_trace.route.every(edge => edge.line !== null)'));
    assert(run('trip_trace.dwellStops.length === 1 && trip_trace.dwellStops[0].station === 4'));
    run('trip_trace.elapsed = trip_trace.dwellStops[0].elapsed - 0.01; trip_trace_advance(100); trip_trace_render_current()');
    assert.equal(bulletLabel(), '1', 'Keep the incoming service during its station dwell');
    run('trip_trace_advance(1000); trip_trace_advance(100); trip_trace_render_current()');
    assert.equal(bulletLabel(), 'Q', 'Switch services only after dwelling at the transfer stop');
    assert.equal(traceStatus(), 'Next Stop: Direct transfer destination');
    assert(selectTraceLeg('part.line === yellow'));
    assert.equal(bulletLabel(), 'Q');
    assert.deepEqual(bulletColors(), ['rgb(252, 204, 10)', 'rgb(0, 0, 0)']);
    run(`$('#trip-trace-from').val('0').trigger('change'); $('#trip-trace-to').val('4').trigger('change'); trip_trace_run(); trip_trace_cancel_frame();`);
    assert.equal(bulletLabel(), 'A');
    assert(selectTraceLeg('part.line === express'));
    assert.equal(bulletLabel(), 'A', 'Express pass-through stations should not change the service');
    assert.equal(traceStatus(), 'Next Stop: Junction', 'Do not announce the unserved Local Only station');
    run('trip_trace.elapsed = trip_trace.route[0].parts[0].animationLength / trip_trace.totalLength * trip_trace.duration; trip_trace_advance(0)');
    assert.equal(traceStatus(), 'Next Stop: Junction', 'An express pass-through does not change the announcement');
    assert(run('trip_trace.dwellStops.length === 1 && trip_trace.dwellStops[0].station === 2'), 'Skip the unserved express station, the walking arrival, and the destination');
    assert(run('trip_trace.dwellStops[0].part.to === 2 && trip_trace.dwellStops[0].part.line === express'));
    run('trip_trace.elapsed = trip_trace.dwellStops[0].elapsed - 0.01; trip_trace_advance(100); trip_trace_render_current()');
    assert.equal(bulletLabel(), 'A', 'Stay aboard the train for the full station dwell before walking');
    run('trip_trace_advance(1000); trip_trace_advance(100); trip_trace_render_current()');
    assert.equal(bulletLabel(), 'XFER');
    assert.equal(traceStatus(), 'Next Stop: Walk To', 'Announce the walking transfer endpoint');
    run('trip_trace.elapsed = trip_trace.route[1].endElapsed - 0.01; trip_trace_advance(100); trip_trace_render_current()');
    assert.equal(traceStatus(), 'Next Stop: Destination', 'Update at a transfer endpoint even without a dwell');
    assert.equal(bulletLabel(), '1');
    assert(selectTraceLeg('part.line === null'));
    assert.equal(bulletLabel(), 'XFER');
    assert(run("trip_trace.marker.getElement().firstElementChild.classList.contains('trip-trace-bullet-walk')"));
    assert(selectTraceLeg('part.line === onward'));
    assert.equal(bulletLabel(), '1');
    assert.deepEqual(bulletColors(), ['rgb(238, 53, 46)', 'rgb(255, 255, 255)']);
    run('trip_trace.elapsed = trip_trace.duration; trip_trace_tick(0)');
    assert.match(run("$('#trip-trace-status').text()"), /Arrived at Destination/);
    assert(run('trip_trace.dwell === null && trip_trace.frame === null'));
    run("$('#trip-trace-reverse').trigger('click')");
    assert(run('trip_trace.route[0].from === 4 && trip_trace.route[trip_trace.route.length - 1].to === 0'));
    assert(run('trip_trace.route.some(edge => edge.line === null) && trip_trace.route.some(edge => edge.parts[0].reverse)'));
    assert.equal(bulletLabel(), '1');
    assert.equal(traceStatus(), 'Next Stop: Walk To');
    run('trip_trace_cancel_frame();');
    assert(run('trip_trace.dwellStops.length === 1 && trip_trace.dwellStops[0].station === 3 && trip_trace.nextDwell === 0 && trip_trace.dwell === null'));
    assert(selectTraceLeg('part.line === null'));
    assert.equal(bulletLabel(), 'XFER');
    assert(selectTraceLeg('part.line === express'));
    assert.equal(bulletLabel(), 'A');
    run('trip_trace_replay(); trip_trace_cancel_frame()');
    assert.equal(bulletLabel(), '1', 'Replay must restore the first service');
    run('trip_trace.elapsed = trip_trace.dwellStops[0].elapsed - 0.01; trip_trace_advance(100); trip_trace_render_current()');
    assert(run('trip_trace.dwell !== null && trip_trace.dwellRemaining === 1000'));
    run('traceWalk.undraw(); N_transfers = [];');
    assert(run('trip_trace.route === null && trip_trace.marker === null && trip_trace.frame === null && trip_trace.dwell === null && trip_trace.dwellStops.length === 0 && trip_trace.nextDwell === 0'));
    assert.equal(run('find_trip_trace_route(0,4)'), null);
    // Entire service follows the selected local even when a parallel express
    // connects the same terminals. Every intermediate served stop dwells.
    const fullServiceSave = snapshot(run);
    run("$('#trip-trace-mode').val('service').trigger('change')");
    assert(run("$('#trip-trace-station-fields').prop('hidden') && !$('#trip-trace-service-fields').prop('hidden')"));
    assert(run("$('#trip-trace-service option').filter(function(){return this.value===String(local.id)}).length === 1"));
    assert(run("$('#trip-trace-service option').filter(function(){return this.value===String(find_line_by_name('G').id)}).length === 0"), 'One-station services are excluded');
    assert(run("$('#trip-trace-run').prop('disabled') && $('#trip-trace-reverse').prop('disabled')"));
    run("$('#trip-trace-service').val(String(local.id)).trigger('change')");
    assert(!run("$('#trip-trace-fleet-fields').prop('hidden')"));
    assert(run("$('#trip-trace-fleet option[value=r160-10]').length===1"));
    run("$('#trip-trace-fleet').val('r160-10').trigger('change')");
    assert.equal(run("drive3d_snapshot(local,false).service.fleet"),'r160-10');
    assert.equal(run("local.to_json().drive_fleet"),'r160-10');
    assert.equal(run("$('#trip-trace-fleet-info').text().includes('Preview')||$('#trip-trace-fleet-info').text().includes('preview')"),true);
    run("$('#trip-trace-fleet').val('').trigger('change')");
    assert.equal(run("drive3d_snapshot(local,false).service.fleet"),undefined);
    assert.equal(run("local.to_json().drive_fleet"),undefined);
    assert.equal(run("$('#trip-trace-direction option:selected').text()"), 'To Junction');
    run("map.setZoom(17,{animate:false}); $('#trip-trace-run').trigger('click'); trip_trace_cancel_frame()");
    assert(run('trip_trace.route.every(edge => edge.line === local) && trip_trace.route.length === 2 && trip_trace.route[0].from === 0 && trip_trace.route[0].to === 1 && trip_trace.route[1].to === 2'));
    assert.equal(bulletLabel(), 'C');
    assert.equal(traceStatus(), 'Next Stop: Local Only');
    assert.equal(run('trip_trace.dwellStops[0].station'), 1);
    run("trip_trace_pick_station(4)");
    assert(run('trip_trace.route[0].line === local'), 'Map station clicks cannot change a service run');
    run('trip_trace.elapsed = trip_trace.dwellStops[0].elapsed - 0.01; trip_trace_advance(100); trip_trace_render_current()');
    assert.equal(traceStatus(), 'Stopped at Local Only.');
    run('trip_trace_advance(1000); trip_trace_render_current()');
    assert.equal(traceStatus(), 'Next Stop: Junction');
    run("$('#trip-trace-reverse').trigger('click'); trip_trace_cancel_frame()");
    assert.equal(run("$('#trip-trace-direction').val()"), 'reverse');
    assert.equal(run('map.getZoom()'), 17);
    assert(run('trip_trace.route.every(edge => edge.line === local && edge.parts.every(part => part.reverse)) && trip_trace.route[0].from === 2 && trip_trace.route[1].to === 0'));
    run("$('#trip-trace-service').val(String(express.id)).trigger('change'); $('#trip-trace-run').trigger('click'); trip_trace_cancel_frame()");
    assert(run('trip_trace.route.length === 1 && trip_trace.route[0].parts.length === 2 && trip_trace.dwellStops.length === 0'));
    assert.equal(traceStatus(), 'Next Stop: Junction');
    assert.equal(bulletLabel(), 'A');
    // A broken drawing must not produce a partial full-service trip.
    run('var savedTrack = local.tracks[0]; local.tracks[0] = null;');
    assert.equal(run('trip_trace_service_route(local, false)'), null);
    run('local.tracks[0] = savedTrack');
    assert.deepEqual(snapshot(run), fullServiceSave, 'Full-service runs must not change a save');
    run("$('#trip-trace-mode').val('stations').trigger('change')");
    assert(run("!$('#trip-trace-station-fields').prop('hidden') && $('#trip-trace-service-fields').prop('hidden') && trip_trace.route === null"));
    run('trip_trace_close();');

    // A stand-alone station, a line with a second station, and deletion/transfer cleanup.
    load(run, {lines: [], stations: [], transfers: []});
    run(`var a = new Station(40.75, -73.99, 'Test A', 'Manhattan<br />Test');
       a.borough = 'Manhattan'; N_stations.push(a); N_active_line.insert_station(a.id);
       calculate_ridership(a.id, RIDERSHIP_ADD);`);
    assert(score(run).riders > 0);
    run(`var b = new Station(40.751, -73.99, 'Test B', 'Manhattan<br />Test');
       b.borough = 'Manhattan'; N_stations.push(b); N_active_line.insert_station(b.id);
       calculate_ridership(b.id, RIDERSHIP_ADD); var t = new Transfer(a.id,b.id);
       t.draw(); N_transfers.push(t); a.del(); a.del(); t.undraw();`);
    assert.equal(run('N_transfers.length'), 0);
    assert.equal(run('a.riders'), 0);
    assertNoInactiveLinks(run);
    run('b.del(); b.del(); redraw_all_lines();');
    assert.deepEqual(score(run), {riders: 0, fare: '$0.00', grade: 'F', rating: 0});

    load(run, {lines: [], stations: [], transfers: []});
    run(`var zero = new Station(0,0,'Outside grid','None');
       N_stations.push(zero); N_active_line.insert_station(zero.id);
       calculate_ridership(zero.id,RIDERSHIP_ADD);`);
    assert.deepEqual(score(run), {riders: 0, fare: '$0.00', grade: 'F', rating: 0});
    run("line_select_click_handler($('.subway-selected').first())");
    assert.equal(run('N_active_line'), null);
    run('zero.generate_popup(); zero.del();');
    assert.deepEqual(score(run), {riders: 0, fare: '$0.00', grade: 'F', rating: 0});

    // Transfer deduplication across both endpoint orders, including existing
    // saves with legacy string IDs; station labels must display literal text.
    load(run,{lines:[],stations:[],transfers:[]});
    run(`var qaA=new Station(40.75,-73.99,'QA <b>Test</b> & Main','Manhattan<br />QA <i>Area</i>');
      N_stations.push(qaA);N_active_line.insert_station(qaA.id);
      var qaB=new Station(40.751,-73.99,'QA B','Manhattan<br />Test');
      N_stations.push(qaB);N_active_line.insert_station(qaB.id);
      redraw_all_lines();generate_route_diagram(N_active_line);`);
    assert.equal(run("$('<div>').html(qaA.generate_popup().getContent()).find('.station-name').text().trim()"),'QA <b>Test</b> & Main');
    assert.equal(run("$('<div>').html(qaA.generate_popup().getContent()).find('.station-name b,.station-info i:not(.fa)').length"),0);
    assert(run("$('#route-diagram .route-diagram-name').get().some(el=>el.textContent==='QA <b>Test</b> & Main')"));
    function addQAConnection(from,to){
      run(`transfer_station_event.call($('<div>').attr('id','transfer-${from}')[0]); N_stations[${to}].marker.fire('click');`);
    }
    addQAConnection(0,1);addQAConnection(0,1);addQAConnection(1,0);
    assert.equal(run('N_transfers.length'),1);
    assert.deepEqual(snapshot(run).transfers,[{s:0,e:1}]);
    const duplicateSave=snapshot(run);
    duplicateSave.transfers.push({s:'1',e:'0'}, {s:0,e:1});
    load(run,duplicateSave);
    assert.deepEqual(snapshot(run).transfers,[{s:0,e:1}]);
    assert.equal(run('trip_trace_graph().get(0).filter(e=>!e.line&&e.to===1).length'),1);

    // Remove one of multiple walking links from its opposite endpoint.
    // Use the real popup and delegated click handler, not station deletion.
    run(`var qaC=new Station(40.752,-73.99,'QA <C> & Park','Manhattan<br />Test');
      N_stations.push(qaC); N_active_line.insert_station(qaC.id);
      redraw_all_lines(); regenerate_popups();`);
    addQAConnection(0,2);
    assert.equal(run("$('<div>').html(N_stations[0].marker.getPopup().getContent()).find('.station-transfer-remove').length"),2);
    assert.equal(run("$('<div>').html(N_stations[0].marker.getPopup().getContent()).find('.station-transfer-destination').last().text().includes('QA <C> & Park')"),true);
    assert.equal(run("$('<div>').html(N_stations[0].marker.getPopup().getContent()).find('.station-transfer-destination c').length"),0);
    const beforeRemove = snapshot(run);
    run(`var removedTransferTrack=N_transfers[0].track, retainedTransferTrack=N_transfers[1].track;
      N_stations[1].marker.openPopup();
      N_transfer_state=1; N_transfer_origin=1;`);
    assert.equal(run("$('.leaflet-popup .station-transfer-toggle[data-station=1]').attr('aria-expanded')"),'false');
    assert.equal(run("$('.leaflet-popup .station-transfer-list').prop('hidden')"),true);
    const signBefore=run("$('.leaflet-popup .station-name')[0].outerHTML+$('.leaflet-popup .subway-lines')[0].outerHTML");
    run("$('.leaflet-popup .station-transfer-toggle[data-station=1]').trigger('click')");
    assert.equal(run("$('.leaflet-popup .station-transfer-list').prop('hidden')"),false);
    assert.equal(run("$('.leaflet-popup .station-transfer-toggle[data-station=1]').attr('aria-expanded')"),'true');
    assert.equal(run("$('.leaflet-popup .station-name')[0].outerHTML+$('.leaflet-popup .subway-lines')[0].outerHTML"),signBefore);
    run("$('.leaflet-popup .station-transfer-toggle[data-station=1]').trigger('click')");
    assert.equal(run("$('.leaflet-popup .station-transfer-list').prop('hidden')"),true);
    run("$('.leaflet-popup .station-transfer-toggle[data-station=1]').trigger('click')");
    run('N_stations[1].marker.closePopup(); N_stations[1].marker.openPopup()');
    assert.equal(run("$('.leaflet-popup .station-transfer-list').prop('hidden')"),true);
    run("$('.leaflet-popup .station-transfer-toggle[data-station=1]').trigger('click')");
    assert.equal(run("$('.leaflet-popup .station-transfer-remove[data-origin=1][data-end=0]').length"),1);
    run("$('.leaflet-popup .station-transfer-remove[data-origin=1][data-end=0]').trigger('click')");
    assert.equal(run('N_transfer_state'),0);
    assert.equal(run('N_transfer_origin'),-1);
    assert.equal(run('curve_layer.hasLayer(removedTransferTrack)'),false);
    assert.equal(run('curve_layer.hasLayer(retainedTransferTrack)'),true);
    assert.equal(run('transfer_exists(0,1)'),false);
    assert.equal(run('transfer_exists(2,0)'),true);
    assert.equal(run('(trip_trace_graph().get(0)||[]).filter(e=>!e.line&&e.to===1).length'),0);
    assert.equal(run('(trip_trace_graph().get(1)||[]).filter(e=>!e.line&&e.to===0).length'),0);
    assert.equal(run('trip_trace_graph().get(0).filter(e=>!e.line&&e.to===2).length'),1);
    assert.equal(run("$('<div>').html(N_stations[0].marker.getPopup().getContent()).find('.station-transfer-remove').length"),1);
    assert.equal(run("$('<div>').html(N_stations[1].marker.getPopup().getContent()).find('.station-transfer-list,.station-transfer-toggle').length"),0);
    assert.equal(run('remove_transfer(0,1)'),false,'A stale removal must not affect other links');
    const afterRemove = snapshot(run);
    assert.deepEqual(afterRemove.stations,beforeRemove.stations);
    assert.deepEqual(afterRemove.lines,beforeRemove.lines);
    assert.deepEqual(afterRemove.transfers,[{s:0,e:2}]);
    load(run,afterRemove);
    assert.deepEqual(snapshot(run).transfers,[{s:0,e:2}]);
    assert.equal(run("$('<div>').html(N_stations[2].marker.getPopup().getContent()).find('.station-transfer-remove').length"),1);
    addQAConnection(1,0);
    assert.equal(run('transfer_exists(0,1)'),true,'A removed link can be recreated');
    run('N_stations[2].del()');
    assert.equal(run('transfer_exists(0,2)'),false);
    assert.equal(run("$('<div>').html(N_stations[0].marker.getPopup().getContent()).find('.station-transfer-remove').length"),1);


    // OMNY fare: count only subway/rapid transit memberships. Keep the
    // current all-route definition of a platform and estimate each shared
    // station's subway ridership in proportion to its serving route entries.
    load(run, {lines: [], stations: [], transfers: []});
    run(`var fareMain = add_custom_line('Fare Subway','subway-line-long','#1267AA','#FFFFFF','subway');
      add_custom_line_selector(fareMain.name, fareMain.css, fareMain.color_bg, fareMain.color_text, fareMain);
      var fareRail = add_custom_line('Fare Commuter','subway-line-long','#334455','#FFFFFF','commuter_rail');
      var fareLight = add_custom_line('Fare Light Rail','subway-line-long','#55AA33','#FFFFFF','light_rail');
      var fareUnassigned = add_custom_line('Fare Unknown','subway-line-long','#777777','#FFFFFF','airtrain');
      // Emulate an older route that was loaded without a category.
      fareUnassigned.category = 'unassigned';
      make_connector(fareMain,'Branch');
      var fareBranch = find_line_by_name('Fare Subway-Branch');
      var fareAirport = find_line_by_name('AirTrain JFK');
      function test_fare_station(lat, lng, name, borough, lines) {
          var station = new Station(lat, lng, name, borough+'<br />Test');
          station.borough = borough;
          N_stations.push(station);
          lines.forEach(line => line.insert_station(station.id));
          return station;
      }
      var fareOnly = test_fare_station(40.75,-73.99,'Subway only','Manhattan',[fareMain]);
      var fareShared = test_fare_station(40.73,-73.99,'Shared modes','Manhattan',[fareMain,fareBranch,fareRail]);
      redraw_all_lines(); recalculate_all_ridership(RIDERSHIP_ADD); calculate_total_ridership();`);
    assert.equal(run('get_route_category(fareBranch)'), 'subway');
    assert(run('fareOnly.riders > 0 && fareShared.riders > 0'));
    assert.equal(run('subway_fare_inputs().platforms'), 3);
    assert(Math.abs(run('subway_fare_inputs().riders - (fareOnly.riders + fareShared.riders * 2/3)')) < 1e-6);
    const initialSubwayFare = run('calculate_omny_fare()');
    const initialAllMode = score(run);
    // Distant non-subway-only platforms/riders do not directly affect the
    // subway fare. They still count for the entire network and grade.
    run(`var fareOther = test_fare_station(40.7,-73.81,'Non-subway only','Queens',
       [fareRail,fareLight,fareAirport,fareUnassigned]);
      redraw_all_lines(); recalculate_all_ridership(RIDERSHIP_ADD); calculate_total_ridership();`);
    assert(run('fareOther.riders > 0'));
    assert.equal(run('number_of_active_platforms()'), 8);
    assert.equal(run('subway_fare_inputs().platforms'), 3);
    assert(Math.abs(run('calculate_omny_fare()') - initialSubwayFare) < 1e-9);
    const multiModeScore = score(run);
    assert(multiModeScore.riders > initialAllMode.riders);
    assert.notEqual(multiModeScore.rating, initialAllMode.rating);
    const multiModeSave = snapshot(run);
    load(run, multiModeSave);
    assert.deepEqual(score(run), multiModeScore, 'Category-dependent fares survive save/reload');

    // Reclassifying a main route updates both its connector and the actual
    // dashboard immediately, without requiring a manual ridership calculation.
    run(`var fareMainReloaded = find_line_by_name('Fare Subway');
      var fareBranchReloaded = find_line_by_name('Fare Subway-Branch');
      var fareEditError = apply_line_edit(fareMainReloaded,{
          label: fareMainReloaded.name, bg: fareMainReloaded.color_bg,
          fg: fareMainReloaded.color_text, category: 'commuter_rail'
      });`);
    assert.equal(run('fareEditError'), null);
    assert.equal(run('get_route_category(fareBranchReloaded)'), 'commuter_rail');
    assert.equal(run("$('#omny-cost').text()"), '$0.00');
    assert.equal(run('subway_fare_inputs().platforms'), 0);
    assert.equal(run('subway_fare_inputs().riders'), 0);
    const nonSubwayScore = score(run);
    assert.deepEqual(nonSubwayScore, {...multiModeScore, fare:'$0.00'});
    assert.equal(run("set_route_category(fareMainReloaded, 'subway')"), true);
    assert.equal(run("$('#omny-cost').text()"), multiModeScore.fare);
    assert.deepEqual(score(run), multiModeScore);
    run(`delete_station_event.call($('<div id="delete-0">')[0]);
      delete_station_event.call($('<div id="delete-1">')[0]);`);
    assert.equal(run('subway_fare_inputs().platforms'), 0);
    assert.equal(run("$('#omny-cost').text()"), '$0.00');
    assert(score(run).riders > 0, 'Remaining non-subway station still contributes demand');
    load(run, {lines: [], stations: [], transfers: []});

    // Full line editing: explicit categories, safe stable IDs and inherited metadata.
    run("initialize_game_state(); select_default_line(); refresh_line_controls()");
    assert.equal(run("typeof infer_route_category"), 'undefined');
    assert.equal(run("$('#route-category-panel, #route-category-select, #custom-line-category option[value=auto], #edit-line-shape').length"), 0);
    assert.equal(run("find_line_by_name('SIRR').category"), 'subway');
    assert.equal(run("get_route_category(find_line_by_name('AirTrain JFK-Howard'))"), 'airtrain');
    assert.equal(run("$('#edit-line-panel').css('display')"), 'none');
    assert.equal(run("$('#additional-options > .game-button').map(function(){return this.id}).get().join(',')"), 'add-lines,custom-line,add-express-btn,add-connector-btn,edit-line-btn,delete-line-btn,loop-btn,station-complex-toggle,track-alignment-btn', 'Station complexes and track alignment stay in the line tools menu');
    assert.equal(run("$('#edit-line-btn').css('display')"), 'none', 'No editor without a custom main line');
    assert.equal(run("$('#delete-line-btn').css('display')"), 'none', 'No delete action without a custom route');
    run("$('#edit-line-btn').trigger('click')");
    assert.equal(run("$('#edit-line-panel').css('display')"), 'none');
    const lockedBefore = snapshot(run);
    for (const route of ['A', 'SIRR', 'AirTrain JFK', 'A-Euclid', 'AirTrain JFK-Howard']) {
      const ref = 'find_line_by_name(' + JSON.stringify(route) + ')';
      assert.equal(run('editable_line(' + ref + ')'), false);
      assert.match(run('apply_line_edit(' + ref + ', {name:"Changed",label:"AX",bg:"#123456",fg:"#FEDCBA",category:"light_rail"})'), /Only custom main lines/);
      assert.equal(run('set_route_category(' + ref + ', "light_rail")'), false);
    }
    assert.deepEqual(snapshot(run), lockedBefore, 'Built-in mutation rejected even through direct calls');
    run("make_connector(find_line_by_name('A'), 'User Spur')");
    assert.equal(run("$('#edit-line-btn').css('display')"), 'none', 'A connector alone is not independently editable');
    assert.notEqual(run("$('#delete-line-btn').css('display')"), 'none', 'A custom connector can still be deleted');
    run("$('#edit-line-btn').trigger('click')");
    assert.equal(run("$('#edit-line-panel').css('display')"), 'none');
    assert.equal(run("editable_line(find_line_by_name('A-User Spur'))"), false);
    assert.match(run("apply_line_edit(find_line_by_name('A-User Spur'), {name:'A-User Branch',label:'A',bg:'#0039A6',fg:'#FFFFFF',category:'subway'})"), /Only custom main lines/);
    assert.equal(run("find_line_by_name('A-User Spur').connector_parent"), 'A');
    run("delete_line(find_line_by_name('A-User Spur'))");
    assert.equal(run("$('#edit-line-btn').css('display')"), 'none');
    assert.equal(run("$('#edit-line-panel').css('display')"), 'none');
    // Read-only does not rewrite prior saved built-in appearance edits.
    const priorVersionSave = snapshot(run);
    Object.assign(priorVersionSave.lines[0], {html: 'AX', color_bg: '#123456', color_text: '#FEDCBA', appearance_customized: true, category: 'light_rail'});
    load(run, priorVersionSave);
    assert.equal(run("find_line_by_name('A').html"), 'AX');
    assert.equal(run("find_line_by_name('A-Euclid').color_bg"), '#123456');
    assert.equal(run("get_route_category(find_line_by_name('A-Euclid'))"), 'light_rail');
    assert.equal(run("$('#edit-line-btn').css('display')"), 'none');
    run("$('#custom-line').trigger('click')");

    // Creation presets are the original palette, not saved recolors or custom groups.
    assert.equal(run("$('#custom-line-bg-presets button:not([data-saved-slot])').length"), 12);
    assert.equal(run("$('#custom-line-bg-presets button:not([data-saved-slot])').map(function(){return this.dataset.color}).get().join(',')"), run("N_line_group_defaults.map(g=>g.name).join(',')"));
    assert.equal(run("$('#custom-line-text-presets button:not([data-saved-slot])').map(function(){return this.dataset.color}).get().join(',')"), '#000000,#FFFFFF');
    assert.equal(run("$('#custom-line-bg-presets button[aria-pressed=true]').attr('data-color')"), '#808183');
    assert.equal(run("$('#custom-line-text-presets button[aria-pressed=true]').attr('data-color')"), '#FFFFFF');
    run("$('#custom-line-bg-presets button[data-color=\"#FCCC0A\"]').trigger('click'); $('#custom-line-text-presets button[data-color=\"#000000\"]').trigger('click')");
    assert.equal(run("$('#custom-line-css-bg').val()"), '#FCCC0A');
    assert.equal(run("$('#custom-line-css-text').val()"), '#000000');
    assert.equal(run("$('#custom-line-marker').css('background-color')"), 'rgb(252, 204, 10)');
    assert.equal(run("$('#custom-line-marker').css('color')"), 'rgb(0, 0, 0)');
    assert.equal(run("$('#custom-line-bg-presets button[aria-pressed=true]').attr('data-color')"), '#FCCC0A');
    run("$('#custom-line-css-bg').val('00933c').trigger('input'); $('#custom-line-css-text').val('#ffffff').trigger('input')");
    assert.equal(run("$('#custom-line-bg-presets button[aria-pressed=true]').attr('data-color')"), '#00933C');
    assert.equal(run("$('#custom-line-text-presets button[aria-pressed=true]').attr('data-color')"), '#FFFFFF');
    assert.equal(run("$('#custom-line-marker').css('background-color')"), 'rgb(0, 147, 60)');
    assert.equal(run("$('#custom-line-marker').css('color')"), 'rgb(255, 255, 255)');
    // The visual picker is independent for background/text and stays synced
    // with the editable hex fields and selected preset.
    assert.equal(run("$('#custom-line-bg-picker').prop('hidden')"), true);
    assert.equal(run("$('#custom-line-text-picker').prop('hidden')"), true);
    run("$('.custom-line-picker-toggle[aria-controls=custom-line-bg-picker]').trigger('click')");
    assert.equal(run("$('#custom-line-bg-picker').prop('hidden')"), false);
    assert.equal(run("$('.custom-line-picker-toggle[aria-controls=custom-line-bg-picker]').attr('aria-expanded')"), 'true');
    run("$('#custom-line-bg-picker-hue').val(240).trigger('input'); $('#custom-line-bg-picker-saturation').val(100).trigger('input'); $('#custom-line-bg-picker-brightness').val(50).trigger('input')");
    assert.equal(run("$('#custom-line-css-bg').val()"), '#000080');
    assert.equal(run("$('#custom-line-marker').css('background-color')"), 'rgb(0, 0, 128)');
    assert.equal(run("$('#custom-line-css-text').val()"), '#ffffff', 'Background tuning must not change text');
    assert.equal(run("$('#custom-line-bg-presets button[aria-pressed=true]').length"), 0);
    // Adjust from black without losing the selected blue hue and saturation.
    run("$('#custom-line-bg-picker-brightness').val(0).trigger('input')");
    assert.equal(run("$('#custom-line-css-bg').val()"), '#000000');
    run("$('#custom-line-bg-picker-brightness').val(100).trigger('input')");
    assert.equal(run("$('#custom-line-css-bg').val()"), '#0000FF');
    // Exercise pointer interaction with a deterministic square bounding box.
    run(`var square = $('#custom-line-bg-picker .custom-line-color-square')[0];
      square.getBoundingClientRect = () => ({left: 10, top: 20, width: 100, height: 100});
      function colorPointer(type, x, y) {
        var event = new MouseEvent(type, {clientX:x, clientY:y, button:0, bubbles:true});
        Object.defineProperty(event, 'pointerId', {value:1});
        square.dispatchEvent(event);
      }
      colorPointer('pointerdown', 60, 70)`);
    assert.equal(run("$('#custom-line-css-bg').val()"), '#404080');
    run("colorPointer('pointermove', 110, 20); colorPointer('pointerup', 110, 20)");
    assert.equal(run("$('#custom-line-css-bg').val()"), '#0000FF');
    run("colorPointer('pointermove', 10, 120)");
    assert.equal(run("$('#custom-line-css-bg').val()"), '#0000FF', 'Dragging stops on release');
    // Open text picker; it must close the background picker.
    run("$('.custom-line-picker-toggle[aria-controls=custom-line-text-picker]').trigger('click')");
    assert.equal(run("$('#custom-line-bg-picker').prop('hidden')"), true);
    assert.equal(run("$('#custom-line-text-picker').prop('hidden')"), false);
    run("$('#custom-line-text-picker-hue').val(0).trigger('input'); $('#custom-line-text-picker-saturation').val(100).trigger('input'); $('#custom-line-text-picker-brightness').val(100).trigger('input')");
    assert.equal(run("$('#custom-line-css-text').val()"), '#FF0000');
    assert.equal(run("$('#custom-line-marker').css('color')"), 'rgb(255, 0, 0)');
    assert.equal(run("$('#custom-line-css-bg').val()"), '#0000FF');
    run("$('#custom-line-text-picker-brightness').val(0).trigger('input')");
    assert.equal(run("$('#custom-line-text-presets button[aria-pressed=true]').attr('data-color')"), '#000000');
    run("$('#custom-line-bg-presets button[data-color=\"#00933C\"]').trigger('click'); $('#custom-line-text-presets button[data-color=\"#FFFFFF\"]').trigger('click')");
    assert.equal(run("Number($('#custom-line-bg-picker-brightness').val())"), 147 / 255 * 100, 'Preset synchronizes brightness');
    assert.equal(run("Number($('#custom-line-text-picker-brightness').val())"), 100);
    run("$('#custom-line-text-picker-hue').trigger($.Event('keydown',{key:'Escape'}))");
    assert.equal(run("$('#custom-line-text-picker').prop('hidden')"), true);
    assert.equal(run("$('.custom-line-picker-toggle[aria-controls=custom-line-text-picker]').attr('aria-expanded')"), 'false');
    // Saved swatches are separate from the built-in palette and persist locally.
    assert.equal(run("$('#custom-line-bg-presets .custom-line-empty-slot').length"), 8);
    assert.equal(run("$('#custom-line-text-presets .custom-line-empty-slot').length"), 4);
    assert.equal(run("$('#custom-line-bg-presets button').last().attr('data-saved-slot')"), '7');
    assert.equal(run("$('#custom-line-text-presets button').last().attr('data-saved-slot')"), '3');
    // Growing the palette preserves every previous slot in its original position.
    run("localStorage.setItem('bns.slot-count-test',JSON.stringify(['#123456','#654321','#000000','#FFFFFF','#112233','#445566']))");
    assert.equal(run("JSON.stringify(read_custom_color_slots('bns.slot-count-test',8))"), '["#123456","#654321","#000000","#FFFFFF","#112233","#445566",null,null]');
    run("localStorage.setItem('bns.slot-count-test',JSON.stringify(['#123456','#654321','#000000']))");
    assert.equal(run("JSON.stringify(read_custom_color_slots('bns.slot-count-test',4))"), '["#123456","#654321","#000000",null]');
    run("localStorage.removeItem('bns.slot-count-test')");
    run("$('#custom-line-bg-presets [data-saved-slot=7]').trigger('click')");
    assert.equal(run("$('#custom-line-bg-picker').prop('hidden')"), false);
    assert.equal(run("$('#custom-line-bg-picker .custom-line-slot-actions').prop('hidden')"), false);
    run("$('#custom-line-bg-picker-hue').val(30).trigger('input'); $('#custom-line-bg-picker-saturation').val(100).trigger('input'); $('#custom-line-bg-picker-brightness').val(80).trigger('input')");
    assert.equal(run("$('#custom-line-css-bg').val()"), '#CC6600');
    assert.equal(run("$('#custom-line-bg-presets [data-saved-slot=7]').attr('data-color')"), undefined, 'Slot stays empty until Save');
    run("$('#custom-line-bg-picker .custom-line-save-slot').trigger('click')");
    assert.equal(run("$('#custom-line-bg-presets [data-saved-slot=7]').attr('data-color')"), '#CC6600');
    assert.equal(run("$('#custom-line-bg-picker').prop('hidden')"), true);
    assert.equal(run("JSON.parse(localStorage.getItem('bns.custom-colors.v1.custom-line-bg-picker'))[7]"), '#CC6600');
    assert.equal(run("read_custom_color_slots('bns.custom-colors.v1.custom-line-bg-picker', 8)[7]"), '#CC6600');
    assert.equal(run("$('#custom-line-text-presets .custom-line-empty-slot').length"), 4, 'Independent palettes');
    run("$('#custom-line-bg-presets button[data-color=\"#00933C\"]').trigger('click'); $('#custom-line-bg-presets [data-saved-slot=7]').trigger('click')");
    assert.equal(run("$('#custom-line-css-bg').val()"), '#CC6600');
    assert.equal(run("$('#custom-line-marker').css('background-color')"), 'rgb(204, 102, 0)');
    assert.equal(run("$('#custom-line-bg-picker').prop('hidden')"), true, 'Filled swatch selects without opening picker');
    run("$('.custom-line-picker-toggle[aria-controls=custom-line-bg-picker]').trigger('click'); $('#custom-line-bg-picker-brightness').val(50).trigger('input'); $('#custom-line-bg-picker .custom-line-save-slot').trigger('click')");
    assert.equal(run("$('#custom-line-bg-presets [data-saved-slot=7]').attr('data-color')"), '#804000', 'Selected slot can be updated using Pick');
    run("$('#custom-line-bg-presets [data-saved-slot=7]').trigger('click'); $('.custom-line-picker-toggle[aria-controls=custom-line-bg-picker]').trigger('click'); $('#custom-line-bg-picker .custom-line-clear-slot').trigger('click')");
    assert.equal(run("$('#custom-line-bg-presets [data-saved-slot=7]').hasClass('custom-line-empty-slot')"), true);
    assert.equal(run("read_custom_color_slots('bns.custom-colors.v1.custom-line-bg-picker', 8)[7]"), null);
    run("$('#custom-line-text-presets [data-saved-slot=3]').trigger('click'); $('#custom-line-text-picker-hue').val(120).trigger('input'); $('#custom-line-text-picker-saturation').val(100).trigger('input'); $('#custom-line-text-picker-brightness').val(50).trigger('input'); $('#custom-line-text-picker .custom-line-cancel-slot').trigger('click')");
    assert.equal(run("$('#custom-line-text-presets [data-saved-slot=3]').hasClass('custom-line-empty-slot')"), true, 'Cancel never saves');
    run("$('#custom-line-text-presets [data-saved-slot=3]').trigger('click'); $('#custom-line-text-picker .custom-line-save-slot').trigger('click')");
    assert.equal(run("$('#custom-line-text-presets [data-saved-slot=3]').attr('data-color')"), '#008000');
    assert.equal(run("read_custom_color_slots('bns.custom-colors.v1.custom-line-text-picker', 4)[3]"), '#008000');
    run("$('#custom-line-bg-presets button[data-color=\"#00933C\"]').trigger('click'); $('#custom-line-text-presets button[data-color=\"#FFFFFF\"]').trigger('click')");
    const beforeInvalidColor = snapshot(run);
    run("$('#custom-line-name').val('Custom Airport').trigger('input'); $('#custom-line-css-bg').val('nope').trigger('input'); $('#custom-line-add').trigger('click')");
    assert.equal(run("$('#custom-line-bg-presets button[aria-pressed=true]').length"), 0);
    assert.match(run("$('#custom-line-error').text()"), /six-digit hex color/);
    assert.equal(run("$('#custom-line-marker').css('background-color')"), 'rgb(0, 147, 60)', 'Invalid typing retains the last valid preview');
    assert.deepEqual(snapshot(run), beforeInvalidColor, 'Invalid colors do not create a line or consume an ID');

    // Only four actual transit modes are selectable in either form. The
    // disabled blank prompt is not a category and cannot be committed.
    for (const id of ['custom-line-category', 'edit-line-value']) {
      assert.equal(run("$('#"+id+" option:not(:disabled)').map(function(){return this.value}).get().join(',')"),
        'subway,commuter_rail,light_rail,airtrain');
      assert.equal(run("$('#"+id+" option[value=unassigned]').length"), 0);
      assert(run("$('#"+id+" option[value=\"\"]').prop('disabled')"));
    }
    assert.equal(run("document.getElementById('custom-line-category').value"), '');
    const beforeMissingCategory = snapshot(run);
    run("$('#custom-line-name').val('PATH').trigger('input'); $('#custom-line-css-bg').val('#123456').trigger('input'); $('#custom-line-css-text').val('#FFFFFF').trigger('input'); $('#custom-line-add').trigger('click')");
    assert.match(run("$('#custom-line-error').text()"), /Choose a transit category/);
    assert.equal(run("$('#custom-line-options').css('display')"), 'block');
    assert.deepEqual(snapshot(run), beforeMissingCategory, 'A recognizable name does not infer or default a category');
    for (const value of [undefined, 'unassigned', 'invalid']) {
      const arg = value === undefined ? 'undefined' : JSON.stringify(value);
      assert.equal(run("add_custom_line('PATH','subway-line-long','#123456','#FFFFFF',"+arg+")"), null);
    }
    assert.deepEqual(snapshot(run), beforeMissingCategory, 'Invalid direct creation cannot consume an ID');
    run("add_custom_line('PATH','subway-line-long','#123456','#FFFFFF','subway'); add_custom_line_selector('PATH','subway-line-long','#123456','#FFFFFF')");
    assert.equal(run("find_line_by_name('PATH').category"), 'subway');
    assert.equal(run("set_route_category(find_line_by_name('PATH'),'unassigned')"), false);
    const assignedTypeSave = snapshot(run);
    assert.match(run("apply_line_edit(find_line_by_name('PATH'),{label:'PATH',bg:'#123456',fg:'#FFFFFF',category:'unassigned'})"), /Choose a transit category/);
    assert.deepEqual(snapshot(run), assignedTypeSave, 'An assigned route cannot be changed back to unassigned');
    run("add_custom_line('New Haven Line','subway-line-long','#123456','#FFFFFF','commuter_rail'); add_custom_line_selector('New Haven Line','subway-line-long','#123456','#FFFFFF')");
    assert.equal(run("find_line_by_name('New Haven Line').category"), 'commuter_rail');
    run("$('#custom-line-name').val('Custom Airport').trigger('input'); $('#custom-line-css-bg').val('123456').trigger('input'); $('#custom-line-css-text').val('#fedcba').trigger('input'); $('#custom-line-category').val('airtrain')");
    assert.equal(run("$('#custom-line-bg-presets button[aria-pressed=true], #custom-line-text-presets button[aria-pressed=true]').length"), 0);
    assert.equal(run("$('#custom-line-marker').css('background-color')"), 'rgb(18, 52, 86)');
    assert.equal(run("$('#custom-line-marker').css('color')"), 'rgb(254, 220, 186)');
    // A picked text color is stored through the same path as typed colors.
    run("$('.custom-line-picker-toggle[aria-controls=custom-line-text-picker]').trigger('click'); $('#custom-line-text-picker-hue').val(150).trigger('input'); $('#custom-line-text-picker-saturation').val(100).trigger('input'); $('#custom-line-text-picker-brightness').val(100).trigger('input')");
    assert.equal(run("$('#custom-line-css-text').val()"), '#00FF80');
    run("$('#custom-line-add').trigger('click')");
    assert.equal(run("find_line_by_name('Custom Airport').category"), 'airtrain');
    assert.equal(run("find_line_by_name('Custom Airport').color_bg"), '#123456');
    assert.equal(run("find_line_by_name('Custom Airport').color_text"), '#00FF80');
    assert.equal(run("$('#custom-line-text-picker').prop('hidden')"), true);

    assert.equal(run("document.getElementById('custom-line-category').value"), '');
    assert.equal(run("make_connector(find_line_by_name('Custom Airport'),'Terminal')"), null);
    run("var editParentId = find_line_by_name('Custom Airport').id, editConnectorId = find_line_by_name('Custom Airport-Terminal').id");
    assert.notEqual(run("$('#edit-line-btn').css('display')"), 'none');
    assert.notEqual(run("$('#delete-line-btn').css('display')"), 'none');
    assert.equal(run("$('#edit-line-btn').next().attr('id')"), 'edit-line-panel', 'Open edit form remains directly below Edit Line');
    run("$('#edit-line-btn').trigger('click'); $('#delete-line-btn').trigger('click')");
    assert.equal(run("$('#edit-line-panel').css('display')"), 'none');
    assert.notEqual(run("$('#delete-line-panel').css('display')"), 'none');
    run("$('#edit-line-btn').trigger('click')");
    assert.equal(run("$('#delete-line-panel').css('display')"), 'none');
    assert(run("$('#edit-line-line option').toArray().every(o=>editable_line(find_line_by_id(o.value)))"));
    assert.equal(run("$('#edit-line-line option').filter(function(){return this.value===String(editConnectorId)}).length"), 0);
    run("$('#edit-line-line').val(String(editParentId)).trigger('change')");
    assert.equal(run("$('#edit-line-name, label[for=edit-line-name]').length"), 0, 'The name field is absent, not merely disabled');
    assert.match(run("$('#edit-line-line option:selected').text()"), /^Custom Airport · /);
    assert.equal(run("$('#edit-line-bullet').prop('disabled')"), false);
    run("$('#edit-line-bullet').val('AX').trigger('input'); $('#edit-line-value').val('commuter_rail')");
    assert.equal(run("$('#edit-line-preview-bullet .content').text()"), 'AX');
    assert.equal(run("find_line_by_id(editParentId).category"), 'airtrain', 'Preview must not commit');
    const beforeRename = snapshot(run);
    assert.match(run("apply_line_edit(find_line_by_id(editParentId), {name:'Airport Link',label:'AX',bg:'#445566',fg:'#FFFF00',category:'commuter_rail'})"), /Line names are locked/);
    assert.deepEqual(snapshot(run), beforeRename, 'Programmatic name changes must be rejected without mutating any attributes');
    run("$('#edit-line-bullet').val('AX').trigger('input'); $('#edit-line-bg').val('#445566'); $('#edit-line-text').val('#FFFF00'); $('#edit-line-value').val('commuter_rail'); $('#edit-line-save').trigger('click')");
    assert.equal(run("find_line_by_id(editParentId).name"), 'Custom Airport');
    assert.match(run("$('#edit-line-line option:selected').text()"), /^Custom Airport · /);
    assert.equal(run("find_line_by_id(editParentId).html"), 'AX');
    assert.equal(run("find_line_by_id(editParentId).css"), 'subway-line');
    assert.equal(run("find_line_by_id(editConnectorId).name"), 'Custom Airport-Terminal');
    assert.equal(run("find_line_by_id(editConnectorId).connector_parent"), 'Custom Airport');
    assert.equal(run("find_line_by_id(editConnectorId).category"), 'commuter_rail');
    assert.equal(run("find_line_by_id(editConnectorId).html"), 'AX');
    assert.equal(run("find_line_by_id(editConnectorId).color_bg"), '#445566');
    run("$('.subway-clickable').removeClass('subway-selected'); $('#custom-lines [data-line-id='+editParentId+']').trigger('click')");
    assert.equal(run("N_active_line.id"), run('editParentId'), 'Duplicate bullet label cannot select A instead');
    assert.match(run("apply_line_edit(find_line_by_id(editConnectorId), {name:'Custom Airport-T2',label:'AX',bg:'#445566',fg:'#FFFF00',category:'commuter_rail'})"), /Only custom main lines/);
    assert.equal(run("find_line_by_id(editConnectorId).name"), 'Custom Airport-Terminal');
    assert.equal(run("find_line_by_id(editConnectorId).connector_parent"), 'Custom Airport');
    run("$('#edit-line-cancel').trigger('click'); $('.subway-clickable').removeClass('subway-selected'); $('#custom-connector-group [data-line-id='+editConnectorId+']').trigger('click'); $('#edit-line-btn').trigger('click')");
    assert.equal(run("$('#edit-line-line').val()"), run('String(editParentId)'), 'Selecting a connector opens its editable parent');
    const typeSave = snapshot(run);
    load(run, typeSave);
    assert.equal(run("$('#edit-line-panel').css('display')"), 'none');
    assert.deepEqual(snapshot(run), typeSave, 'All edits and connector inheritance must survive reload');
    assert.equal(run("$('#custom-line-text-presets [data-saved-slot=3]').attr('data-color')"), '#008000', 'Saved swatches survive map reload');
    run("localStorage.setItem('bns.invalid-color-test',JSON.stringify(['bogus','#00aaff',null,123]))");
    assert.equal(run("JSON.stringify(read_custom_color_slots('bns.invalid-color-test', 4))"), '[null,"#00AAFF",null,null]');
    run("localStorage.removeItem('bns.invalid-color-test')");
    assert.equal(run("$('#option-section-lines [data-line-id=0] .content').text()"), 'AX');
    assert.equal(run("$('#custom-lines [data-line-id='+editParentId+'] .content').text()"), 'AX');
    const legacyTypeSave = JSON.parse(JSON.stringify(typeSave));
    legacyTypeSave.lines.forEach(line => delete line.category);
    // Support a missing category, the explicit unassigned sentinel and an
    // invalid old value. Neither is inferred from names or forced on load.
    legacyTypeSave.lines.find(line => line.name === 'PATH').category = 'unassigned';
    legacyTypeSave.lines.find(line => line.name === 'New Haven Line').category = 'obsolete_category';
    legacyTypeSave.lines.find(line => line.id === run('editConnectorId')).category = 'subway';
    load(run, legacyTypeSave);
    assert.equal(run("find_line_by_name('SIRR').category"), 'subway');
    assert.equal(run("get_route_category(find_line_by_name('AirTrain JFK-Howard'))"), 'airtrain');
    assert.equal(run("find_line_by_name('PATH').category"), 'unassigned');
    assert.equal(run("find_line_by_name('New Haven Line').category"), 'unassigned');
    assert.equal(run("get_route_category(find_line_by_id(editConnectorId))"), 'unassigned');
    const unclassifiedSave = snapshot(run);
    load(run, unclassifiedSave);
    assert.deepEqual(snapshot(run), unclassifiedSave, 'Legacy classification can be postponed across saves');
    run("$('#edit-line-btn').trigger('click'); $('#edit-line-line').val(String(find_line_by_name('PATH').id)).trigger('change')");
    assert.equal(run("document.getElementById('edit-line-value').value"), '');
    assert.match(run("$('#edit-line-line option:selected').text()"), /Needs category/);
    run("$('#edit-line-save').trigger('click')");
    assert.match(run("$('#edit-line-message').text()"), /Choose a transit category/);
    assert.deepEqual(snapshot(run), unclassifiedSave, 'Leaving the legacy category blank does not modify the route');
    run("$('#edit-line-value').val('subway'); $('#edit-line-save').trigger('click')");
    assert.equal(run("find_line_by_name('PATH').category"), 'subway');
    assert.equal(run("document.getElementById('edit-line-value').value"), 'subway');
    run("$('#edit-line-line').val(String(editParentId)).trigger('change')");
    assert.equal(run("document.getElementById('edit-line-value').value"), '');
    run("$('#edit-line-value').val('commuter_rail'); $('#edit-line-save').trigger('click')");
    assert.equal(run("find_line_by_id(editParentId).category"), 'commuter_rail');
    assert.equal(run("get_route_category(find_line_by_id(editConnectorId))"), 'commuter_rail');
    assert.equal(run("find_line_by_name('New Haven Line').category"), 'unassigned', 'Other old routes remain untouched');
    const classifiedSave = snapshot(run);
    load(run, classifiedSave);
    assert.deepEqual(snapshot(run), classifiedSave, 'Explicit assignments and unresolved legacy lines survive reload');
    run("delete_line(find_line_by_id(editParentId))");
    assert.equal(run("$('#option-section-lines [data-line-id=0] .content').text()"), 'AX', 'Deleting custom duplicate bullet does not remove built-in A');
    assert(run("N_lines.filter(l => l.name === 'N/A').every(l => l.category === 'unassigned')"));

    // Bullet uniqueness: exact visible text + background color, regardless of
    // text color or category. Main routes only; no mutation on rejection.
    load(run, {lines: [], stations: [], transfers: []});
    const bulletStart = snapshot(run);
    assert.equal(run("add_custom_line('✈','subway-line','#fff200','#FFFFFF','airtrain')"), null, 'Decoded AirTrain symbol and hex case must collide');
    assert.equal(run("add_custom_line('S','subway-line','#808183','#000000','subway')"), null, 'Built-in shuttle bullets are reserved');
    assert.deepEqual(snapshot(run), bulletStart, 'Direct creation collision must not consume a line or alter data');

    run("$('#custom-line').trigger('click'); $('#custom-line-name').val('Green Route').trigger('input'); $('#custom-line-category').val('subway'); $('#custom-line-bg-presets button[data-color=\"#00933C\"]').trigger('click'); $('#custom-line-text-presets button[data-color=\"#FFFFFF\"]').trigger('click'); $('#custom-line-add').trigger('click')");
    run("var greenAA = find_line_by_name('Green Route');");
    assert.equal(run("greenAA.color_bg"), '#00933C');
    assert.equal(run("greenAA.color_text"), '#FFFFFF');
    assert(run("N_line_groups.find(g=>g.name === '#00933C').lines.includes(greenAA.id)"), 'Preset color shares the original track group');
    assert.equal(run("make_connector(greenAA,'Branch')"), null);
    run("$('#edit-line-btn').trigger('click'); $('#edit-line-line').val(String(greenAA.id)).trigger('change'); $('#edit-line-bullet').val('AA').trigger('input'); $('#edit-line-save').trigger('click')");
    assert.equal(run("greenAA.html"), 'AA');
    assert.equal(run("find_line_by_name('Green Route-Branch').html"), 'AA');
    const ownBullet = snapshot(run);
    run("$('#edit-line-save').trigger('click')");
    assert.match(run("$('#edit-line-message').text()"), /^Updated Green Route/);
    assert.deepEqual(snapshot(run), ownBullet, 'Saving own unchanged bullet and its connector is allowed');

    // The original name AA is still free, but green AA is not.
    run("$('#custom-line').trigger('click'); $('#custom-line-name').val('AA').trigger('keyup'); $('#custom-line-category').val('subway'); $('#custom-line-css-bg').val('#00933c'); $('#custom-line-css-text').val('#000000'); $('#custom-line-add').trigger('click')");
    assert.match(run("$('#custom-line-error').text()"), /Bullet already in use by Green Route/);
    assert.equal(run("$('#custom-line-options').css('display')"), 'block', 'Rejected creation keeps the form open');
    assert.equal(run("$('#custom-line-name').val()"), 'AA');
    assert.deepEqual(snapshot(run), ownBullet);
    assert.equal(run("add_custom_line(' AA ','subway-line','#00933c','#000000','subway')"), null, 'Whitespace and hex case cannot bypass a collision');

    // Change only the background and the same visible label can be created.
    run("$('#custom-line-css-bg').val('#0039A6').trigger('keyup'); $('#custom-line-add').trigger('click')");
    assert.equal(run("find_line_by_name('AA').html"), 'AA');
    assert.equal(run("find_line_by_name('AA').color_bg"), '#0039A6');
    assert.equal(run("find_line_by_name('AA').id"), run("greenAA.id + 1"), 'Rejected adds did not consume the next custom line ID');
    run("add_custom_line('Red Route','subway-line-long','#EE352E','#FFFFFF','subway'); add_custom_line_selector('Red Route','subway-line-long','#EE352E','#FFFFFF'); refresh_line_controls()");
    run("var redAA = find_line_by_name('Red Route'); $('#edit-line-btn').trigger('click'); $('#edit-line-line').val(String(redAA.id)).trigger('change'); $('#edit-line-bullet').val('AA').trigger('input'); $('#edit-line-bg').val('#00933c'); $('#edit-line-text').val('#000000'); $('#edit-line-value').val('light_rail')");
    const beforeBulletCollision = snapshot(run);
    run("$('#edit-line-save').trigger('click')");
    assert.match(run("$('#edit-line-message').text()"), /Bullet already in use by Green Route/);
    assert.deepEqual(snapshot(run), beforeBulletCollision, 'Rejected edit must not change text, colors, category, geometry or connectors');
    assert.equal(run("$('#edit-line-bullet').val()"), 'AA');
    assert.equal(run("$('#edit-line-bg').val()"), '#00933c');
    // Different background permits the same text.
    run("$('#edit-line-bg').val('#EE352E'); $('#edit-line-save').trigger('click')");
    assert.equal(run("redAA.html"), 'AA');
    assert.equal(run("redAA.color_bg"), '#EE352E');
    assert.equal(run("N_lines.filter(l => !looks_like_connector(l) && l.html === 'AA').length"), 3);
    const threeColors = snapshot(run);
    assert.match(run("apply_line_edit(redAA,{label:'AA',bg:'#0039a6',fg:'#FFFFFF',category:'subway'})"), /Bullet already in use by AA/);
    assert.match(run("apply_line_edit(redAA,{label:'1',bg:'#EE352E',fg:'#000000',category:'subway'})"), /Bullet already in use by 1/);
    assert.deepEqual(snapshot(run), threeColors, 'Background-only and label-only collisions are rejected');
    assert.equal(run("add_custom_line('Other Green','subway-line-long','#00933C','#FFFFFF','subway').name"), 'Other Green', 'Different labels may share a color');
    // Previously saved duplicate main lines are retained; changing unrelated
    // metadata or resolving that duplicate remains permitted.
    const legacyBulletSave = JSON.parse(JSON.stringify(threeColors));
    legacyBulletSave.lines.find(l => l.name === 'Red Route').color_bg = '#00933C';
    load(run, legacyBulletSave);
    assert.deepEqual(snapshot(run), legacyBulletSave, 'Loading old duplicate bullets must not alter the save');
    assert.equal(run("apply_line_edit(find_line_by_name('Red Route'),{label:'AA',bg:'#00933C',fg:'#FFFFFF',category:'commuter_rail'})"), null);
    assert.equal(run("apply_line_edit(find_line_by_name('Red Route'),{label:'AA',bg:'#EE352E',fg:'#FFFFFF',category:'commuter_rail'})"), null);
    assert.equal(run("find_line_by_name('Red Route').color_bg"), '#EE352E');

    // Station info groups identical bullets across independent services,
    // not just a parent and its branches. The open popup is the same
    // deduplicated view during Build, removal and line-appearance edits.
    load(run, legacyBulletSave);
    run(`var popupStation = new Station(40.7,-73.81,'Jamaica test','Queens<br />Jamaica');
      popupStation.borough = 'Queens'; N_stations.push(popupStation);
      ['AirTrain JFK','AirTrain JFK-Archer','JFK Express','Green Route','Green Route-Branch','Red Route','AA'].forEach(name => {
        find_line_by_name(name).insert_station(popupStation.id);
      });
      redraw_all_lines(); calculate_ridership(popupStation.id,RIDERSHIP_ADD);
      N_active_line = find_line_by_name('AirTrain LGA');`);
    const beforePopupGrouping = snapshot(run);
    run(`var livePopup = popupStation.generate_popup();
      livePopup.options.autoPan = false; popupStation.marker.openPopup();`);
    const popupBullets = () => JSON.parse(run(`JSON.stringify(
      $(livePopup.getElement()).find('.subway-lines > div').toArray().map(el => ({
        label: $(el).children('.content').text(), bg: el.style.backgroundColor,
        id: el.id, tooltip: $(el).children('.tooltiptext').text()
      })))`));
    const yellowPlane = bullet => bullet.label === '✈' && bullet.bg === 'rgb(255, 242, 0)';
    const greenBullet = bullet => bullet.label === 'AA' && bullet.bg === 'rgb(0, 147, 60)';
    assert(run('popupStation.marker.isPopupOpen()'));
    assert.deepEqual(snapshot(run), beforePopupGrouping, 'Display grouping must not merge any service or change ridership');
    assert.equal(popupBullets().length, 4, 'Two plane colors and two AA colors: exactly four bullets');
    assert.equal(popupBullets().filter(yellowPlane).length, 1, 'Parent and branch render a single yellow plane');
    assert.equal(popupBullets().filter(greenBullet).length, 1, 'Legacy identical AA routes and connector render once');

    // Build the independent LGA AirTrain at a station already served by the
    // yellow JFK AirTrain. The popup remains open with one yellow plane.
    run("$(livePopup.getElement()).find('.station-build').trigger('click')");
    assert(run("find_line_by_name('AirTrain LGA').has_station(popupStation.id)"));
    assert(run("find_line_by_name('AirTrain JFK').has_station(popupStation.id)"));
    assert(run('popupStation.marker.getPopup() === livePopup && popupStation.marker.isPopupOpen()'));
    assert.equal(popupBullets().length, 4);
    assert.equal(popupBullets().filter(yellowPlane).length, 1, 'Independent same-color AirTrains share one displayed plane, even immediately after Build');
    const selectedPlane = popupBullets().find(yellowPlane);
    assert.equal(selectedPlane.id, run("popupStation.id + ':' + find_line_by_name('AirTrain LGA').id"));
    assert.equal(selectedPlane.tooltip, 'Click to delete AirTrain LGA');
    run("$(livePopup.getElement()).find('.subway-deletable').filter(function(){return this.id === popupStation.id + ':' + find_line_by_name('AirTrain LGA').id}).trigger('click')");
    assert.equal(run("find_line_by_name('AirTrain LGA').has_station(popupStation.id)"), false);
    assert(run("find_line_by_name('AirTrain JFK').has_station(popupStation.id) && find_line_by_name('AirTrain JFK-Archer').has_station(popupStation.id)"));
    assert.equal(popupBullets().filter(yellowPlane).length, 1, 'Removing one service leaves the other yellow plane displayed');
    assert.equal(popupBullets().length, 4);

    // A legacy duplicate changing to a distinct background immediately
    // becomes a separate bullet without changing its station membership.
    assert.equal(run("apply_line_edit(find_line_by_name('Red Route'),{label:'AA',bg:'#EE352E',fg:'#FFFFFF',category:'commuter_rail'})"), null);
    assert.equal(popupBullets().filter(b => b.label === 'AA').length, 3);
    assert.equal(popupBullets().filter(yellowPlane).length, 1);
    assert(run("find_line_by_name('Red Route').has_station(popupStation.id) && popupStation.marker.isPopupOpen()"));
    run("popupStation.marker.closePopup()");
    const popupSave = snapshot(run);
    load(run, popupSave);
    // Station line membership is rebuilt in ID order by the existing loader.
    // Compare the membership sets; each route's ordered track remains exact.
    const reloadedPopupSave = snapshot(run);
    for (const data of [popupSave, reloadedPopupSave]) data.stations.forEach(station => station.lines.sort((a,b) => a-b));
    assert.deepEqual(reloadedPopupSave, popupSave, 'All separate serving routes survive save/load');
    assert.equal(run("$(N_stations[0].marker.getPopup().getContent()).find('.subway-lines > .subway-deletable').length"), 5);

    // Custom parent plus connector, then persisted reload and cascading deletion.
    load(run, {lines: [], stations: [], transfers: []});
    run(`add_custom_line('TestLine','subway-line-long','#CC0000','#FFFFFF','subway');
         add_custom_line_selector('TestLine','subway-line-long','#CC0000','#FFFFFF'); refresh_line_controls();`);
    assert.equal(run("make_connector(find_line_by_name('TestLine'),'Branch')"), null);
    run(`var parent = find_line_by_name('TestLine'), conn = find_line_by_name('TestLine-Branch');
       var st = new Station(40.75,-73.99,'Branch station','Manhattan<br />Test');
       st.borough='Manhattan'; N_stations.push(st); conn.insert_station(st.id);
       calculate_ridership(st.id,RIDERSHIP_ADD);
       var st2 = new Station(40.752,-73.99,'Second branch station','Manhattan<br />Test');
       st2.borough='Manhattan'; N_stations.push(st2); conn.insert_station(st2.id);
       calculate_ridership(st2.id,RIDERSHIP_ADD); redraw_all_lines();`);
    run(`trip_trace_open(); $('#trip-trace-from').val(String(st.id)).trigger('change');
       $('#trip-trace-to').val(String(st2.id)).trigger('change'); trip_trace_run(); trip_trace_cancel_frame();`);
    assert.equal(bulletLabel(), 'TestLine');
    assert.deepEqual(bulletColors(), ['rgb(204, 0, 0)', 'rgb(255, 255, 255)']);
    assert(run("trip_trace.marker.getElement().firstElementChild.classList.contains('trip-trace-bullet-long')"));
    assert(run('trip_trace.markerLine === conn'));
    run("$('#trip-trace-mode').val('service').trigger('change')");
    assert(run("$('#trip-trace-service optgroup[label=Connectors] option').filter(function(){return this.value===String(conn.id)}).length === 1"));
    run("$('#trip-trace-service').val(String(conn.id)).trigger('change'); $('#trip-trace-direction').val('reverse').trigger('change'); $('#trip-trace-run').trigger('click'); trip_trace_cancel_frame()");
    assert(run('trip_trace.route.length === 1 && trip_trace.route[0].line === conn && trip_trace.route[0].from === conn.stations[1] && trip_trace.route[0].to === conn.stations[0]'));
    assert.equal(bulletLabel(), 'TestLine');
    run("$('#trip-trace-reverse').trigger('click'); trip_trace_cancel_frame()");
    assert(run('trip_trace.route[0].from === conn.stations[0] && trip_trace.route[0].line === conn'));
    run("$('#trip-trace-clear').trigger('click')");
    assert(run("trip_trace.route === null && $('#trip-trace-service').val() === '' && $('#trip-trace-run').prop('disabled')"));
    // The custom parent becomes selectable when its own tracks are built;
    // it is not confused with the same-colored connector.
    run("parent.insert_station(st.id); parent.insert_station(st2.id); redraw_all_lines(); recalculate_all_ridership(RIDERSHIP_ADD); trip_trace_refresh_services()");
    assert(run("$('#trip-trace-service optgroup[label=Lines] option').filter(function(){return this.value===String(parent.id)}).length === 1"));
    run("$('#trip-trace-service').val(String(parent.id)).trigger('change'); $('#trip-trace-run').trigger('click'); trip_trace_cancel_frame()");
    assert(run('trip_trace.route.length === 1 && trip_trace.route[0].line === parent'));
    run("$('#trip-trace-fleet').val('r62a-10').trigger('change')");
    assert.equal(run("drive3d_snapshot(conn,false).service.fleet"),'r62a-10','Connector inherits parent fleet');
    run("$('#trip-trace-service').val(String(conn.id)).trigger('change');$('#trip-trace-fleet').val('r160-8').trigger('change')");
    assert.equal(run("drive3d_snapshot(conn,false).service.fleet"),'r160-8','Connector overrides parent fleet');
    const fleetSave=snapshot(run);
    assert.equal(fleetSave.lines[run('conn.id')].drive_fleet,'r160-8');
    assert.equal(fleetSave.lines[run('parent.id')].drive_fleet,'r62a-10');
    run("$('#trip-trace-fleet').val('legacy').trigger('change')");
    assert.equal(run("drive3d_snapshot(conn,false).service.fleet"),undefined);
    assert.equal(run('conn.to_json().drive_fleet'),'legacy');
    run("$('#trip-trace-fleet').val('').trigger('change')");
    assert.equal(run("drive3d_snapshot(conn,false).service.fleet"),'r62a-10');
    run("delete parent.drive_fleet;drive3d_fleet_controls()");
    run("$('#trip-trace-mode').val('stations').trigger('change'); trip_trace_close();");
    assert.equal(run("$('#custom-connector-group [data-connector]').length"), 1);
    assert.equal(run("$('#custom-lines .subway-clickable').length"), 1);
    run("$('#add-lines').trigger('click')");
    assert(run("$('body').hasClass('bns-extras-shown')"));
    run("parent.drive_fleet='r62a-10';conn.drive_fleet='r160-8'");
    const customSave = snapshot(run);
    const customScore = score(run);
    load(run, customSave);
    assert.deepEqual(snapshot(run), customSave);
    assert.deepEqual(score(run), customScore);
    assert.equal(run("drive3d_fleet_id(find_line_by_name('TestLine'))"),'r62a-10');
    assert.equal(run("drive3d_fleet_id(find_line_by_name('TestLine-Branch'))"),'r160-8');
    assert.equal(run("$('#custom-connector-group [data-connector]').length"), 1);
    run("delete_line(find_line_by_name('TestLine'))");
    assert.equal(run("$('#custom-connector-group [data-connector]').length"), 0);
    assert.equal(run("$('#custom-lines .subway-clickable').length"), 0);
    assert.equal(run("has_user_added_lines()"), false);
    assert.equal(run("$('#edit-line-btn').css('display')"), 'none');
    assert.deepEqual(score(run), {riders: 0, fare: '$0.00', grade: 'F', rating: 0});
    assertNoInactiveLinks(run);
    // A full legacy connector range must not block additional branches.
    // Mix custom main lines and connectors after ID 96 and exercise both
    // button rebuild paths, inherited metadata, route tracing and deletion.
    load(run, {lines: [], stations: [], transfers: []});
    run("var capacityParent = add_custom_line('Capacity','subway-line-long','#445566','#FFFFFF','light_rail')");
    assert.equal(run('capacityParent.id'), 97);
    for (let i = 0; i < 48; i++) {
      assert.equal(run("make_connector(capacityParent,'Legacy "+i+"')"), null);
      assert.equal(run("find_line_by_name('Capacity-Legacy "+i+"').id"), 49+i);
    }
    assert.equal(run("make_connector(capacityParent,'Overflow')"), null);
    assert.equal(run("find_line_by_name('Capacity-Overflow').id"), 98);
    run("var independent = add_custom_line('Capacity-Independent','subway-line-long','#446677','#FFFFFF','commuter_rail'); add_custom_line_selector(independent.html,independent.css,independent.color_bg,independent.color_text,independent)");
    assert.equal(run('independent.id'), 99);
    assert.equal(run('is_created_connector(independent)'), false);
    assert.equal(run("make_connector(independent,'Overflow')"), null);
    assert.equal(run("find_line_by_name('Capacity-Independent-Overflow').id"), 100);
    assert.equal(run("make_connector(capacityParent,'Overflow')"), '"Capacity-Overflow" already exists.');
    assert.match(run("make_connector(find_line_by_name('Capacity-Overflow'),'Invalid')"), /is a connector/);
    run("var capacityBranch = N_lines[98]; var capStationA = new Station(40.75,-73.99,'Overflow A','Manhattan<br />Test'); capStationA.borough='Manhattan'; capStationA.neighborhood='Test'; N_stations.push(capStationA); capacityBranch.insert_station(capStationA.id); var capStationB = new Station(40.752,-73.99,'Overflow B','Manhattan<br />Test'); capStationB.borough='Manhattan'; capStationB.neighborhood='Test'; N_stations.push(capStationB); capacityBranch.insert_station(capStationB.id); redraw_all_lines(); recalculate_all_ridership(RIDERSHIP_ADD)");
    assert(run("N_lines.every((line,id)=>line.id===id) && line_id_generator.currentId===N_lines.length"));
    assert.equal(run("get_route_category(capacityBranch)"), 'light_rail');
    assert.equal(run("trip_trace_service_route(capacityBranch,false).length"), 1);
    run("sync_connector_buttons(); rebuild_connector_buttons(); fill_connector_parent_list()");
    assert.equal(run("$('#custom-connector-group [data-connector]').length"), 50);
    assert.equal(run("$('#connector-parent option[value=98]').length"), 0);
    assert.equal(run("$('#connector-parent option[value=99]').length"), 1);
    assert.equal(run("$('#custom-lines [data-line-id=99]').length"), 1);
    assert.equal(run("apply_line_edit(capacityParent,{label:'Capacity',bg:'#334455',fg:'#FFFFFF',category:'subway'})"), null);
    assert(run("N_lines[98].color_bg==='#334455' && get_route_category(N_lines[98])==='subway'"));
    const capacitySave = snapshot(run);
    load(run, capacitySave);
    assert.deepEqual(snapshot(run), capacitySave, 'Overflow connectors retain identity, stations and metadata after reload');
    assert.equal(run("$('#custom-connector-group [data-connector]').length"), 50);
    assert.equal(run("$('#custom-lines [data-line-id=98], #custom-lines [data-line-id=100]').length"), 0);
    assert.equal(run("$('#custom-connector-group [data-line-id=98]').length"), 1);
    assert.equal(run("$('#custom-connector-group [data-line-id=100]').length"), 1);
    run("$('#custom-connector-group [data-line-id=98]').trigger('click')");
    assert.equal(run('N_active_line.id'), 98);
    assert.equal(run("make_connector(N_lines[97],'After reload')"), null);
    assert.equal(run("find_line_by_name('Capacity-After reload').id"), 101);
    run("delete_line(N_lines[98]); delete_line(N_lines[97])");
    assert.equal(run("$('#custom-connector-group [data-connector]').length"), 1);
    assert.equal(run('N_lines[98].name'), 'N/A');
    assert.equal(run('N_lines[101].name'), 'N/A');
    assert.equal(run('N_lines[100].name'), 'Capacity-Independent-Overflow');
    assert(run("N_lines.every((line,id)=>line.id===id)"));
    assertNoInactiveLinks(run);

    // Express services share the source label and color but have their own
    // diamond identity, stops, selectors and full-route trace.
    load(run, json('game-starters/game-start-2027.json'));
    const localBefore = JSON.parse(run("JSON.stringify(find_line_by_name('6').stations)"));
    run("$('#option-section-lines [data-line-id=22]').trigger('click'); $('#add-express-btn').trigger('click')");
    assert.equal(run("$('#express-source').val()"), '22');
    assert.equal(run("$('#express-preview-bullet .content').text()"), '6');
    assert(run("$('#express-preview-bullet').hasClass('subway-line-diamond')"));
    run("$('#express-create').trigger('click'); var express = find_line_by_name('6 Express'); var local = find_line_by_name('6')");
    assert(run("N_active_line === express && express.id >= 97 && express.id !== local.id"));
    assert(run("express.stations.length === 0 && express.color_bg === local.color_bg && express.color_text === local.color_text && express.category === local.category"));
    assert(run("$('#custom-lines [data-line-id=' + express.id + ']').hasClass('subway-line-diamond')"));
    assert(run("$('#option-section-lines [data-line-id=22]').hasClass('subway-line') && !$('#option-section-lines [data-line-id=22]').hasClass('subway-line-diamond')"));
    const beforeDuplicateExpress = snapshot(run);
    assert.match(run("make_express_route(local).error"), /already exists/);
    assert.match(run("make_express_route(express).error"), /Choose a main line/);
    assert.deepEqual(snapshot(run), beforeDuplicateExpress, 'Rejected express creation cannot change the network');
    run("express.insert_station_at_pos(local.stations[0],0); express.insert_station_at_pos(local.stations[2],1); redraw_all_lines(); recalculate_all_ridership(RIDERSHIP_ADD)");
    assert.deepEqual(JSON.parse(run("JSON.stringify(local.stations)")), localBefore);
    assert(run("express.stations.length === 2 && !express.has_station(local.stations[1])"));
    assert(run("trip_trace_service_route(express,false).length === 1"));
    assert(run("trip_trace_service_route(express,false)[0].from === local.stations[0] && trip_trace_service_route(express,false)[0].to === local.stations[2]"));
    const driveExpress=JSON.parse(run('JSON.stringify(drive3d_snapshot(express,false))'));
    assert.deepEqual(driveExpress.stops.map(s=>s.id),[localBefore[0],localBefore[2]]);
    assert.equal(driveExpress.service.diamond,true);
    assert.equal(driveExpress.service.bullet,'6');
    assert.equal(driveExpress.service.category,'subway');
    assert(require('../drive3d/route').build(driveExpress).total>0);

    assert(run("$(trip_trace_bullet_icon(express).createIcon()).find('.trip-trace-bullet-diamond').text() === '6'"));
    assert(run("!$(trip_trace_bullet_icon(local).createIcon()).find('.trip-trace-bullet-diamond').length"));
    assert(run("$(N_stations[local.stations[0]].generate_popup().getContent()).find('.subway-lines .subway-deletable').filter(function(){return $(this).children('.content').text()==='6'}).length === 2"));
    assert(run("$(N_stations[local.stations[1]].generate_popup().getContent()).find('.station-build .subway-line-diamond').length === 1"));
    run("generate_route_diagram(local)");
    assert(run("$('#route-diagram .subway-line-diamond').length >= 2"));
    assert.equal(run("make_connector(express,'Branch')"), null);
    assert(run("is_diamond_bullet(find_line_by_name('6 Express-Branch').css)"));
    assert.equal(run("apply_line_edit(express,{label:'6',bg:'#00933C',fg:'#000000',category:'subway'})"), null);
    assert(run("is_diamond_bullet(express.css) && find_line_by_name('6 Express-Branch').color_text === '#000000'"));
    assert.match(run("apply_line_edit(express,{label:'LONG',bg:'#00933C',fg:'#FFFFFF',category:'subway'})"), /1–2 characters/);
    const expressSave = snapshot(run);
    load(run, expressSave);
    assert.deepEqual(snapshot(run), expressSave, 'Diamond shape, route identity, stations and connector survive reload');
    assert(run("$('#custom-lines [data-line-id=' + find_line_by_name('6 Express').id + ']').hasClass('subway-line-diamond')"));
    run("delete_line(find_line_by_name('6 Express'))");
    assert.deepEqual(JSON.parse(run("JSON.stringify(find_line_by_name('6').stations)")), localBefore);
    assert.equal(run("find_line_by_name('6 Express')"), null);
    assert.equal(run("find_line_by_name('6 Express-Branch')"), null);
    assertNoInactiveLinks(run);
    // Unlimited shared-track geometry, including reverse traversal, actual
    // station edits and genuine branches. The commuter-rail parent stops at
    // only the endpoints while its local connector serves every station.
    load(run, {lines: [], stations: [], transfers: []});
    run(`var longParent = add_custom_line('Harlem Test','subway-line-long','#0039A6','#FFFFFF','commuter_rail');
      make_connector(longParent,'Local'); make_connector(longParent,'Reverse'); make_connector(longParent,'Branch');
      var longLocal = find_line_by_name('Harlem Test-Local');
      var longReverse = find_line_by_name('Harlem Test-Reverse');
      var longBranch = find_line_by_name('Harlem Test-Branch');
      for(var j=0;j<16;j++) {
        var station = new Station(40.75+j*0.002,-73.99+Math.sin(j/4)*0.005,'Long local '+j,'Test');
        N_stations.push(station);
      }
      var fork = new Station(40.765,-73.96,'Actual branch','Test'); N_stations.push(fork);
      // A competing unrelated line is registered first at the endpoints.
      var alternate = find_line_by_name('Q');
      [0,16,15].forEach(id=>alternate.insert_station_at_pos(id,alternate.stations.length));
      for(var j=0;j<16;j++) longLocal.insert_station_at_pos(j,j);
      [0,15].forEach(id=>longParent.insert_station_at_pos(id,longParent.stations.length));
      [15,0].forEach(id=>longReverse.insert_station_at_pos(id,longReverse.stations.length));
      [0,16,15].forEach(id=>longBranch.insert_station_at_pos(id,longBranch.stations.length));
      redraw_all_lines(); recalculate_all_ridership(RIDERSHIP_ADD);`);
    const verifyLong = () => {
      assert(run('JSON.stringify(longParent.draw_map)===JSON.stringify(longLocal.stations)'), 'Long skipped stretch must follow every local station');
      assert(run('JSON.stringify(longReverse.draw_map)===JSON.stringify(longLocal.stations.slice().reverse())'), 'Reverse branch follows the same corridor');
      assert(run('JSON.stringify(longBranch.draw_map)===JSON.stringify([0,16,15])'), 'A branch with its own intermediate stop keeps its own alignment');
      assert(run('longParent.stations.length===2 && longLocal.stations.length===longParent.tracks.length+1'));
      assert(run('longParent.tracks.every((track,i)=>JSON.stringify(track.getPath())===JSON.stringify(longLocal.tracks[i].getPath()) && track.options.offset===longLocal.tracks[i].options.offset)'), 'Same-group rendered tracks share exactly the same curve and offset');
      assert(run('trip_trace_service_route(longParent,false).length===1 && trip_trace_service_route(longParent,false)[0].parts.length===longLocal.stations.length-1'));
      assert(run('trip_trace_service_route(longReverse,false)[0].from===15 && trip_trace_service_route(longReverse,true)[0].from===0'));
      assert(run('longLocal.stations.slice(1,-1).every(id=>trip_trace_graph().get(id).every(edge=>edge.line!==longParent && edge.line!==longReverse))'), 'Pass-through stations are not boarding stops');
      assert(run('longLocal.stations.slice(1,-1).every(id=>!N_stations[id].lines.includes(longParent.id))'), 'Drawing-only stops never become service assignments');
    };
    verifyLong();
    // Add a station using the real map editing handler, then delete it.
    // Its position is more than eight intervals from the start of the long service.
    run(`geocode_to_station({latlng:{lat:40.773,lng:-73.99+Math.sin(11.5/4)*0.005},name:'New local',info:'Test'},longLocal,'Manhattan','Test');
      var addedLongId = N_stations[N_stations.length-1].id;`);
    assert(run('longParent.draw_map.includes(addedLongId) && !longParent.stations.includes(addedLongId)'));
    verifyLong();
    run(`delete_station_event.call($('<div id="delete-'+addedLongId+'">')[0]);`);
    assert(run('!longParent.draw_map.includes(addedLongId)'));
    verifyLong();
    // Assigning and removing a stop on the parent must leave the track in
    // place, but the service graph must reflect the new stopping pattern.
    run(`build_to_station_event.call($('<div id="build-10" class="line-'+longParent.id+'">')[0]);`);
    assert(run('longParent.stations.includes(10) && trip_trace_service_route(longParent,false).length===2'));
    run(`remove_line_from_station_event.call($('<div id="10:'+longParent.id+'">')[0]);`);
    verifyLong();
    // Selective redraw must render exactly the same geometry as a full rebuild,
    // even after an edit several stations from the express stopping points.
    const beforeFull = run('JSON.stringify(N_lines.map(l=>l.tracks.map(t=>[t.getPath(),t.options.offset])))');
    run('redraw_all_lines()');
    assert.equal(run('JSON.stringify(N_lines.map(l=>l.tracks.map(t=>[t.getPath(),t.options.offset])))'), beforeFull);
    const longSave = snapshot(run);
    load(run, longSave);
    run(`longParent=find_line_by_name('Harlem Test'); longLocal=find_line_by_name('Harlem Test-Local');
      longReverse=find_line_by_name('Harlem Test-Reverse'); longBranch=find_line_by_name('Harlem Test-Branch');`);
    verifyLong();
    // Loading canonicalizes station line membership into ID order.
    const normalizedLongSave = saved => {
      saved.stations.forEach(station=>station.lines.sort((a,b)=>a-b));
      return saved;
    };
    assert.deepEqual(normalizedLongSave(snapshot(run)), normalizedLongSave(longSave), 'An extended shared path is regenerated on save/reload');

    // N and Q can share a direct corridor even if another same-color service
    // takes a different, longer route. Do not replace the first independent
    // corridor just because another route includes more stations.
    load(run, {lines: [], stations: [], transfers: []});
    run(`for(var j=0;j<13;j++) N_stations.push(new Station(40.75+j*0.002,-73.99+(j>0&&j<11?0.025*Math.sin(Math.PI*j/11):0),'Alternative '+j,'Test'));
      var narrowN=find_line_by_name('N'), narrowQ=find_line_by_name('Q'), narrowR=find_line_by_name('R');
      [0,12].forEach(id=>narrowN.insert_station_at_pos(id,narrowN.stations.length));
      [0,11,12].forEach(id=>narrowQ.insert_station_at_pos(id,narrowQ.stations.length));
      for(var j=0;j<13;j++) narrowR.insert_station_at_pos(j,j);
      redraw_all_lines();`);
    assert(run('narrowQ.draw_map.includes(1)'), 'The chosen reference actually contains an inherited detour');
    assert(run('JSON.stringify(narrowN.draw_map)===JSON.stringify([0,11,12])'), 'A longer unrelated detour must not displace the original corridor');
    assert(run('trip_trace_service_route(narrowN,false).length===1'));
    assertNoInactiveLinks(run);
    // Unlimited sharing also applies to independent routes of the same
    // transit mode. A long unrelated cross-mode route is NOT evidence of a
    // shared corridor (e.g. local light rail between two commuter stations).
    load(run, {lines: [], stations: [], transfers: []});
    run(`for(var j=0;j<20;j++) N_stations.push(new Station(40.75+j*0.001,-73.99,'Mode '+j,'Test'));
      var modeA=find_line_by_name('A'), modeC=find_line_by_name('C');
      var modeRail=add_custom_line('Mode Rail','subway-line-long','#0039A6','#FFFFFF','commuter_rail');
      [0,19].forEach(id=>modeA.insert_station_at_pos(id,modeA.stations.length));
      [0,19].forEach(id=>modeRail.insert_station_at_pos(id,modeRail.stations.length));
      for(var j=0;j<20;j++) modeC.insert_station_at_pos(j,j);
      redraw_all_lines();`);
    assert(run('JSON.stringify(modeA.draw_map)===JSON.stringify(modeC.stations)'), 'Independent same-mode routes can skip any number of stations');
    assert(run('JSON.stringify(modeRail.draw_map)===JSON.stringify([0,19])'), 'Unrelated transit modes must not acquire a long detour');
    assert(run('JSON.stringify(shared_track_lines(0,19))===JSON.stringify([modeRail.id])'), 'Only services using an actual edge contribute to its track offset');
    // Multi-level inheritance: an express parent borrows a sparse connector,
    // that connector borrows another sparse service, and the latter borrows
    // the complete local alignment. Unrelated express services can inherit
    // compatible geometry in either direction without acquiring stops.
    load(run, {lines: [], stations: [], transfers: []});
    run(`var inheritRonk=add_custom_line('Ronk Test','subway-line-long','#B933AD','#FFFFFF','commuter_rail');
      var inheritLocal=add_custom_line('Port Test','subway-line-long','#0039A6','#FFFFFF','commuter_rail');
      var inheritMontauk=add_custom_line('Montauk Test','subway-line-long','#00B8AA','#FFFFFF','commuter_rail');
      var inheritOyster=add_custom_line('Oyster Test','subway-line-long','#6CBE45','#FFFFFF','commuter_rail');
      make_connector(inheritMontauk,'HP'); make_connector(inheritOyster,'Reverse');
      var inheritHP=find_line_by_name('Montauk Test-HP');
      var inheritReverse=find_line_by_name('Oyster Test-Reverse');
      for(var j=0;j<13;j++) N_stations.push(new Station(40.70+j*0.002,-73.80+j*0.005+Math.sin(j/3)*0.0004,'Corridor '+j,'Test'));
      for(var j=0;j<13;j++) inheritLocal.insert_station_at_pos(j,j);
      [0,4,8,12].forEach(id=>inheritRonk.insert_station_at_pos(id,inheritRonk.stations.length));
      [0,8,12].forEach(id=>inheritHP.insert_station_at_pos(id,inheritHP.stations.length));
      [0,12].forEach(id=>inheritMontauk.insert_station_at_pos(id,inheritMontauk.stations.length));
      [0,8].forEach(id=>inheritOyster.insert_station_at_pos(id,inheritOyster.stations.length));
      [8,0].forEach(id=>inheritReverse.insert_station_at_pos(id,inheritReverse.stations.length));
      redraw_all_lines(); recalculate_all_ridership(RIDERSHIP_ADD);`);
    const verifyInheritance = () => {
      assert(run('inheritMontauk.draw_sources[0].source_id===inheritHP.id && inheritHP.draw_sources[0].source_id===inheritRonk.id'), 'Regression must exercise a chain of sparse references');
      assert(run('[inheritRonk,inheritHP,inheritMontauk].every(l=>JSON.stringify(l.draw_map)===JSON.stringify(inheritLocal.stations))'), 'Parent, connector and independent donor inherit the full local geometry');
      assert(run('JSON.stringify(inheritOyster.draw_map)===JSON.stringify(inheritLocal.stations.slice(0,inheritLocal.stations.indexOf(8)+1))'));
      assert(run('JSON.stringify(inheritReverse.draw_map)===JSON.stringify(inheritOyster.draw_map.slice().reverse())'), 'Reverse inherited drawing follows the same corridor');
      assert(run('inheritMontauk.stations.length===2 && inheritOyster.stations.length===2 && inheritReverse.stations.length===2'));
      assert(run('trip_trace_service_route(inheritMontauk,false)[0].parts.length===inheritLocal.stations.length-1'));
      assert(run('inheritLocal.stations.slice(1,-1).every(id=>!N_stations[id].lines.includes(inheritMontauk.id) && trip_trace_graph().get(id).every(edge=>edge.line!==inheritMontauk))'));
      assert(run(`inheritMontauk.tracks.every((t,i)=>Math.abs(t.options.offset-inheritHP.tracks[i].options.offset)<1e-9 &&
        t.getPath().every((p,j)=>typeof p==='string'?p===inheritHP.tracks[i].getPath()[j]:p.every((v,k)=>Math.abs(v-inheritHP.tracks[i].getPath()[j][k])<1e-10)))`), 'Family track curves and offsets match');
      assert(run('inheritMontauk.tracks[0].options.offset!==inheritRonk.tracks[0].options.offset'), 'Different colors retain parallel track offsets');
    };
    verifyInheritance();
    // Changes to a donor propagate to every dependent, not only direct
    // references, even with selective drawing after an ordinary map edit.
    run(`geocode_to_station({latlng:{lat:40.711,lng:-73.7725},name:'Inherited local',info:'Test'},inheritLocal,'Manhattan','Test');
      var inheritanceNewId=N_stations[N_stations.length-1].id;`);
    assert(run('[inheritRonk,inheritHP,inheritMontauk,inheritOyster,inheritReverse].every(l=>l.draw_map.includes(inheritanceNewId))'));
    verifyInheritance();
    run(`delete_station_event.call($('<div id="delete-'+inheritanceNewId+'">')[0]);`);
    assert(run('[inheritRonk,inheritHP,inheritMontauk,inheritOyster,inheritReverse].every(l=>!l.draw_map.includes(inheritanceNewId))'));
    verifyInheritance();
    const inheritedSave=snapshot(run);
    load(run,inheritedSave);
    run(`inheritRonk=find_line_by_name('Ronk Test'); inheritLocal=find_line_by_name('Port Test');
      inheritMontauk=find_line_by_name('Montauk Test'); inheritHP=find_line_by_name('Montauk Test-HP');
      inheritOyster=find_line_by_name('Oyster Test'); inheritReverse=find_line_by_name('Oyster Test-Reverse');`);
    verifyInheritance();
    assert.deepEqual(normalizedLongSave(snapshot(run)),normalizedLongSave(inheritedSave), 'Derived inheritance is reproducible after reload');
    assert(run('!serialize_game().lines.some(l=>Object.hasOwn(l,"draw_sources"))'), 'Reference provenance is never persisted');
    // A full rebuild must agree with selective redraw after the donor edits.
    const afterInheritanceEdit=run('JSON.stringify(N_lines.map(l=>l.tracks.map(t=>[t.getPath(),t.options.offset])))');
    run('redraw_all_lines()');
    assert.equal(run('JSON.stringify(N_lines.map(l=>l.tracks.map(t=>[t.getPath(),t.options.offset])))'),afterInheritanceEdit);
    // A legacy short cross-mode fallback may remain on its original route,
    // but it must not propagate through another same-mode donor.
    load(run,{lines:[],stations:[],transfers:[]});
    run(`var crossDonor=add_custom_line('Rail Donor','subway-line-long','#0039A6','#FFFFFF','commuter_rail');
      var crossTarget=add_custom_line('Rail Target','subway-line-long','#6CBE45','#FFFFFF','commuter_rail');
      var crossLight=add_custom_line('Light Detour','subway-line-long','#EE352E','#FFFFFF','light_rail');
      for(var j=0;j<9;j++)N_stations.push(new Station(40.70+j*0.002,-73.80,'Cross mode '+j,'Test'));
      [0,4,8].forEach(id=>crossDonor.insert_station_at_pos(id,crossDonor.stations.length));
      [0,8].forEach(id=>crossTarget.insert_station_at_pos(id,crossTarget.stations.length));
      [0,1,2,3,4].forEach(id=>crossLight.insert_station_at_pos(id,crossLight.stations.length));
      redraw_all_lines();`);
    assert(run('crossDonor.draw_map.includes(1)'), 'Legacy short cross-mode geometry remains');
    assert(run('JSON.stringify(crossTarget.draw_map)===JSON.stringify([0,4,8])'), 'Cross-mode geometry is not propagated to another rail service');
    // A separate express alignment with two geometry-only via points, then
    // an explicitly following reverse service. The local and passenger graph
    // stay untouched, and the user's choices survive a save/reload.
    load(run,{lines:[],stations:[],transfers:[]});
    run(`var manualE=find_line_by_name('E'), manualF=find_line_by_name('F'), manualG=find_line_by_name('G');
      for(var j=0;j<5;j++) N_stations.push(new Station(40.74+Math.sin(j*Math.PI/4)*0.002,-73.93+j*0.004,'Alignment '+j,'Queens'));
      [0,4].forEach(id=>manualE.insert_station_at_pos(id,manualE.stations.length));
      [4,0].forEach(id=>manualF.insert_station_at_pos(id,manualF.stations.length));
      [0,1,2,3,4].forEach(id=>manualG.insert_station_at_pos(id,manualG.stations.length));
      redraw_all_lines();`);
    assert.equal(run('JSON.stringify(manualE.draw_map)'), '[0,1,2,3,4]');
    load(run,snapshot(run));
    run("manualE=find_line_by_name('E');manualF=find_line_by_name('F');manualG=find_line_by_name('G');");
    const beforeManualStations = JSON.stringify(snapshot(run).stations);
    // Leaflet 1.x uses interactive (not the older clickable option). Inspect
    // the actual SVG paths and target registry, and dispatch clicks through
    // the bundle's DOM event handler rather than just marker.fire().
    run(`function alignmentPreviewPassesClicks(){
      return !!track_alignment_editor.preview && track_alignment_editor.preview.getLayers().every(layer=>
        layer.options.interactive===false && !layer._path.classList.contains('leaflet-interactive') &&
        !map._targets[L.stamp(layer._path)]);
    }
    function alignmentPickDom(id){
      var marker=N_stations[id].marker;
      if(!marker._path || !map._targets[L.stamp(marker._path)])throw Error('Station is not an interactive SVG target');
      marker._path.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:400,clientY:400}));
    }`);
    run(`$('#track-alignment-btn').trigger('click');
      $('#alignment-line').val(String(manualE.id)).trigger('change');
      $('#alignment-pick-from').trigger('click'); alignmentPickDom(0);
      $('#alignment-to').val('4').trigger('change');
      $('#alignment-mode').val('custom').trigger('change');
      handle_map_click({latlng:L.latLng(40.737,-73.925)});
      handle_map_click({latlng:L.latLng(40.737,-73.919)});
      handle_map_click({latlng:L.latLng(40.738,-73.917)});
      $('#alignment-undo').trigger('click');`);
    assert.equal(run("$('#alignment-count').text()"), '2 via points');
    assert(run('track_alignment_editor.preview && map.hasLayer(track_alignment_editor.preview)'));
    assert(run('alignmentPreviewPassesClicks()'),'Custom preview must not register clickable SVG targets');
    run("$('#alignment-apply').trigger('click')");
    assert.equal(run("$('#alignment-message').text()"), 'Alignment saved. Service stops unchanged.');
    assert.equal(run('N_track_points.size'),2);
    assert.equal(run('JSON.stringify(manualE.stations)'), '[0,4]');
    assert.equal(run('JSON.stringify(manualG.draw_map)'), '[0,1,2,3,4]');
    assert.equal(run('JSON.stringify(manualF.draw_map)'), '[4,3,2,1,0]');
    assert.equal(JSON.stringify(snapshot(run).stations),beforeManualStations);
    assert.equal(run('track_alignment_editor.points.length'),2,'Applied custom draft retains both points');
    run(`handle_map_click({latlng:L.latLng(40.738,-73.917)});
      $('#alignment-undo').trigger('click');$('#alignment-apply').trigger('click');`);
    assert.equal(run('manualE.track_alignments[0].waypoints.length'),2,'Continuing a saved edit preserves earlier via points');
    run(`$('#alignment-line').val(String(manualF.id)).trigger('change');
      $('#alignment-mode').val('follow').trigger('change');`);
    assert(run("$('#alignment-reference option[value='+manualE.id+']').length===1"),'Reference is available before anchors');
    run(`$('#alignment-reference').val(String(manualE.id)).trigger('change');
      $('#alignment-from').val('0').trigger('change'); $('#alignment-to').val('4').trigger('change');`);
    assert(run("$('#alignment-reference').val()===String(manualE.id)"),'Choosing anchors preserves selected compatible reference');
    assert(run('alignmentPreviewPassesClicks()'),'Follow preview must pass map clicks');
    run("$('#alignment-apply').trigger('click')");
    assert.equal(run("$('#alignment-message').text()"), 'Alignment saved. Service stops unchanged.');
    assert(run('JSON.stringify(manualF.draw_map)===JSON.stringify(manualE.draw_map.slice().reverse())'));
    assert(run('manualE.draw_map.slice(1).every((id,i)=>shared_track_lines(manualE.draw_map[i],id).includes(manualF.id))'));
    assert(run('manualE.tracks.every((t,i)=>{let p=t.getPath(),q=manualF.tracks[manualF.tracks.length-i-1].getPath();return JSON.stringify([p[1],p[3],p[4],p[5]])===JSON.stringify([q[5],q[4],q[3],q[1]]);})'));
    assert(run('trip_trace_service_route(manualE,false)[0].parts.length===3'));
    assert(run('trip_trace_service_route(manualF,true)[0].parts.every(p=>Number.isFinite(trip_trace_position(p,.5).lat))'));
    assert(run('Array.from(trip_trace_graph().keys()).every(Number.isInteger)'));
    assert.equal(JSON.stringify(snapshot(run).stations),beforeManualStations);
    // No circles/crossing dependencies or deletion of actual served stations.
    assert.match(run("set_track_alignment(manualE,{from:0,to:4,mode:'follow',reference_id:manualF.id,reference_name:'F'})"),/circular/);
    assert.match(run("set_track_alignment(manualG,{from:0,to:4,mode:'custom',waypoints:[]})"),/skip or reorder/);
    assert.equal(run('manualE.track_alignments[0].mode'), 'custom');
    assert.equal(run('manualG.track_alignments.length'),0);
    // Edit and replace the saved custom section. A follower updates
    // automatically, while an unrelated local retains its original path.
    run(`$('#alignment-line').val(String(manualE.id)).trigger('change');
      $('#alignment-list button').filter(function(){return $(this).text()==='Edit'}).trigger('click');
      $('#alignment-undo').trigger('click');
      handle_map_click({latlng:L.latLng(40.736,-73.919)});
      $('#alignment-apply').trigger('click');`);
    assert(run("manualE.draw_map.includes('@track:40.736,-73.919')"));
    assert(run('JSON.stringify(manualF.draw_map)===JSON.stringify(manualE.draw_map.slice().reverse())'));
    const manualSave = snapshot(run);
    assert.equal(manualSave.lines.find(l=>l.name==='E').track_alignments[0].waypoints.length,2);
    assert.equal(manualSave.lines.find(l=>l.name==='F').track_alignments[0].reference_name,'E');
    load(run,manualSave);
    run("manualE=find_line_by_name('E');manualF=find_line_by_name('F');manualG=find_line_by_name('G');");
    assert(run('JSON.stringify(manualF.draw_map)===JSON.stringify(manualE.draw_map.slice().reverse())'));
    assert.equal(JSON.stringify(snapshot(run).stations),beforeManualStations);
    assert.deepEqual(snapshot(run),manualSave,'Manual alignment and derived geometry round trip');
    run('remove_track_alignment(manualF,0);remove_track_alignment(manualE,0);');
    assert.equal(run('JSON.stringify(manualE.draw_map)'), '[0,1,2,3,4]');
    assert.equal(run('JSON.stringify(manualF.draw_map)'), '[4,3,2,1,0]');
    assert.equal(run('N_track_points.size'),0);
    // A deleted donor cannot silently attach to a different custom route
    // reusing its old numeric slot. Stale selections keep automatic drawing.
    run(`var manualDonor=add_custom_line('Manual Donor','subway-line-long','#123456','#FFFFFF','subway');
      [0,4].forEach(id=>manualDonor.insert_station_at_pos(id,manualDonor.stations.length));
      redraw_all_lines();`);
    assert.equal(run("set_track_alignment(manualE,{from:0,to:4,mode:'follow',reference_id:manualDonor.id,reference_name:manualDonor.name})"),null);
    run('invalidate_track_alignment_reference(manualDonor);redraw_all_lines();');
    assert.equal(run('manualE.track_alignments[0].reference_id'),null);
    assert.match(run('manualE.track_alignment_status[0]'),/unavailable/);
    assert.equal(run('JSON.stringify(manualE.draw_map)'),'[0,1,2,3,4]');
    run('remove_track_alignment(manualE,0)');
    // Follow and branch: reference junction stations do not need to occur
    // on the target's automatic path. Both connector ends may be separate.
    load(run,{lines:[],stations:[],transfers:[]});
    run(`var branchE=find_line_by_name('E'),branchF=find_line_by_name('F'),branchG=find_line_by_name('G');
      var branchCoords=[[40.74,-73.94],[40.74,-73.93],[40.74,-73.92],[40.74,-73.91],[40.74,-73.90],[40.73,-73.915],[40.75,-73.935]];
      branchCoords.forEach((p,i)=>N_stations.push(new Station(p[0],p[1],'Junction '+i,'Queens')));
      [0,5].forEach(id=>branchE.insert_station_at_pos(id,branchE.stations.length));
      [5,6].forEach(id=>branchF.insert_station_at_pos(id,branchF.stations.length));
      [0,1,2,3,4].forEach(id=>branchG.insert_station_at_pos(id,branchG.stations.length));
      redraw_all_lines();`);
    load(run,snapshot(run));
    run("branchE=find_line_by_name('E');branchF=find_line_by_name('F');branchG=find_line_by_name('G');");
    assert.equal(run('JSON.stringify(branchE.draw_map)'),'[0,5]');
    assert.equal(run('JSON.stringify(branchF.draw_map)'),'[5,6]');
    const branchStations=JSON.stringify(snapshot(run).stations);
    const branchScore=score(run);
    run(`$('#track-alignment-btn').trigger('click');$('#alignment-line').val(String(branchE.id)).trigger('change');
      $('#alignment-mode').val('follow').trigger('change');
      $('#alignment-reference').val(String(branchG.id)).trigger('change');
      $('#alignment-from').val('0').trigger('change');$('#alignment-to').val('5').trigger('change');`);
    assert(run("$('#alignment-reference').val()===String(branchG.id)"),'Incompatible reference stays selected with warning');
    assert.match(run("$('#alignment-reference-help').text()"),/does not pass both anchors/);
    assert(run("$('#alignment-apply').prop('disabled')"),'Do not apply incompatible follow reference');
    run("$('#alignment-mode').val('branch').trigger('change')");
    assert(run("$('#alignment-reference').val()===String(branchG.id)"),'Switching to branch preserves reference');
    assert.equal(run("$('#alignment-reference-from').val()"),'0','Shared target anchor defaults to join station');
    assert.equal(run("$('#alignment-reference-to option[value=2]').length"),1,'Off-target reference station is selectable');
    assert.equal(run("$('#alignment-to option[value=2]').length"),0,'A target-only anchor is not required at the junction');
    run(`$('#alignment-pick-reference-to').trigger('click');`);
    assert.equal(run("$('#alignment-pick-reference-to').attr('aria-pressed')"),'true');
    run(`$('#alignment-pick-reference-to').trigger('click')`);
    assert.equal(run('track_alignment_editor.picking'),null,'Same picker button cancels selection');
    run(`$('#alignment-pick-reference-to').trigger('click');alignmentPickDom(5)`);
    assert.equal(run('track_alignment_editor.picking'),'reference-to','Non-reference station does not complete pick');
    run(`alignmentPickDom(2)`);
    assert.equal(run("$('#alignment-reference-to').val()"),'2');
    assert(run('alignmentPreviewPassesClicks()'),'Branch line and junction preview must pass clicks to stations');
    // The preview now covers junction 2. Pick it again through the SVG
    // marker; this reproduces the reported active-preview picker case.
    run(`$('#alignment-pick-reference-to').trigger('click');alignmentPickDom(2)`);
    assert.equal(run('track_alignment_editor.picking'),null,'Picking a covered junction completes');
    assert.equal(run("$('#alignment-branch-side').val()"),'exit');
    assert(run('track_alignment_editor.preview && map.hasLayer(track_alignment_editor.preview)'));
    run(`handle_map_click({latlng:L.latLng(40.739,-73.918)});
      handle_map_click({latlng:L.latLng(40.735,-73.916)});
      $('#alignment-branch-undo').trigger('click');`);
    assert.equal(run("$('#alignment-branch-count').text()"),'Approach: 0 · Exit: 1');
    run("$('#alignment-apply').trigger('click')");
    assert.equal(run("$('#alignment-message').text()"),'Alignment saved. Service stops unchanged.');
    assert.equal(run('JSON.stringify(branchE.draw_map)'),'[0,1,2,"@track:40.739,-73.918",5]');
    assert.equal(run('JSON.stringify(branchE.stations)'),'[0,5]');
    assert.equal(run('JSON.stringify(branchG.draw_map)'),'[0,1,2,3,4]');
    assert(run('shared_track_lines(1,2).includes(branchE.id) && !shared_track_lines(2,3).includes(branchE.id)'));
    assert(run('!N_stations[2].lines.includes(branchE.id)'));
    assert.equal(run('trip_trace_service_route(branchE,false)[0].parts.length'),4);
    assert.equal(run('track_alignment_editor.exit.length'),1);
    run(`handle_map_click({latlng:L.latLng(40.735,-73.916)});
      $('#alignment-branch-undo').trigger('click');$('#alignment-apply').trigger('click');`);
    assert.equal(run('branchE.track_alignments[0].exit_waypoints.length'),1,'Branch draft retains saved exit points');
    // Both ends off-route, reverse target drawing order, independent via
    // controls and a shared donor which remains unmodified.
    run(`$('#alignment-line').val(String(branchF.id)).trigger('change');
      $('#alignment-mode').val('branch').trigger('change');`);
    assert(run("$('#alignment-pick-reference-from').prop('disabled')"),'Picker waits for reference route');
    run(`$('#alignment-reference').val(String(branchG.id)).trigger('change');
      $('#alignment-pick-reference-from').trigger('click');alignmentPickDom(1);
      $('#alignment-pick-reference-to').trigger('click');alignmentPickDom(3);
      $('#alignment-from').val('6').trigger('change');$('#alignment-to').val('5').trigger('change');`);
    assert.equal(run("$('#alignment-reference-from').val()"),'1');
    assert.equal(run("$('#alignment-reference-to').val()"),'3');
    assert(run('alignmentPreviewPassesClicks()'));
    run(`
      $('#alignment-branch-side').val('entry').trigger('change');handle_map_click({latlng:L.latLng(40.745,-73.933)});
      $('#alignment-branch-side').val('exit').trigger('change');handle_map_click({latlng:L.latLng(40.735,-73.911)});
      $('#alignment-branch-clear').trigger('click');handle_map_click({latlng:L.latLng(40.734,-73.912)});
      $('#alignment-apply').trigger('click');`);
    assert.equal(run("$('#alignment-message').text()"),'Alignment saved. Service stops unchanged.');
    assert.equal(run('JSON.stringify(branchF.draw_map)'),'[5,"@track:40.734,-73.912",3,2,1,"@track:40.745,-73.933",6]');
    assert.equal(run('JSON.stringify(branchF.stations)'),'[5,6]');
    assert(run('trip_trace_service_route(branchF,true)[0].parts.every(p=>Number.isFinite(trip_trace_position(p,.5).lat))'));
    assert(run('trip_trace_graph().get(2).every(e=>e.line!==branchF && e.line!==branchE)'));
    assert.equal(JSON.stringify(snapshot(run).stations),branchStations);
    assert.deepEqual(score(run),branchScore);
    // The editor reopens the saved branch with both reference junctions and
    // connector point lists intact. Editing the departure preserves approach.
    run(`$('#alignment-list button').filter(function(){return $(this).text()==='Edit'}).trigger('click');`);
    assert.equal(run("$('#alignment-mode').val()"),'branch');
    assert.equal(run("$('#alignment-reference-from').val()"),'1');
    assert.equal(run("$('#alignment-reference-to').val()"),'3');
    assert.equal(run('track_alignment_editor.entry.length'),1);
    assert.equal(run('track_alignment_editor.exit.length'),1);
    run(`$('#alignment-reference-to').val('2').trigger('change');$('#alignment-apply').trigger('click');`);
    assert.equal(run('JSON.stringify(branchF.draw_map)'),'[5,2,1,"@track:40.745,-73.933",6]');
    const branchSave=snapshot(run);
    load(run,branchSave);
    run("branchE=find_line_by_name('E');branchF=find_line_by_name('F');branchG=find_line_by_name('G');");
    assert.deepEqual(snapshot(run),branchSave,'New junction and waypoint fields round trip');
    // Invalid saved shape, skipped stops, same-endpoint connector loops and
    // circular reference are still rejected.
    assert(!run("valid_track_alignment({from:0,to:5,mode:'follow',reference_id:6,reference_name:'G',reference_from:0,entry_waypoints:[],exit_waypoints:[]})"));
    assert.match(run("set_track_alignment(branchE,{from:0,to:5,mode:'follow',reference_id:branchG.id,reference_name:'G',reference_from:0,reference_to:2,entry_waypoints:[{lat:40.74,lng:-73.939}],exit_waypoints:[]})"),/same/);
    assert.match(run("set_track_alignment(branchG,{from:0,to:4,mode:'follow',reference_id:branchE.id,reference_name:'E',reference_from:0,reference_to:5,entry_waypoints:[],exit_waypoints:[]})"),/circular/);
    assert.equal(run('JSON.stringify(branchE.draw_map)'),'[0,1,2,"@track:40.739,-73.918",5]');
    // Deleted junctions fail safely, even if the reference service still
    // exists. Removing saved branches restores their automatic drawing.
    run("delete_station_event.call($('<div id=delete-2>')[0]);");
    assert.match(run('branchE.track_alignment_status[0]'),/junction station no longer exists/);
    assert.match(run('branchF.track_alignment_status[0]'),/junction station no longer exists/);
    assert.equal(run('JSON.stringify(branchE.draw_map)'),'[0,5]');
    assert.equal(run('JSON.stringify(branchF.draw_map)'),'[5,6]');
    run('remove_track_alignment(branchE,0);remove_track_alignment(branchF,0)');
    assert.equal(run('branchE.track_alignments.length+branchF.track_alignments.length'),0);
    // Chained references: follow two different routes as one replacement
    // between the same served stops, with one user-shaped link between them.
    load(run,{lines:[],stations:[],transfers:[]});
    run(`var chainY=add_custom_line('Chain Y','subway-line-long','#EF58F0','#FFFFFF','subway'),
      chainX=add_custom_line('Chain X','subway-line-long','#AA00EE','#FFFFFF','subway'),
      chainV=add_custom_line('Chain V','subway-line-long','#00ADD0','#FFFFFF','subway'),
      chainW=add_custom_line('Chain W','subway-line-long','#00AA00','#FFFFFF','subway');
      var chainCoords=[[40.79,-73.93],[40.80,-73.93],[40.81,-73.925],[40.82,-73.915],[40.83,-73.915],[40.84,-73.915],[40.825,-73.92],[40.85,-73.915]];
      chainCoords.forEach((p,i)=>N_stations.push(new Station(p[0],p[1],'Chain '+i,'Test')));
      [0,5].forEach(id=>chainY.insert_station_at_pos(id,chainY.stations.length));
      [2,1,0].forEach(id=>chainX.insert_station_at_pos(id,chainX.stations.length));
      [3,4,5,7].forEach(id=>chainV.insert_station_at_pos(id,chainV.stations.length));
      [5,0].forEach(id=>chainW.insert_station_at_pos(id,chainW.stations.length));
      redraw_all_lines();`);
    load(run,snapshot(run));
    run("chainY=find_line_by_name('Chain Y');chainX=find_line_by_name('Chain X');chainV=find_line_by_name('Chain V');chainW=find_line_by_name('Chain W');");
    const chainStations=JSON.stringify(snapshot(run).stations);
    const chainScore=score(run);
    assert.equal(run('JSON.stringify(chainY.draw_map)'),'[0,5]');
    // Start from the existing single-reference V alignment; prepend X without
    // having to retype the saved V junctions.
    assert.equal(run("set_track_alignment(chainY,{from:0,to:5,mode:'follow',reference_id:chainV.id,reference_name:chainV.name,reference_from:3,reference_to:5,entry_waypoints:[],exit_waypoints:[]})"),null);
    run(`$('#track-alignment-btn').trigger('click');
      $('#alignment-line').val(String(chainY.id)).trigger('change');
      $('#alignment-list button').filter(function(){return $(this).text()==='Extend as chain'}).trigger('click');
      $('#alignment-chain-before').trigger('click');
      $('#alignment-chain-reference').val(String(chainX.id)).trigger('change');`);
    assert.equal(run("$('#alignment-chain-from').val()"),'0');
    run(`$('#alignment-pick-chain-to').trigger('click');alignmentPickDom(2);`);
    assert.equal(run("$('#alignment-chain-to').val()"),'2');
    assert.equal(run("$('#alignment-chain-list button').length"),2);
    assert.equal(run("$('#alignment-chain-gap option').length"),1);
    assert.equal(run("$('#alignment-chain-gap').val()"),'1');
    assert(run('track_alignment_editor.preview && map.hasLayer(track_alignment_editor.preview)'));
    assert(run('alignmentPreviewPassesClicks()'),'Chained preview must not cover station hit targets');
    run(`$('#alignment-pick-chain-to').trigger('click');alignmentPickDom(2)`);
    assert.equal(run('track_alignment_editor.picking'),null);
    run(`handle_map_click({latlng:L.latLng(40.815,-73.921)});
      handle_map_click({latlng:L.latLng(40.816,-73.920)});
      $('#alignment-chain-undo').trigger('click');`);
    assert.equal(run("$('#alignment-chain-count').text()"),'1 via point');
    run("$('#alignment-apply').trigger('click')");
    assert.equal(run("$('#alignment-message').text()"),'Alignment saved. Service stops unchanged.');
    assert.equal(run('chainY.track_alignments.length'),1,'One atomic chain replaces the single old lock');
    assert.equal(run('chainY.track_alignments[0].mode'),'chain');
    assert.equal(run('JSON.stringify(chainY.draw_map)'),'[0,1,2,"@track:40.815,-73.921",3,4,5]');
    assert.equal(run('JSON.stringify(chainY.stations)'),'[0,5]');
    assert.equal(run('JSON.stringify(chainX.draw_map)'),'[2,1,0]');
    assert.equal(run('JSON.stringify(chainV.draw_map)'),'[3,4,5,7]');
    assert(run('shared_track_lines(0,1).includes(chainY.id) && shared_track_lines(1,2).includes(chainY.id) && shared_track_lines(3,4).includes(chainY.id) && shared_track_lines(4,5).includes(chainY.id)'));
    assert(run('[1,2,3,4].every(id=>!N_stations[id].lines.includes(chainY.id))'));
    assert.equal(run('trip_trace_service_route(chainY,false)[0].parts.length'),6);
    assert(run('trip_trace_graph().get(3).every(e=>e.line!==chainY)'));
    // More than two references can be chained. Adjacent stages sharing a
    // junction emit that station only once, even with the same donor twice.
    run(`var twoStage=JSON.parse(JSON.stringify(chainY.track_alignments[0]));
      var threeStage=JSON.parse(JSON.stringify(twoStage));
      threeStage.sections[1].reference_to=4;
      threeStage.sections.push({reference_id:chainV.id,reference_name:chainV.name,reference_from:4,reference_to:5});
      threeStage.connectors.splice(2,0,[]);`);
    assert.equal(run('set_track_alignment(chainY,threeStage)'),null);
    assert.equal(run('chainY.track_alignments[0].sections.length'),3);
    assert.equal(run('JSON.stringify(chainY.draw_map)'),'[0,1,2,"@track:40.815,-73.921",3,4,5]');
    assert.equal(run('set_track_alignment(chainY,twoStage)'),null);
    // Following a chain in reverse still copies the whole resolved geometry.
    assert.equal(run("set_track_alignment(chainW,{from:5,to:0,mode:'follow',reference_id:chainY.id,reference_name:chainY.name})"),null);
    assert(run('JSON.stringify(chainW.draw_map)===JSON.stringify(chainY.draw_map.slice().reverse())'));
    assert(run('trip_trace_service_route(chainW,true)[0].parts.every(p=>Number.isFinite(trip_trace_position(p,.5).lat))'));
    // Edit the chain, append another reference and remove it, preserving
    // unrelated connector points. Adjust existing gap, no overwrite of X/V.
    run(`$('#alignment-list button').filter(function(){return $(this).text()==='Edit'}).trigger('click');
      $('#alignment-chain-list button').eq(1).trigger('click');$('#alignment-chain-add').trigger('click');`);
    assert.equal(run("$('#alignment-chain-list button').length"),3);
    assert(run("$('#alignment-apply').prop('disabled')"));
    run("$('#alignment-chain-remove').trigger('click')");
    assert.equal(run("$('#alignment-chain-list button').length"),2);
    assert.equal(run('track_alignment_chain().connectors[1].length'),1);
    run(`$('#alignment-chain-gap').val('1').trigger('change');$('#alignment-chain-clear').trigger('click');
      handle_map_click({latlng:L.latLng(40.816,-73.92)});$('#alignment-apply').trigger('click');`);
    assert.equal(run('JSON.stringify(chainY.draw_map)'),'[0,1,2,"@track:40.816,-73.92",3,4,5]');
    assert(run('JSON.stringify(chainW.draw_map)===JSON.stringify(chainY.draw_map.slice().reverse())'));
    assert.equal(JSON.stringify(snapshot(run).stations),chainStations);
    assert.deepEqual(score(run),chainScore);
    const chainSave=snapshot(run);
    load(run,chainSave);
    run("chainY=find_line_by_name('Chain Y');chainX=find_line_by_name('Chain X');chainV=find_line_by_name('Chain V');chainW=find_line_by_name('Chain W');");
    assert.deepEqual(snapshot(run),chainSave,'Chain reference order and every connector persist');
    assert(!run("valid_track_alignment({from:0,to:5,mode:'chain',sections:[],connectors:[]})"));
    assert(!run("valid_track_alignment({from:0,to:5,mode:'chain',sections:chainY.track_alignments[0].sections,connectors:[[]]})"));
    // Cycle in the second reference is rejected, and duplicate station
    // sequences are rejected. The last valid chain remains intact.
    assert.match(run(`var cyc=JSON.parse(JSON.stringify(chainY.track_alignments[0]));
      cyc.sections[1]={reference_id:chainW.id,reference_name:chainW.name,reference_from:0,reference_to:5};
      set_track_alignment(chainY,cyc)`),/circular/);
    assert.match(run(`var duplicate=JSON.parse(JSON.stringify(chainY.track_alignments[0]));
      duplicate.sections[1]={reference_id:chainX.id,reference_name:chainX.name,reference_from:2,reference_to:0};
      duplicate.connectors=[[],[],[]];set_track_alignment(chainY,duplicate)`),/skip or reorder|repeats/);
    assert.equal(run('JSON.stringify(chainY.draw_map)'),'[0,1,2,"@track:40.816,-73.92",3,4,5]');
    // Invalidating the second reference triggers fallback for the whole chain,
    // not a partial or silently changed route. The old lock is still editable.
    run('invalidate_track_alignment_reference(chainV);redraw_all_lines()');
    assert.equal(run('chainY.track_alignments[0].sections[1].reference_id'),null);
    assert.match(run('chainY.track_alignment_status[0]'),/unavailable/);
    assert.equal(run('JSON.stringify(chainY.draw_map)'),'[0,5]');
    assert.equal(run('JSON.stringify(chainW.draw_map)'),'[5,0]');
    run('remove_track_alignment(chainY,0)');
    assert.equal(run('chainY.track_alignments.length'),0);
    // Terminal bullets depend on the actual served stops, not geometry or
    // the selected line. A shared bullet is a terminal when all represented
    // services end there; any through service keeps the normal shape.
    load(run, {lines: [], stations: [], transfers: []});
    run(`var terminusLocal = find_line_by_name('6');
      for (var i=0; i<5; i++) {
        var station = new Station(40.7+i*0.01,-73.95,'Terminal test '+i,'Manhattan');
        station.borough='Manhattan'; N_stations.push(station);
      }
      [0,1,2].forEach(id=>terminusLocal.insert_station_at_pos(id,terminusLocal.stations.length));
      make_connector(terminusLocal,'Terminal Branch');
      var terminusBranch = find_line_by_name('6-Terminal Branch');
      [2,3].forEach(id=>terminusBranch.insert_station_at_pos(id,terminusBranch.stations.length));
      var terminusExpress = make_express_route(terminusLocal).line;
      [0,2].forEach(id=>terminusExpress.insert_station_at_pos(id,terminusExpress.stations.length));
      var terminusLong = add_custom_line('Hudson Line','subway-line-long','#123456','#FFFFFF','commuter_rail');
      add_custom_line_selector(terminusLong.html,terminusLong.css,terminusLong.color_bg,terminusLong.color_text,terminusLong);
      [1,3,4].forEach(id=>terminusLong.insert_station_at_pos(id,terminusLong.stations.length));
      find_line_by_name('7').insert_station_at_pos(4,0);
      redraw_all_lines(); recalculate_all_ridership(RIDERSHIP_ADD);
      N_active_line = terminusLocal; regenerate_popups(); generate_route_diagram(terminusLocal)`);
    const terminalBullets = id => JSON.parse(run(`JSON.stringify($(N_stations[${id}].marker.getPopup().getContent())
      .find('.subway-lines > .subway-deletable').toArray().map(el=>({
        label:$(el).children('.content').text(), terminal:el.classList.contains('subway-line-terminal'),
        long:el.classList.contains('subway-line-long'), express:el.classList.contains('subway-line-diamond'),
        id:el.id
      })))`));
    const regularSix = b=>b.label==='6'&&!b.express, expressSix = b=>b.label==='6'&&b.express;
    assert(terminalBullets(0).find(regularSix).terminal);
    assert(terminalBullets(0).find(expressSix).terminal, 'Express terminal keeps a distinct diamond inside the square');
    assert.equal(terminalBullets(1).find(regularSix).terminal,false);
    assert.equal(terminalBullets(1).filter(expressSix).length,0,'Pass-through geometry is not service');
    assert.equal(terminalBullets(2).filter(regularSix).length,1,'Connector and main line keep one bullet');
    assert(terminalBullets(2).find(regularSix).terminal,'Two related segments ending at the same station use the terminal bullet');
    assert(terminalBullets(2).find(expressSix).terminal);
    assert(terminalBullets(3).find(regularSix).terminal,'Connector outer end is a terminal');
    assert(terminalBullets(1).some(b=>b.label==='Hudson Line'&&b.terminal&&b.long));
    assert(terminalBullets(3).some(b=>b.label==='Hudson Line'&&!b.terminal&&b.long));
    assert(terminalBullets(4).some(b=>b.label==='Hudson Line'&&b.terminal&&b.long));
    assert(terminalBullets(4).some(b=>b.label==='7'&&b.terminal),'An isolated first stop is a terminal');
    assert.equal(run("$('.subway-clickable.subway-line-terminal, #route-diagram .subway-line-terminal').length"),0);
    assert.equal(run("$(trip_trace_bullet_icon(terminusExpress).createIcon()).find('.subway-line-terminal').length"),0);

    // A connector terminating at an intermediate main-line station must
    // not turn the single visible group into a square.
    run(`make_connector(terminusLocal,'Inner junction');
      var innerBranch = find_line_by_name('6-Inner junction');
      [1,4].forEach(id=>innerBranch.insert_station_at_pos(id,innerBranch.stations.length));
      redraw_all_lines(); regenerate_popups()`);
    assert.equal(terminalBullets(1).filter(regularSix).length,1);
    assert.equal(terminalBullets(1).find(regularSix).terminal,false);
    // Two connectors can overlap away from their main line, too.
    run(`innerBranch.insert_station_at_pos(3,1); redraw_all_lines(); regenerate_popups()`);
    assert.equal(terminalBullets(3).filter(regularSix).length,1);
    assert.equal(terminalBullets(3).find(regularSix).terminal,false);
    assert(terminalBullets(4).find(regularSix).terminal,'An unshared branch end is still a terminal');
    run('delete_line(innerBranch)');
    assert.equal(terminalBullets(1).find(regularSix).terminal,false);
    assert(terminalBullets(3).find(regularSix).terminal,'Removing the overlap restores the endpoint square');

    // Longer shared endpoints are rectangles, while mixed through/terminal
    // stops stay oval. Express shared endpoints retain the outline square;
    // an express through service restores the normal diamond.
    run(`make_connector(terminusLong,'Shared');
      var longBranch = find_line_by_name('Hudson Line-Shared');
      [1,0,3].forEach(id=>longBranch.insert_station_at_pos(id,longBranch.stations.length));
      make_connector(terminusExpress,'Shared');
      var expressBranch = find_line_by_name('6 Express-Shared');
      [2,3].forEach(id=>expressBranch.insert_station_at_pos(id,expressBranch.stations.length));
      redraw_all_lines(); regenerate_popups()`);
    assert(terminalBullets(1).some(b=>b.label==='Hudson Line'&&b.terminal&&b.long),'Shared long-label terminal is rectangular');
    assert(terminalBullets(0).some(b=>b.label==='Hudson Line'&&!b.terminal&&b.long),'A through connector stays oval');
    assert(terminalBullets(3).some(b=>b.label==='Hudson Line'&&!b.terminal&&b.long),'A terminating connector plus a through main line stays oval');
    assert.equal(terminalBullets(2).filter(expressSix).length,1);
    assert(terminalBullets(2).find(expressSix).terminal,'All-ending express group keeps the terminal diamond outline');
    run('expressBranch.insert_station_at_pos(1,0); redraw_all_lines(); regenerate_popups()');
    assert.equal(terminalBullets(2).find(expressSix).terminal,false,'Any through express service keeps a normal diamond');
    assert(terminalBullets(3).find(expressSix).terminal);
    run('delete_line(expressBranch)');
    assert(terminalBullets(2).find(expressSix).terminal);

    // A new distant endpoint must refresh the already-generated old popup
    // even if that former endpoint is outside the new station's demand area.
    run(`geocode_to_station({latlng:{lat:40.63,lng:-73.95},name:'Extension',info:'Manhattan'},terminusLocal,'Manhattan','Test')`);
    assert.equal(terminalBullets(0).find(regularSix).terminal,false);
    assert(terminalBullets(5).find(regularSix).terminal);
    // Clicking a terminal bullet still removes the selected service only.
    run(`N_stations[5].marker.openPopup(); $(N_stations[5].marker.getPopup().getElement()).find('.subway-deletable').trigger('click')`);
    assert.equal(run('N_stations[5].active'),false);
    assert(terminalBullets(0).find(regularSix).terminal);
    // Removing the branch leaves the main-route endpoint square.
    run('delete_line(terminusBranch)');
    assert(terminalBullets(2).find(regularSix).terminal);
    const terminusSave = snapshot(run);
    assert(terminusSave.lines.every(l=>!l.css.includes('subway-line-terminal')),'Temporary endpoint shape is not saved as a route style');
    load(run,terminusSave);
    assert(terminalBullets(2).find(regularSix).terminal);
    assert(terminalBullets(2).find(expressSix).terminal);
    assert(terminalBullets(4).some(b=>b.label==='Hudson Line'&&b.terminal&&b.long));
    assert(terminalBullets(1).some(b=>b.label==='Hudson Line'&&b.terminal&&b.long),'Shared terminal survives reload');
    assert(terminalBullets(3).some(b=>b.label==='Hudson Line'&&!b.terminal&&b.long),'Mixed-service oval survives reload');

    // Hoboken-style shared endpoints and Terminal 8-style mixed airport
    // services. Unrelated through services never affect another bullet.
    run(`var sharedPath = add_custom_line('PATH','subway-line-long','#008FCC','#FFFFFF','subway');
      var sharedHblr = add_custom_line('HBLR','subway-line-long','#6BAF45','#FFFFFF','light_rail');
      [sharedPath,sharedHblr].forEach(route=>{
        add_custom_line_selector(route.html,route.css,route.color_bg,route.color_text,route);
        [0,4].forEach(id=>route.insert_station_at_pos(id,route.stations.length));
        ['Branch 1','Branch 2'].forEach((name,i)=>{
          make_connector(route,name);
          var branch=find_line_by_name(route.name+'-'+name);
          [i+1,4].forEach(id=>branch.insert_station_at_pos(id,branch.stations.length));
        });
      });
      var sharedJfk=find_line_by_name('AirTrain JFK');
      var sharedHoward=find_line_by_name('AirTrain JFK-Howard');
      var sharedArcher=find_line_by_name('AirTrain JFK-Archer');
      var sharedLga=find_line_by_name('AirTrain LGA');
      [0,4,2].forEach(id=>sharedJfk.insert_station_at_pos(id,sharedJfk.stations.length));
      [1,4].forEach(id=>sharedHoward.insert_station_at_pos(id,sharedHoward.stations.length));
      [4,3].forEach(id=>sharedArcher.insert_station_at_pos(id,sharedArcher.stations.length));
      [1,4].forEach(id=>sharedLga.insert_station_at_pos(id,sharedLga.stations.length));
      redraw_all_lines(); regenerate_popups()`);
    for (const label of ['PATH','HBLR']) {
      const bullets=terminalBullets(4).filter(b=>b.label===label);
      assert.equal(bullets.length,1);
      assert(bullets[0].terminal&&bullets[0].long,'All services ending at the shared terminal render one rectangle');
    }
    const plane = b=>b.label==='✈';
    assert.equal(terminalBullets(4).filter(plane).length,1);
    assert.equal(terminalBullets(4).find(plane).terminal,false,'Any through airport service keeps the displayed plane round');
    run('sharedJfk.remove_station(2); redraw_all_lines(); regenerate_popups()');
    assert(terminalBullets(4).find(plane).terminal,'The airport bullet becomes terminal when all services now end there');
    run('sharedLga.insert_station_at_pos(3,sharedLga.stations.length); redraw_all_lines(); regenerate_popups()');
    assert.equal(terminalBullets(4).find(plane).terminal,false,'An independent service sharing the same bullet can keep it round');
    // Explicit itineraries keep unique station membership separate from
    // repeated physical visits. Exercise all loop shapes and the actual editor.
    load(run,{lines:[],stations:[],transfers:[]});
    run(`var loopA=find_line_by_name('A'),loopB=find_line_by_name('B'),loopC=find_line_by_name('C'),
      loopD=find_line_by_name('D'),loopE=find_line_by_name('E'),loopF=find_line_by_name('F');
      [[40.75,-73.97],[40.76,-73.97],[40.76,-73.95],[40.75,-73.95],[40.74,-73.96],
       [40.75,-74.00],[40.75,-73.99],[40.74,-74.00],[40.74,-73.99],[40.75,-73.995],
       [40.755,-73.98],[40.755,-73.94]].forEach(function(p,i){N_stations.push(new Station(p[0],p[1],'Loop '+i,'Test'));});
      [0,1,2,3].forEach(id=>loopA.insert_station_at_pos(id,loopA.stations.length));
      redraw_all_lines();N_active_line=loopA; regenerate_popups();
      $('#loop-btn').trigger('click');$('#loop-close-circle').trigger('click');$('#loop-apply').trigger('click');`);
    assert(run('loop_is_open() && loop_is_closed(loopA)'));
    assert.equal(run('JSON.stringify(loopA.draw_map)'),'[0,1,2,3,0]');
    assert.equal(run('JSON.stringify(loopA.stations)'),'[0,1,2,3]');
    assert(run('loopA.tracks.length===4 && shared_track_lines(3,0).includes(loopA.id)'));
    assert(run('[0,1,2,3].every(id=>!station_bullet_is_terminal(id,[loopA.id]))'));
    assert.equal(run('JSON.stringify(trip_trace_service_route(loopA,false).map(e=>[e.from,e.to]))'),'[[0,1],[1,2],[2,3],[3,0]]');
    assert.equal(run('JSON.stringify(trip_trace_service_route(loopA,true,2).map(e=>[e.from,e.to]))'),'[[2,1],[1,0],[0,3],[3,2]]');
    // A directional split can turn back at a served station on a cycle.
    // Designation affects terminal bullets but does not reverse graph edges.
    run(`$('#loop-points').val('2').trigger('change');$('#loop-terminal').prop('checked',true).trigger('change');$('#loop-apply').trigger('click');`);
    assert(run('station_bullet_is_terminal(2,[loopA.id])'));
    assert(run('loopA.loop_path.terminals.includes(2)'));
    // A real turnaround has one common outward handle on both rendered
    // edges, not the opposite handles of a through station.
    assert(run('loopA.loop_terminal_handles.has(2)'));
    assert.equal(run('JSON.stringify(loopA.tracks[1].getPath()[4])'),
      run('JSON.stringify(loopA.tracks[2].getPath()[3])'));
    assert(run('loopA.tracks[1].getPath()[4][0]<N_stations[2].marker.getLatLng().lat && loopA.tracks[1].getPath()[4][1]<N_stations[2].marker.getLatLng().lng'));
    assert.equal(run('JSON.stringify(trip_trace_service_route(loopA,false).map(e=>[e.from,e.to]))'),'[[0,1],[1,2],[2,3],[3,0]]');
    assert.equal(run("loop_validate(loopA,{points:loopA.loop_path.points,direction:'both',terminals:[5]},N_stations)"),'Designated terminals must be unique served stations.');
    run(`$('#loop-points').val('2').trigger('change');$('#loop-terminal').prop('checked',false).trigger('change');$('#loop-apply').trigger('click');`);
    assert(run('!station_bullet_is_terminal(2,[loopA.id])'));
    assert(run('!loopA.loop_terminal_handles.has(2)'));
    assert.notEqual(run('JSON.stringify(loopA.tracks[1].getPath()[4])'),
      run('JSON.stringify(loopA.tracks[2].getPath()[3])'));
    // A single station-to-station journey can use the closing edge.
    assert.equal(run('find_trip_trace_route(3,0).length'),1);
    assert.equal(run('find_trip_trace_route(0,3).length'),1);
    run(`$('#loop-close').trigger('click');
      [5,6,0,1,2,3].forEach(id=>loopB.insert_station_at_pos(id,loopB.stations.length));
      [0,2].forEach(id=>loopC.insert_station_at_pos(id,loopC.stations.length));
      [5,6,0,1,2,3].forEach(id=>loopD.insert_station_at_pos(id,loopD.stations.length));
      [0,1,2,3,4].forEach(id=>loopE.insert_station_at_pos(id,loopE.stations.length));
      [5,6,0,1,2,3,7,8].forEach(id=>loopF.insert_station_at_pos(id,loopF.stations.length));
      redraw_all_lines();
      N_active_line=loopB;$('#loop-btn').trigger('click');$('#loop-points').val('1').trigger('change');
      handle_map_click({latlng:L.latLng(40.75,-73.98)});
      $('#loop-return').trigger('click');$('#loop-apply').trigger('click');$('#loop-close').trigger('click');`);
    assert(run('loopB.loop_path&&loop_is_closed(loopB)'));
    assert(run('loopB.draw_map[2]===loopB.draw_map[7] && typeof loopB.draw_map[2]==="string"'));
    assert(run('loopB.tracks[0]===loopB.tracks[8] && loopB.track_reversed[8]'));
    assert(run('loopB.tracks[1]===loopB.tracks[7] && loopB.track_reversed[7]'));
    assert(run('N_stations.length===12 && station_bullet_is_terminal(5,[loopB.id]) && !station_bullet_is_terminal(6,[loopB.id])'));
    assert.equal(run('JSON.stringify(loop_visit_stops(loopB))'),'[5,6,0,1,2,3,6,5]');
    assert.equal(run('JSON.stringify(trip_trace_service_route(loopB,false).map(e=>e.to))'),'[6,0,1,2,3,6,5]');
    assert(run('trip_trace_service_route(loopB,false).at(-1).parts[0].reverse'));
    assert(run('shared_track_lines(1,2).includes(loopA.id)&&shared_track_lines(1,2).includes(loopB.id)'));
    assert.equal(run("set_loop_path(loopD,{direction:'both',points:[5,6,0,1,2,3,0,6,5]})"),null);
    assert(run('station_bullet_is_terminal(5,[loopD.id])&&!station_bullet_is_terminal(0,[loopD.id])'));
    assert.equal(run("set_loop_path(loopE,{direction:'both',points:[0,1,2,0,3,4,0]})"),null);
    assert.equal(run('trip_trace_service_route(loopE,false).length'),6);
    assert.equal(run("set_loop_path(loopF,{direction:'both',points:[5,6,0,1,2,3,0,6,5,7,8,5]})"),null);
    assert.equal(run('trip_trace_service_route(loopF,false).length'),11);
    assert(run('!station_bullet_is_terminal(5,[loopF.id])'));
    // Copy the actual curved shared circuit to an express service. Visits to
    // local-only stops remain geometry and are not graph boarding nodes.
    run(`N_active_line=loopC;$('#loop-btn').trigger('click');$('#loop-reference').val(String(loopA.id)).trigger('change');
      $('#loop-points').val('0').trigger('change'); $('#loop-points').val('1').trigger('change');
      // Remove the original endpoint and replace it with the full reference.
      $('#loop-remove').trigger('click');
      $('#loop-reference-from').val('0');$('#loop-reference-to').val('4');$('#loop-copy-reference').trigger('click');
      $('#loop-apply').trigger('click');$('#loop-close').trigger('click');`);
    assert.equal(run('JSON.stringify(loopC.draw_map)'),'[0,1,2,3,0]');
    assert.equal(run('JSON.stringify(loop_visit_stops(loopC))'),'[0,2,0]');
    const driveLoop=JSON.parse(run('JSON.stringify(drive3d_snapshot(loopC,false))'));
    assert.deepEqual(driveLoop.stops.map(s=>s.id),[0,2,0]);
    assert(driveLoop.service.closed && driveLoop.path.length>3);
    const driveRepeated=JSON.parse(run('JSON.stringify(drive3d_snapshot(loopB,false))'));
    assert.deepEqual(driveRepeated.stops.map(s=>s.id),[5,6,0,1,2,3,6,5]);
    assert(require('../drive3d/route').build(driveRepeated).total>0);

    assert(run('!trip_trace_graph().get(1).some(e=>e.line===loopC)'));
    assert(run('shared_track_lines(3,0).includes(loopC.id)'));
    // Actual editor split/move operations reuse all visits to the same edge or
    // junction. Discard restores the committed path and leaves passenger data alone.
    run(`N_active_line=loopB;$('#loop-btn').trigger('click');$('#loop-points').val('0').trigger('change');
      $('#loop-split').trigger('click');`);
    assert(run('loop_editor.points.length===loopB.loop_path.points.length+2'));
    assert(run('loop_editor.points.filter(p=>loop_points_equal(p,loop_editor.points[loop_editor.selected])).length===2'));
    run(`$('#loop-move').trigger('click');handle_map_click({latlng:L.latLng(40.751,-73.995)});`);
    assert(run('loop_editor.points.filter(p=>p.lat===40.751&&p.lng===-73.995).length===2'));
    run("$('#loop-reload').trigger('click');$('#loop-close').trigger('click')");
    assert(run('loopB.draw_map.length===10'));
    // Independent entry/exit, with a copied arc through the saved loop seam.
    run(`var loopH=find_line_by_name('H')||find_line_by_name('J');
      [4,3,1,7].forEach(id=>loopH.insert_station_at_pos(id,loopH.stations.length));
      redraw_all_lines();N_active_line=loopH;$('#loop-btn').trigger('click');
      $('#loop-reference').val(String(loopA.id)).trigger('change');
      $('#loop-reference-from').val('3');$('#loop-reference-to').val('1');$('#loop-reference-wrap').prop('checked',true);
      loop_editor.points=[4,7];loop_editor.selected=0;loop_copy_reference();$('#loop-apply').trigger('click');$('#loop-close').trigger('click');`);
    assert.equal(run('JSON.stringify(loopH.draw_map)'),'[4,3,0,1,7]');
    assert(run('!loop_is_closed(loopH)&&loopH.draw_map.includes(0)&&!loopH.has_station(0)'));
    assert(run('shared_track_lines(3,0).includes(loopH.id)'));
    // Reverse-only and forward-only services constrain passenger routing.
    run(`var loopG=find_line_by_name('G');
      [10,11].forEach(id=>loopG.insert_station_at_pos(id,loopG.stations.length));
      redraw_all_lines();set_loop_path(loopG,{direction:'forward',points:[10,{lat:40.755,lng:-73.96},11]});`);
    assert.equal(run('find_trip_trace_route(11,10)'),null);
    assert.equal(run('find_trip_trace_route(10,11).length'),1);
    assert.equal(run('trip_trace_service_route(loopG,true)'),null);
    assert.equal(run("set_loop_path(loopG,{direction:'reverse',points:loopG.loop_path.points})"),null);
    assert.equal(run('find_trip_trace_route(10,11)'),null);
    assert.equal(run('find_trip_trace_route(11,10).length'),1);
    assert.equal(run('find_trip_trace_route(10,0)'),null,'Crossing tracks without a passenger station do not create a transfer');
    // Entire-service picker includes reverse-only services, can rotate a
    // circuit, and pauses at the seam before starting another lap.
    run(`trip_trace_open();$('#trip-trace-mode').val('service').trigger('change');
      $('#trip-trace-service').val(String(loopG.id)).trigger('change');`);
    assert.equal(run("$('#trip-trace-direction').val()"),'reverse');
    assert(run("$('#trip-trace-reverse').prop('disabled')"));
    run(`$('#trip-trace-service').val(String(loopA.id)).trigger('change');
      $('#trip-trace-loop-start').val('2').trigger('change');$('#trip-trace-loop-repeat').val('repeat').trigger('change');
      trip_trace_run();trip_trace_cancel_frame();`);
    assert(run('trip_trace.repeat&&trip_trace.route[0].from===2&&trip_trace.route.at(-1).to===2'));
    assert(run('trip_trace.endpoints.length===1&&trip_trace.dwellStops.length===4'));
    run(`trip_trace.nextDwell=3;trip_trace.elapsed=trip_trace.duration-0.01;trip_trace_advance(100);`);
    assert(run('trip_trace.dwell&&trip_trace.dwell.station===2'));
    run('trip_trace_tick(0);trip_trace_cancel_frame();');
    assert(run('trip_trace.elapsed===trip_trace.duration&&trip_trace.dwell'));
    run('trip_trace_advance(1000);trip_trace_tick(0);trip_trace_cancel_frame();');
    assert.equal(run('trip_trace.elapsed'),0);
    run('trip_trace_close()');
    // An added stop on a shared stem is inserted at both traversals. Deleting
    // it must undo those insertions in BOTH explicit itineraries.
    var stemBefore=run('JSON.stringify([loopB.loop_path,loopD.loop_path])');
    run('loopB.insert_station(9);redraw_all_lines()');
    assert.equal(run('loopB.draw_map.filter(p=>p===9).length'),2);
    assert(run('loopB.stations.filter(p=>p===9).length===1'));
    assert(run('loopD.draw_map.filter(p=>p===9).length===2 && !loopD.stations.includes(9)'));
    run('loopB.remove_station(9);redraw_all_lines();regenerate_popups()');
    assert(run('loopB.loop_path&&loop_is_closed(loopB)&&!loopB.draw_map.includes(9)&&!N_stations[9].active'));
    assert.equal(run('JSON.stringify([loopB.loop_path,loopD.loop_path])'),stemBefore);
    assert(run('loopB.control_points.every(pair=>pair.flat().every(Number.isFinite))'));
    const loopSave=snapshot(run);
    assert(loopSave.lines.some(l=>l.loop_path&&l.loop_path.points.some(p=>typeof p==='object')));
    assert(loopSave.lines.every(l=>new Set(l.stations).size===l.stations.length));
    const badLoop=JSON.parse(JSON.stringify(loopSave));
    badLoop.lines.find(l=>l.name==='A').loop_path.points[1]=123456;
    assert.throws(()=>run('validate_save_shape('+JSON.stringify(badLoop)+')'),/Invalid line/);
    load(run,loopSave);
    run("loopA=find_line_by_name('A');loopB=find_line_by_name('B');loopC=find_line_by_name('C');loopG=find_line_by_name('G');");
    assert.equal(run('JSON.stringify(loopA.draw_map)'),'[0,1,2,3,0]');
    assert.equal(run('JSON.stringify(loop_visit_stops(loopB))'),'[5,6,0,1,2,3,6,5]');
    assert(run('loopC.draw_map.includes(3)&&!loopC.stations.includes(3)&&loopG.loop_path.direction==="reverse"'));
    run("N_active_line=loopA;$('#loop-btn').trigger('click');$('#loop-clear').trigger('click');$('#loop-close').trigger('click')");
    assert.equal(run('loopA.loop_path'),null);
    assert.equal(run('JSON.stringify(loopA.draw_map)'),'[0,1,2,3]');
    assert(run('loopB.loop_path&&loopC.loop_path'));
    // A fixed loop/travel path intentionally takes priority over track locks;
    // the editor must explain that instead of appearing broken. The editors
    // are mutually exclusive when opening the map picker.
    run(`N_active_line=loopB;$('#track-alignment-btn').trigger('click');
      $('#alignment-line').val(String(loopB.id)).trigger('change');`);
    assert(run('track_alignment_is_open() && !loop_is_open()'));
    assert.match(run("$('#alignment-target-help').text()"),/saved Loop \/ Travel Path/);
    assert(run("$('#alignment-pick-from').prop('disabled')&&$('#alignment-apply').prop('disabled')"));
    run("$('#loop-btn').trigger('click')");
    assert(run('loop_is_open() && !track_alignment_is_open()'));
    run("$('#track-alignment-btn').trigger('click')");
    assert(run('track_alignment_is_open() && !loop_is_open()'));
    run("$('#alignment-close').trigger('click')");
    // Airport-style circle with a virtual junction and a one-way balloon
    // taking the same ring in reverse. Branch smoothing must not flatten
    // the uninterrupted circle at the shared junction.
    load(run,{lines:[],stations:[],transfers:[]});
    run(`var ring=find_line_by_name('A'), balloon=find_line_by_name('B'), secondBalloon=find_line_by_name('C');
      [[40.75,-73.97],[40.76,-73.97],[40.76,-73.95],[40.75,-73.95],[40.73,-73.99],[40.72,-73.98]].forEach(function(p,i){N_stations.push(new Station(p[0],p[1],'Curve '+i,'Test'));});
      [0,1,2,3].forEach(id=>ring.insert_station_at_pos(id,ring.stations.length));
      [4,0,1,2,3].forEach(id=>balloon.insert_station_at_pos(id,balloon.stations.length));
      [5,4,0,1,2,3].forEach(id=>secondBalloon.insert_station_at_pos(id,secondBalloon.stations.length));
      var junction={lat:40.747,lng:-73.96};
      set_loop_path(ring,{direction:'forward',points:[0,1,2,3,junction,0]});
      set_loop_path(balloon,{direction:'forward',points:[4,junction,3,2,1,0,junction,4],terminals:[4]});
      set_loop_path(secondBalloon,{direction:'forward',points:[5,4,junction,3,2,1,0,junction,4,5],terminals:[5]});`);
    assert(run('ring.simple_loop_geometry && !balloon.simple_loop_geometry'));
    // One original junction becomes three deterministic geometry-only
    // ports, with the circle using the third side and each balloon using
    // the two stem sides. No passenger stops or authored points are added.
    assert(run(`ring.unexpanded_draw_map.length===6 && ring.draw_map.length===7 &&
      balloon.unexpanded_draw_map.length===8 && balloon.draw_map.length===10`));
    assert(run(`var ringPorts=ring.draw_map.filter(id=>get_track_point(id).wye_port);
      var branchPorts=balloon.draw_map.filter(id=>get_track_point(id).wye_port);
      ringPorts.length===2 && branchPorts.length===4 &&
      new Set(ringPorts.concat(branchPorts)).size===3 &&
      ringPorts[0]===branchPorts[1] && ringPorts[1]===branchPorts[2] &&
      branchPorts[0]===branchPorts[3]`));
    assert(run('N_stations.length===6 && ring.loop_path.points.length===6 && balloon.loop_path.points.length===8'));
    assert.equal(run('JSON.stringify(secondBalloon.draw_map.slice(1,-1))'),run('JSON.stringify(balloon.draw_map)'));
    assert.equal(run('JSON.stringify(loop_visit_stops(secondBalloon))'),'[5,4,3,2,1,0,4,5]');
    assert.equal(run('trip_trace_service_route(secondBalloon,true)'),null);
    assert.equal(run('JSON.stringify(loop_visit_stops(ring))'),'[0,1,2,3,0]');
    assert.equal(run('JSON.stringify(loop_visit_stops(balloon))'),'[4,3,2,1,0,4]');
    assert(run(`[3,5].every(i=>{
      const occurrence=track_edge_occurrence(balloon.draw_map,ring.draw_map[i],ring.draw_map[i+1]);
      const p=ring.tracks[i].getPath(),q=balloon.tracks[occurrence.index].getPath();
      return JSON.stringify([p[1],p[3],p[4],p[5]])===JSON.stringify([q[5],q[4],q[3],q[1]]);
    })`),'Reverse-running branch uses the identical shared outer arms');
    assert(run(`var junctionSides=new Set();
      [ring,balloon].forEach(l=>l.draw_map.slice(1).forEach((id,i)=>{
        if(get_track_point(id).wye_port && get_track_point(l.draw_map[i]).wye_port)
          junctionSides.add(track_edge_key(id,l.draw_map[i]));
      }));junctionSides.size===3`));
    assert(run(`[ring,balloon,secondBalloon].every(l=>trip_trace_service_route(l,false).every(e=>e.parts.every((part,i,parts)=>{
      const p=part.track.getPath(), end=part.reverse?p[1]:p[5], start=part.reverse?p[5]:p[1];
      if(!i)return true;const prev=parts[i-1], q=prev.track.getPath(), prevEnd=prev.reverse?q[1]:q[5];
      return JSON.stringify(prevEnd)===JSON.stringify(start);
    })))`),'Trace crosses each side continuously');
    assert.equal(run('trip_trace_service_route(ring,true)'),null);
    assert.equal(run('trip_trace_service_route(balloon,true)'),null);
    assert(run(`[ring,balloon,secondBalloon].every(l=>{
      let cursor=0,original=l.unexpanded_draw_map;
      return trip_trace_service_route(l,false).every(e=>{
        const end=original.indexOf(e.to,cursor+1);
        let distance=0;
        for(let i=cursor;i<end;i++)distance+=trip_trace_distance(original[i],original[i+1]);
        cursor=end;
        return Math.abs(distance-e.distance)<1e-8;
      });
    })`),'Visual junction does not change routing distance');
    assert(run('balloon.tracks[0]===balloon.tracks.at(-1) && balloon.track_reversed.at(-1)'));
    // References copy the authored center, not transient generated ports.
    assert(run('loop_reference_draw_map(ring).length===ring.loop_path.points.length && loop_reference_draw_map(ring)[4]===loop_point_key(junction)'));
    run(`N_active_line=balloon;$('#loop-btn').trigger('click');$('#loop-reference').val(String(ring.id)).trigger('change');`);
    assert.equal(run("$('#loop-reference-from option').length"),6);
    run("$('#loop-close').trigger('click')");
    const derivedRing=run('JSON.stringify(ring.draw_map)');
    const derivedBalloon=run('JSON.stringify(balloon.draw_map)');
    const curveSave=snapshot(run);
    load(run,curveSave);
    run("ring=find_line_by_name('A');balloon=find_line_by_name('B');");
    assert.equal(run('JSON.stringify(ring.draw_map)'),derivedRing);
    assert.equal(run('JSON.stringify(balloon.draw_map)'),derivedBalloon);
    assert.equal(curveSave.lines.find(l=>l.name==='A').draw_map.length,6);
    assert.deepEqual(snapshot(run).lines,curveSave.lines);
    // The fixture inserts stations directly, without the normal UI demand
    // recalculation. Compare the normalized saves after first load.
    const normalizedCurveSave=snapshot(run);
    load(run,normalizedCurveSave);
    assert.deepEqual(snapshot(run),normalizedCurveSave);
    run("ring=find_line_by_name('A');balloon=find_line_by_name('B');secondBalloon=find_line_by_name('C');clear_loop_path(balloon);clear_loop_path(secondBalloon)");
    assert(run('ring.unexpanded_draw_map===null && ring.draw_map.length===6 && !ring.draw_map.some(id=>get_track_point(id).wye_port)'));
    // Removing a loop terminal must shorten its out-and-back tail instead
    // of rotating the same invisible ghost spur around the storage seam.
    load(run,{lines:[],stations:[],transfers:[]});
    run(`var trimLine=find_line_by_name('A'), sharedLine=find_line_by_name('C');
      [[40.75,-73.97],[40.76,-73.97],[40.765,-73.96],[40.76,-73.95],
       [40.74,-73.97],[40.73,-73.97],[40.74,-73.95]].forEach(function(p,i){
        N_stations.push(new Station(p[0],p[1],'Trim '+i,'Test'));
      });
      [5,4,0,1,2,3].forEach(id=>trimLine.insert_station_at_pos(id,trimLine.stations.length));
      [4,6].forEach(id=>sharedLine.insert_station_at_pos(id,sharedLine.stations.length));
      var stemPoint={lat:40.745,lng:-73.97};
      set_loop_path(trimLine,{direction:'forward',points:[5,4,stemPoint,0,1,2,3,0,stemPoint,4,5],terminals:[5,2]});`);
    var trimOriginal=snapshot(run);
    run("delete_station_event.call($('<div id=delete-5>')[0])");
    assert(run('!N_stations[5].active && loop_is_closed(trimLine)'));
    assert.equal(run('JSON.stringify(loop_visit_stops(trimLine))'),'[4,0,1,2,3,0,4]');
    assert.equal(run('JSON.stringify(trimLine.loop_path.points)'),'[4,{"lat":40.745,"lng":-73.97},0,1,2,3,0,{"lat":40.745,"lng":-73.97},4]');
    assert(run('loop_station_is_terminal(trimLine,4) && !trimLine.loop_path.terminals.includes(5)'));
    // Removing only this service from a shared terminal leaves the other
    // service and the physical station intact, but prunes the emptied limb.
    run(`remove_line_from_station_event.call($('<div id="4:'+trimLine.id+'">')[0])`);
    assert(run('N_stations[4].active && sharedLine.has_station(4) && !trimLine.has_station(4)'));
    assert.equal(run('JSON.stringify(trimLine.loop_path.points)'),'[0,1,2,3,0]');
    assert.equal(run('JSON.stringify(trimLine.loop_path.terminals)'),'[2]');
    assert.equal(run('trip_trace_service_route(trimLine,true)'),null);
    assert(run('trip_trace_service_route(trimLine,false).length===4 && trimLine.tracks.length===4'));
    // A deleted ordinary stop between surviving stops reconnects the
    // circuit, rather than leaving an invisible station-shaped kink.
    run("delete_station_event.call($('<div id=delete-1>')[0])");
    assert.equal(run('JSON.stringify(trimLine.loop_path.points)'),'[0,2,3,0]');
    assert.equal(run('JSON.stringify(loop_visit_stops(trimLine))'),'[0,2,3,0]');
    var trimmedSave=snapshot(run);
    load(run,trimmedSave);
    run("trimLine=find_line_by_name('A');sharedLine=find_line_by_name('C');");
    assert.deepEqual(snapshot(run).lines,trimmedSave.lines);
    assert(run('loop_is_closed(trimLine)&&sharedLine.has_station(4)'));

    // An older save stores the now-deleted terminal as an invisible
    // coordinate and rotates the path around it. Import trims the orphan
    // retraced tail but respects still-needed custom geometry.
    var legacyTrim=JSON.parse(JSON.stringify(trimOriginal));
    var oldTerminal=legacyTrim.stations[5];
    oldTerminal.active=false;
    var legacyRoute=legacyTrim.lines.find(l=>l.name==='A');
    legacyRoute.stations=legacyRoute.stations.filter(id=>id!==5);
    legacyRoute.loop_path.terminals=[2];
    legacyRoute.loop_path.points=[4,{lat:40.745,lng:-73.97},0,1,2,3,0,{lat:40.745,lng:-73.97},4,
      {lat:oldTerminal.lat,lng:oldTerminal.lng},4];
    load(run,legacyTrim);
    run("trimLine=find_line_by_name('A');");
    assert.equal(run('JSON.stringify(trimLine.loop_path.points)'),'[4,{"lat":40.745,"lng":-73.97},0,1,2,3,0,{"lat":40.745,"lng":-73.97},4]');
    assert(run('loop_station_is_terminal(trimLine,4) && trip_trace_service_route(trimLine,false).length===6'));

    // A non-station junction with adjacent independent excursions must
    // retain the one unrelated to the station removal. Distinct paths in
    // an emptied lobe can be trimmed when its actual passenger stop is lost.
    assert.equal(run(`JSON.stringify(loop_trim_empty_excursions(
      [0,{lat:40,lng:-74},{lat:41,lng:-74},{lat:40,lng:-74},4,{lat:41,lng:-75},{lat:40,lng:-74},2],
      new Set([0,2]),new Set(['4'])))`),'[0,{"lat":40,"lng":-74},{"lat":41,"lng":-74},{"lat":40,"lng":-74},2]');
    assert.equal(run(`JSON.stringify(loop_trim_empty_excursions([0,4,6,0,2,3,0],
      new Set([0,2,3]),new Set(['4'])))`),'[0,2,3,0]');

    // Purely authored empty loops are not auto-removed merely because
    // a different station is deleted. The editor's manual action is
    // draft-only and reversible until Apply.
    run(`var emptyPoint={lat:40.751,lng:-73.96};
      set_loop_path(trimLine,{direction:'reverse',points:[4,stemPoint,0,1,2,3,0,emptyPoint,0,stemPoint,4],terminals:[4,2]});
      delete_station_event.call($('<div id=delete-1>')[0]);
      N_active_line=trimLine;$('#loop-btn').trigger('click');`);
    assert(run('trimLine.loop_path.points.some(p=>loop_points_equal(p,emptyPoint)) && !$("#loop-trim-empty").prop("disabled")'));
    run("$('#loop-trim-empty').trigger('click')");
    assert(run('!loop_editor.points.some(p=>loop_points_equal(p,emptyPoint)) && trimLine.loop_path.points.some(p=>loop_points_equal(p,emptyPoint))'));
    run("$('#loop-reload').trigger('click')");
    assert(run('loop_editor.points.some(p=>loop_points_equal(p,emptyPoint))'));
    run("$('#loop-trim-empty').trigger('click');$('#loop-apply').trigger('click');$('#loop-close').trigger('click')");
    assert(run('!trimLine.loop_path.points.some(p=>loop_points_equal(p,emptyPoint)) && trimLine.loop_path.direction==="reverse"'));
    assert.equal(run('trip_trace_service_route(trimLine,false)'),null);
    assert(run('trip_trace_service_route(trimLine,true).length>0'));

    // Build beyond both ends of a directional loop, starting with a
    // retraced seam and a separately marked turnaround on the circuit.
    load(run,{lines:[],stations:[],transfers:[]});
    run(`var growLine=find_line_by_name('A'), growShared=find_line_by_name('C'), growOther=find_line_by_name('D');
      [[40.72,-74],[40.73,-74],[40.745,-73.997],[40.745,-74.003],[40.76,-74]].forEach(function(p,i){
        N_stations.push(new Station(p[0],p[1],'Grow '+i,'Test'));
      });
      [0,1,2,3,4].forEach(id=>growLine.insert_station_at_pos(id,growLine.stations.length));
      [0,1].forEach(id=>growShared.insert_station_at_pos(id,growShared.stations.length));
      set_loop_path(growLine,{direction:'forward',points:[0,1,2,4,3,1,0],terminals:[4]});
      set_loop_path(growShared,{direction:'both',points:[0,1]});
      N_active_line=growLine;
      function testBuild(route,lat,lng){geocode_to_station({latlng:L.latLng(lat,lng),name:'Added stop',info:'Test'},route,'None','None');}
      testBuild(growLine,40.71,-74);
      testBuild(growLine,40.70,-74);`);
    assert.equal(run('JSON.stringify(growLine.loop_path.points)'),'[6,5,0,1,2,4,3,1,0,5,6]');
    assert(run('loop_station_is_terminal(growLine,6)&&!loop_station_is_terminal(growLine,0)&&!loop_station_is_terminal(growLine,5)'));
    assert(run('growLine.tracks[0]===growLine.tracks.at(-1)&&growLine.track_reversed.at(-1)'));
    assert.equal(run('JSON.stringify(growShared.loop_path.points)'),'[0,1]');
    // Beyond a designated internal turnaround, retain BOTH approaches,
    // build one common out-and-back stem, and move the terminal indicator.
    run('testBuild(growLine,40.77,-74)');
    assert(run('N_stations[7].lines.length===1&&N_stations[7].marker.options.fillColor==="black"&&N_stations[7].marker.options.color==="white"'));
    assert(run('N_stations[6].marker.options.fillColor==="black"'));
    run(`testBuild(growOther,40.78,-74);
      build_to_station_event.call($('<div id="build-8" class="line-'+growLine.id+'">')[0]);`);
    assert.equal(run('JSON.stringify(growLine.loop_path.points)'),'[6,5,0,1,2,4,7,8,7,4,3,1,0,5,6]');
    assert.equal(run('JSON.stringify(growLine.loop_path.terminals)'),'[8]');
    assert(run('loop_station_is_terminal(growLine,8)&&!loop_station_is_terminal(growLine,4)&&!loop_station_is_terminal(growLine,7)'));
    assert(run('growLine.tracks[6]===growLine.tracks[7] && growLine.track_reversed[7]!==growLine.track_reversed[6]'));
    assert(run('growOther.has_station(8)&&growOther.stations.length===1'));
    assert(run('trip_trace_service_route(growLine,true)===null&&trip_trace_service_route(growLine,false).length===14'));
    // Building in the middle of existing track still subdivides all
    // traversals and shared geometry, without changing any other stops.
    run('testBuild(growLine,40.725,-74)');
    assert.equal(run('JSON.stringify(growShared.loop_path.points)'),'[0,9,1]');
    assert(run('!growShared.has_station(9)&&growLine.stations.filter(id=>id===9).length===1'));
    assert.equal(run('JSON.stringify(growLine.loop_path.points)'),'[6,5,0,9,1,2,4,7,8,7,4,3,1,9,0,5,6]');
    var grownSave=snapshot(run);
    load(run,grownSave);
    run("growLine=find_line_by_name('A');growShared=find_line_by_name('C');growOther=find_line_by_name('D');");
    assert.deepEqual(snapshot(run).lines,grownSave.lines);
    assert(run('growLine.control_points.every(pair=>pair.flat().every(Number.isFinite))'));
    // Shrinking again restores the previous marked turnaround, even when
    // the removed stop continues serving another route.
    run(`remove_line_from_station_event.call($('<div id="8:'+growLine.id+'">')[0]);`);
    assert.equal(run('JSON.stringify(growLine.loop_path.terminals)'),'[7]');
    assert(run('growOther.has_station(8)&&N_stations[8].active'));
    run("delete_station_event.call($('<div id=delete-7>')[0])");
    assert.equal(run('JSON.stringify(growLine.loop_path.terminals)'),'[4]');
    assert.equal(run('JSON.stringify(growLine.loop_path.points)'),'[6,5,0,9,1,2,4,3,1,9,0,5,6]');
    // Open itineraries extend without adding a return leg. A pure
    // unmarked circuit, by contrast, still inserts new stops in its ring.
    run(`var growCircle=find_line_by_name('E');
      [1,2,3,4].forEach(id=>growCircle.insert_station_at_pos(id,growCircle.stations.length));
      set_loop_path(growCircle,{direction:'reverse',points:[1,2,4,3,1]});
      testBuild(growShared,40.71,-74.004);testBuild(growShared,40.74,-74);
      testBuild(growCircle,40.77,-74);`);
    assert.equal(run('JSON.stringify(growShared.loop_path.points)'),'[10,0,9,1,11]');
    assert(run('!loop_is_closed(growShared)&&loop_station_is_terminal(growShared,10)&&loop_station_is_terminal(growShared,11)'));
    assert(run('loop_simple_circuit(growCircle)&&growCircle.loop_path.direction==="reverse"&&!loop_station_is_terminal(growCircle,12)'));

    // Off-edge infill on a ring shared by two one-way services must undo
    // both physical subdivisions when the new station is deleted.
    load(run,{lines:[],stations:[],transfers:[]});
    run(`var insideA=find_line_by_name('A'),insideB=find_line_by_name('B'),insideC=find_line_by_name('C');
      [[40.75,-74],[40.76,-74],[40.76,-73.98],[40.75,-73.98],[40.74,-74],[40.77,-73.99]].forEach(function(p,i){
        N_stations.push(new Station(p[0],p[1],'Inside '+i,'Test'));
      });
      [0,1,2,3].forEach(id=>insideA.insert_station_at_pos(id,insideA.stations.length));
      [4,0,1,2,3].forEach(id=>insideB.insert_station_at_pos(id,insideB.stations.length));
      set_loop_path(insideA,{direction:'forward',points:[0,1,2,3,0]});
      set_loop_path(insideB,{direction:'forward',points:[4,0,3,2,1,0,4]});
      function insideGeometry(){return JSON.stringify([insideA,insideB].map(l=>[l.loop_path,l.draw_map,l.tracks.map(t=>t.getPath())]));}`);
    var insideOriginal=run('insideGeometry()');
    run('testBuild(insideA,40.762,-73.99)');
    assert.equal(run('JSON.stringify(insideA.loop_path.points)'),'[0,1,6,2,3,0]');
    assert.equal(run('JSON.stringify(insideB.loop_path.points)'),'[4,0,3,2,6,1,0,4]');
    assert(run('insideA.has_station(6)&&!insideB.has_station(6)'));
    var insideBuilt=snapshot(run);
    // If the other service begins serving the new stop, removing only the
    // first service must preserve the still-shared physical track.
    run(`build_to_station_event.call($('<div id="build-6" class="line-'+insideB.id+'">')[0]);
      remove_line_from_station_event.call($('<div id="6:'+insideA.id+'">')[0]);`);
    assert(run('!insideA.has_station(6)&&insideA.draw_map.includes(6)&&insideB.has_station(6)'));
    run("delete_station_event.call($('<div id=delete-6>')[0])");
    assert.equal(run('insideGeometry()'),insideOriginal);
    // Reproduce the ghost in an older save: a deleted infill stop was
    // serialized at its coordinates in both explicit itineraries.
    var oldGhost=JSON.parse(JSON.stringify(insideBuilt));
    var ghost=oldGhost.stations[6];ghost.active=false;
    oldGhost.lines.forEach(l=>{
      l.stations=l.stations.filter(id=>id!==6);
      if(l.loop_path)l.loop_path.points=l.loop_path.points.map(p=>p===6?{lat:ghost.lat,lng:ghost.lng}:p);
    });
    load(run,oldGhost);
    run("insideA=find_line_by_name('A');insideB=find_line_by_name('B');insideC=find_line_by_name('C');");
    assert.equal(run('insideGeometry()'),insideOriginal);
    // A still-active stop on an unrelated route need not bend this loop.
    run(`insideC.insert_station(5);insideC.insert_station(1);
      var insideD=find_line_by_name('D');
      [4,5,3].forEach(id=>insideD.insert_station_at_pos(id,insideD.stations.length));
      set_loop_path(insideD,{direction:'both',points:[4,5,3,4]});
      remove_line_from_station_event.call($('<div id="5:'+insideD.id+'">')[0]);`);
    assert(run('insideC.has_station(5)&&N_stations[5].active&&!insideD.draw_map.includes(5)'));
    assert.equal(run('JSON.stringify(insideD.loop_path.points)'),'[4,3,4]');
    // A genuinely shared junction with three remaining approaches must
    // survive physical station deletion as geometry, not a passenger stop.
    run(`
      remove_line_from_station_event.call($('<div id="1:'+insideA.id+'">')[0]);`);
    assert(run('insideB.has_station(1)&&insideC.has_station(1)&&insideA.draw_map.includes(1)'));
    run("delete_station_event.call($('<div id=delete-0>')[0])");
    assert(run('insideB.loop_path.points.some(p=>!Number.isInteger(p)&&p.lat===40.75&&p.lng===-74)'));
    assert(run('insideA.loop_path&&insideB.loop_path&&!insideB.has_station(0)&&loop_is_closed(insideB)'));

    // Adding a route to a station outside its ring must not subdivide
    // OTHER services' shared edges, especially when they visit that
    // station elsewhere on the itinerary (e.g. an airport approach stem).
    load(run,{lines:[],stations:[],transfers:[]});
    run(`var existingA=find_line_by_name('A'),existingB=find_line_by_name('B'),existingC=find_line_by_name('C'),
        existingD=find_line_by_name('D'),existingE=find_line_by_name('E');
      [[40.75,-74],[40.76,-74],[40.76,-73.98],[40.75,-73.98],[40.78,-73.99],
       [40.79,-74],[40.79,-73.98],[40.74,-73.97],[40.73,-73.97]].forEach(function(p,i){
        N_stations.push(new Station(p[0],p[1],'Existing '+i,'Test'));
      });
      [0,1,2,3].forEach(id=>existingA.insert_station_at_pos(id,existingA.stations.length));
      [5,4,1,0,3,2].forEach(id=>existingB.insert_station_at_pos(id,existingB.stations.length));
      [6,4,1,0,3,2].forEach(id=>existingC.insert_station_at_pos(id,existingC.stations.length));
      [1,4,2].forEach(id=>existingD.insert_station_at_pos(id,existingD.stations.length));
      [7,8].forEach(id=>existingE.insert_station_at_pos(id,existingE.stations.length));
      set_loop_path(existingA,{direction:'forward',points:[0,1,2,3,0]});
      set_loop_path(existingB,{direction:'forward',points:[5,4,1,0,3,2,1,4,5]});
      set_loop_path(existingC,{direction:'forward',points:[6,4,1,0,3,2,1,4,6]});
      set_loop_path(existingD,{direction:'both',points:[1,4,2]});
      function existingPaths(){return JSON.stringify([existingA,existingB,existingC,existingD].map(l=>l.loop_path));}
      function existingOthers(){return JSON.stringify([existingB,existingC,existingD].map(l=>l.loop_path));}`);
    var existingBefore=run('existingPaths()'),existingOtherBefore=run('existingOthers()');
    run(`build_to_station_event.call($('<div id="build-4" class="line-'+existingA.id+'">')[0]);`);
    assert.equal(run('JSON.stringify(existingA.loop_path.points)'),'[0,1,4,2,3,0]');
    assert.equal(run('JSON.stringify(existingA.loop_path.service_edits)'),'[{"station":4,"kind":"detour"}]');
    assert.equal(run('existingOthers()'),existingOtherBefore);
    var existingSave=snapshot(run);
    load(run,existingSave);
    run("existingA=find_line_by_name('A');existingB=find_line_by_name('B');existingC=find_line_by_name('C');existingD=find_line_by_name('D');existingE=find_line_by_name('E');");
    assert.equal(run('JSON.stringify(existingA.loop_path.service_edits)'),'[{"station":4,"kind":"detour"}]');
    // D genuinely serves this same pair of edges; even so, the temporary
    // route-specific connection on A must be undone independently.
    run(`remove_line_from_station_event.call($('<div id="4:'+existingA.id+'">')[0]);`);
    assert.equal(run('existingPaths()'),existingBefore);
    assert(run('N_stations[4].active&&existingB.has_station(4)&&existingC.has_station(4)&&existingD.has_station(4)'));
    // A stop added to an already-authored pass-through visit changes
    // boarding only. Removing that service leaves the intentional visit.
    run(`set_loop_path(existingA,{direction:'forward',points:[0,1,2,7,3,0]});
      build_to_station_event.call($('<div id="build-7" class="line-'+existingA.id+'">')[0]);`);
    assert.equal(run('JSON.stringify(existingA.loop_path.service_edits)'),'[{"station":7,"kind":"pass_through"}]');
    run(`remove_line_from_station_event.call($('<div id="7:'+existingA.id+'">')[0]);`);
    assert(run('!existingA.has_station(7)&&existingA.draw_map.includes(7)&&existingE.has_station(7)'));
    // An older contaminated save has the extra detour in all three
    // shared paths; there is no reliable provenance in that save.
    // Explicit draft repair removes only matching visits, preserving the
    // correct stem visits and D's only genuine boarding visit at station 4.
    run(`set_loop_path(existingA,{direction:'forward',points:[0,1,4,2,3,0]});
      set_loop_path(existingB,{direction:'forward',points:[5,4,1,0,3,2,4,1,4,5]});
      set_loop_path(existingC,{direction:'forward',points:[6,4,1,0,3,2,4,1,4,6]});
      N_active_line=existingA;$('#loop-btn').trigger('click');$('#loop-points').val('2').trigger('change');`);
    var contaminated=run('existingPaths()');
    assert(run('!$("#loop-reconnect-shared").prop("disabled")'));
    run("$('#loop-reconnect-shared').trigger('click')");
    assert.equal(run('JSON.stringify(loop_editor.points)'),'[0,1,2,3,0]');
    assert.equal(run('existingPaths()'),contaminated);
    assert.match(run("$('#loop-status').text()"),/2 other service/);
    run("$('#loop-reload').trigger('click')");
    assert(run('loop_editor.points.includes(4)&&loop_editor.shared_repairs.length===0'));
    run("$('#loop-points').val('2').trigger('change');$('#loop-reconnect-shared').trigger('click');$('#loop-apply').trigger('click');$('#loop-close').trigger('click')");
    assert.equal(run('existingPaths()'),existingBefore);
    assert(run('trip_trace_service_route(existingA,true)===null && existingB.has_station(4) && existingC.has_station(4) && existingD.has_station(4)'));

    // Infill on saved follow, branch, chain and custom alignments must
    // keep the authored lock active. New physical stops subdivide shared
    // edges, while other services continue to pass through without boarding.
    load(run,{lines:[],stations:[],transfers:[]});
    run(`var infillDonor=add_custom_line('Infill donor','subway-line-long','#123456','#FFFFFF','commuter_rail'),
        infillMain=add_custom_line('Infill main','subway-line-long','#234567','#FFFFFF','commuter_rail'),
        infillChain=add_custom_line('Infill chain','subway-line-long','#345678','#FFFFFF','commuter_rail'),
        infillCustom=add_custom_line('Infill custom','subway-line-long','#456789','#FFFFFF','commuter_rail');
      make_connector(infillMain,'Branch');var infillBranch=find_line_by_name('Infill main-Branch');
      [[40.70,-74],[40.71,-74],[40.72,-74],[40.73,-74],[40.735,-73.99],[40.735,-74.01],[40.72,-73.95],[40.75,-73.95]].forEach(function(p,i){
        N_stations.push(new Station(p[0],p[1],'Alignment infill '+i,'Test'));
      });
      [0,1,2,3].forEach(id=>infillDonor.insert_station_at_pos(id,infillDonor.stations.length));
      [0,4].forEach(id=>infillMain.insert_station_at_pos(id,infillMain.stations.length));
      [0,5].forEach(id=>infillBranch.insert_station_at_pos(id,infillBranch.stations.length));
      [0,4].forEach(id=>infillChain.insert_station_at_pos(id,infillChain.stations.length));
      [6,7].forEach(id=>infillCustom.insert_station_at_pos(id,infillCustom.stations.length));
      sync_line_color_groups();redraw_all_lines();
      [infillMain,infillBranch].forEach(function(l){set_track_alignment(l,{from:0,to:l.stations[1],mode:'follow',
        reference_id:infillDonor.id,reference_name:infillDonor.name,reference_from:0,reference_to:3,entry_waypoints:[],exit_waypoints:[]});});
      set_track_alignment(infillChain,{from:0,to:4,mode:'chain',sections:[
        {reference_id:infillDonor.id,reference_name:infillDonor.name,reference_from:0,reference_to:2},
        {reference_id:infillDonor.id,reference_name:infillDonor.name,reference_from:2,reference_to:3}],connectors:[[],[],[]]});
      set_track_alignment(infillCustom,{from:6,to:7,mode:'custom',waypoints:[{lat:40.735,lng:-73.94}]});
      function infillState(){return JSON.stringify([infillDonor,infillMain,infillBranch,infillChain,infillCustom].map(l=>[l.draw_map,l.track_alignments,l.tracks.map(t=>[t.getPath(),t.options.offset])]))}`);
    assert(run('[infillMain,infillBranch,infillChain,infillCustom].every(l=>l.track_alignments.length===1&&l.track_alignment_status[0]===null)'));
    var initialInfill=run('infillState()');
    run(`testBuild(infillMain,40.715,-74);
      testBuild(infillBranch,40.718,-74);
      testBuild(infillChain,40.725,-74);
      testBuild(infillCustom,40.739,-73.94);`);
    assert.equal(run('JSON.stringify(infillDonor.draw_map)'),'[0,1,8,9,2,10,3]');
    assert.equal(run('JSON.stringify(infillMain.draw_map)'),'[0,1,8,9,2,10,3,4]');
    assert.equal(run('JSON.stringify(infillBranch.draw_map)'),'[0,1,8,9,2,10,3,5]');
    assert.equal(run('JSON.stringify(infillChain.draw_map)'),'[0,1,8,9,2,10,3,4]');
    assert(run('infillCustom.draw_map.includes(11)&&infillCustom.draw_map.includes("@track:40.735,-73.94")'));
    assert(run('[infillMain,infillBranch,infillChain,infillCustom].every(l=>l.track_alignment_status[0]===null)'));
    assert(run('infillMain.has_station(8)&&!infillDonor.has_station(8)&&!infillChain.has_station(8)&&!infillBranch.has_station(8)'));
    assert(run('N_stations[8].marker.options.fillColor==="black"'));
    var infillSave=snapshot(run),expandedInfill=run('infillState()');
    load(run,infillSave);
    run(`infillDonor=find_line_by_name('Infill donor');infillMain=find_line_by_name('Infill main');
      infillBranch=find_line_by_name('Infill main-Branch');infillChain=find_line_by_name('Infill chain');infillCustom=find_line_by_name('Infill custom');`);
    assert.equal(run('infillState()'),expandedInfill);
    assert.deepEqual(snapshot(run).lines,infillSave.lines);
    // When another aligned service begins serving an actual infill stop,
    // leaving the first service must keep that physical subdivision intact.
    run(`build_to_station_event.call($('<div id="build-8" class="line-'+infillBranch.id+'">')[0]);
      remove_line_from_station_event.call($('<div id="8:'+infillMain.id+'">')[0]);`);
    assert(run('infillBranch.has_station(8)&&!infillMain.has_station(8)&&infillDonor.draw_map.includes(8)&&infillMain.draw_map.includes(8)'));
    run(`[8,9,10,11].forEach(id=>delete_station_event.call($('<div id="delete-'+id+'">')[0]));`);
    assert.equal(run('infillState()'),initialInfill);
    assert(run('[infillMain,infillBranch,infillChain,infillCustom].every(l=>l.track_alignment_status[0]===null&&!l.alignment_infill.length)'));

    // E/F-style bypass: the express lock has non-served target anchors,
    // and a second express service explicitly follows it. Splitting the
    // original served-stop interval must not discard those anchors.
    load(run,{lines:[],stations:[],transfers:[]});
    run(`var bypassLocal=add_custom_line('Bypass local','subway-line-long','#123456','#FFFFFF','subway'),
        bypassE=add_custom_line('Bypass E','subway-line-long','#234567','#FFFFFF','subway'),
        bypassF=add_custom_line('Bypass F','subway-line-long','#234567','#FFFFFF','subway');
      [[40.70,-74],[40.71,-74],[40.72,-73.997],[40.73,-73.997],[40.74,-74],[40.75,-74]].forEach(function(p,i){
        N_stations.push(new Station(p[0],p[1],'Bypass anchor '+i,'None<br />None'));
      });
      [0,1,2,3,4,5].forEach(id=>bypassLocal.insert_station_at_pos(id,bypassLocal.stations.length));
      [bypassE,bypassF].forEach(l=>[0,5].forEach(id=>l.insert_station_at_pos(id,l.stations.length)));
      sync_line_color_groups();redraw_all_lines();
      var bypassError=set_track_alignment(bypassE,{from:4,to:1,mode:'custom',waypoints:[]});
      var bypassFollowError=set_track_alignment(bypassF,{from:5,to:0,mode:'follow',reference_id:bypassE.id,reference_name:bypassE.name});
      function bypassState(){return JSON.stringify([bypassLocal,bypassE,bypassF].map(l=>[l.stations,l.draw_map,l.track_alignments,l.track_alignment_status,l.tracks.map(t=>[t.getPath(),t.options.offset])]))}
      function refreshBypass(){bypassLocal=find_line_by_name('Bypass local');bypassE=find_line_by_name('Bypass E');bypassF=find_line_by_name('Bypass F');}`);
    assert.equal(run('bypassError'),null);
    assert.equal(run('bypassFollowError'),null);
    assert.equal(run('JSON.stringify(bypassE.draw_map)'),'[0,1,4,5]');
    assert.equal(run('JSON.stringify(bypassF.draw_map)'),'[0,1,4,5]');
    var bypassOriginal=snapshot(run),bypassBefore=run('bypassState()');
    for(var firstService of ['bypassE','bypassF']){
      var secondService=firstService==='bypassE'?'bypassF':'bypassE';
      load(run,bypassOriginal);run('refreshBypass()');
      run(`testBuild(${firstService},40.725,-74);`);
      assert(run(`${firstService}.has_station(6)&&!${secondService}.has_station(6)`));
      assert(run('[bypassE,bypassF].every(l=>JSON.stringify(l.draw_map)==="[0,1,6,4,5]"&&l.track_alignment_status[0]===null)'));
      assert.equal(run('JSON.stringify(bypassLocal.draw_map)'),'[0,1,2,3,4,5]');
      var bypassAdded=run('bypassState()'),bypassSave=snapshot(run);
      load(run,bypassSave);run('refreshBypass()');
      assert.equal(run('bypassState()'),bypassAdded);
      run(`build_to_station_event.call($('<div id="build-6" class="line-'+${secondService}.id+'">')[0]);
        remove_line_from_station_event.call($('<div id="6:'+${firstService}.id+'">')[0]);`);
      assert(run(`!${firstService}.has_station(6)&&${secondService}.has_station(6)`));
      assert(run('[bypassE,bypassF].every(l=>JSON.stringify(l.draw_map)==="[0,1,6,4,5]"&&l.track_alignment_status[0]===null)'));
      run(`remove_line_from_station_event.call($('<div id="6:'+${secondService}.id+'">')[0]);`);
      assert.equal(run('bypassState()'),bypassBefore);
      assert(run('!N_stations[6].active'));
    }

    // Network-wide maintenance: mixed healthy and stale locks, including
    // a route too short to appear in the normal alignment editor.
    load(run,bypassOriginal);run('refreshBypass()');
    run(`var maintenanceEmpty=add_custom_line('Maintenance empty','subway-line-long','#555555','#FFFFFF','subway');
      bypassE.track_alignments.push({from:0,to:9999,mode:'custom',waypoints:[]});
      bypassLocal.track_alignments.push({from:0,to:1,mode:'follow',reference_id:null,reference_name:'Retired donor'},
        {from:2,to:3,mode:'chain',sections:[{reference_id:null,reference_name:'Missing chain reference',reference_from:2,reference_to:3}],connectors:[[],[]]});
      maintenanceEmpty.track_alignments.push({from:0,to:1,mode:'custom',waypoints:[]});
      redraw_all_lines();`);
    const maintenanceSave=snapshot(run),maintenanceScore=score(run);
    assert.equal(run('track_alignment_stale_entries().length'),4);
    assert.match(run("$('#track-alignment-btn').text()"),/4 warnings/);
    run("N_active_line=bypassF;$('#track-alignment-btn').trigger('click')");
    assert(run("$('#alignment-maintenance').prop('open')"));
    assert.equal(run("$('#alignment-maintenance-list .alignment-remove-stale').length"),4);
    assert.equal(run("$('#alignment-maintenance-list .alignment-review-stale').length"),3,'Empty route can remove stale lock even without Review');
    assert.match(run("$('#alignment-maintenance-list').text()"),/Maintenance empty/);
    assert.match(run("$('#alignment-maintenance-list').text()"),/Reference route is unavailable/);
    assert.match(run("$('#alignment-maintenance-list').text()"),/An anchor is missing/);
    run(`$('#alignment-maintenance-list .alignment-saved-row').filter(function(){return $(this).text().includes('Retired donor')})
      .find('.alignment-review-stale').trigger('click');`);
    assert.equal(run("$('#alignment-line').val()"),String(run('bypassLocal.id')));
    assert.equal(run("$('#alignment-from').val()"),'0');
    assert.equal(run("$('#alignment-reference').val()"),'');
    assert(run("$('#alignment-apply').prop('disabled')"));
    // Individual removal leaves the healthy custom section on the same
    // service untouched and refreshes the global count and list.
    run(`$('#alignment-maintenance-list .alignment-saved-row').filter(function(){return $(this).text().includes('Deleted station #9999')})
      .find('.alignment-remove-stale').trigger('click');`);
    assert.equal(run('bypassE.track_alignments.length'),1);
    assert.equal(run('bypassE.track_alignment_status[0]'),null);
    assert.equal(run('track_alignment_stale_entries().length'),3);
    assert.match(run("$('#track-alignment-btn').text()"),/3 warnings/);
    assert.match(run("$('#alignment-maintenance-message').text()"),/Removed 1 stale section/);
    // The stale-only operation cannot delete a healthy lock, even if an
    // outdated caller still holds its object.
    assert.equal(run('remove_track_alignments([{line:bypassF,lock:bypassF.track_alignments[0]}],true)'),0);
    run("$('#alignment-remove-stale').trigger('click')");
    assert.equal(run('track_alignment_stale_entries().length'),3,'First click only requests confirmation');
    assert.match(run("$('#alignment-remove-stale').text()"),/Confirm removal \(3\)/);
    run("$('#alignment-cancel-stale').trigger('click')");
    assert.equal(run('track_alignment_stale_entries().length'),3);
    assert.equal(run('track_alignment_editor.stale_pending'),null);
    // Network changes invalidate a pending bulk action, so the next click
    // cannot remove a newly changed set without confirmation.
    run("$('#alignment-remove-stale').trigger('click');redraw_all_lines()");
    assert.equal(run('track_alignment_editor.stale_pending'),null);
    run("$('#alignment-remove-stale').trigger('click');$('#alignment-remove-stale').trigger('click')");
    assert.equal(run('track_alignment_stale_entries().length'),0);
    assert.equal(run("$('#track-alignment-btn').text()"),'Follow Existing Tracks');
    assert(run("$('#alignment-remove-stale').prop('disabled')"));
    assert.match(run("$('#alignment-maintenance-list').text()"),/No stale alignments/);
    assert.match(run("$('#alignment-maintenance-message').text()"),/Removed 3 stale sections/);
    assert.equal(run('bypassLocal.track_alignments.length+maintenanceEmpty.track_alignments.length'),0);
    assert.deepEqual(snapshot(run).stations,maintenanceSave.stations);
    assert.deepEqual(snapshot(run).transfers,maintenanceSave.transfers);
    assert.deepEqual(score(run),maintenanceScore);
    assert.equal(run('bypassState()'),bypassBefore,'Healthy locks and geometry remain exactly unchanged');
    const cleanedMaintenance=snapshot(run);
    load(run,cleanedMaintenance);run('refreshBypass()');
    assert.deepEqual(snapshot(run),cleanedMaintenance);
    assert.equal(run('track_alignment_stale_entries().length'),0);
    run("$('#track-alignment-btn').trigger('click')");
    assert(!run("$('#alignment-maintenance').prop('open')"),'Clean network starts with maintenance collapsed');
    assert(run("$('#alignment-remove-stale').prop('disabled')"));
    run("$('#alignment-close').trigger('click')");
    console.log('Network-wide stale alignment maintenance, review, single/bulk removal, cancellation, healthy-lock preservation and reload passed.');

    // One passenger complex, two physical corridors. A terminal in one
    // group must not continue through the unrelated platform group's tracks.
    load(run,{lines:[],stations:[],transfers:[]});
    run(`var cxA=add_custom_line('Complex A','subway-line-long','#123456','#FFFFFF','subway'),
        cxB=add_custom_line('Complex B','subway-line-long','#234567','#FFFFFF','subway'),
        cxC=add_custom_line('Complex C','subway-line-long','#345678','#FFFFFF','subway');
      [[40.70,-74],[40.71,-74],[40.71,-74.012],[40.71,-73.988]].forEach((p,i)=>
        N_stations.push(new Station(p[0],p[1],'Complex '+i,'None<br />None')));
      [0,1].forEach(id=>[cxA,cxB].forEach(l=>l.insert_station_at_pos(id,l.stations.length)));
      [2,1,3].forEach(id=>cxC.insert_station_at_pos(id,cxC.stations.length));
      sync_line_color_groups();redraw_all_lines();recalculate_all_ridership(RIDERSHIP_ADD);enter_game();`);
    const cxBefore=snapshot(run),cxScore=score(run);
    const cxSnapshot=source=>JSON.parse(run('JSON.stringify('+source+')'));
    assert.equal(run('drive3d_snapshot(cxA,false).terminalEnds.end'),false,'Legacy combined node has a through approach');
    assert.equal(run('station_complex_audit().find(r=>r.id===1).suggested.length'),2);
    const cxPassenger=cxSnapshot('find_trip_trace_route(0,3).map(e=>[e.from,e.to,e.line.id])');
    run('regenerate_popups();N_stations[1].marker.openPopup()');
    const cxPopupText=()=>run("$('<div>').html(N_stations[1].marker.getPopup().getContent()).text()");
    const cxPopupClean=()=>{
      assert.doesNotMatch(cxPopupText(),/Platforms:|saved groups|Level -1|Local <west>/,'Keep platform details out of the station sign');
      assert.equal(run("$('<div>').html(N_stations[1].marker.getPopup().getContent()).find('.station-complex-edit').text()"),'Edit');
    };
    cxPopupClean();
    // The popup mixes native buttons and legacy div actions. Load the real
    // stylesheet and popup markup together so UA defaults cannot return.
    const popupStyleDom=new JSDOM('<style>'+read('vendor/leaflet/leaflet.css')+'\n'+read('css/style.css')+
      '</style><div class="station-popup leaflet-popup"><div class="leaflet-popup-content-wrapper"><div class="leaflet-popup-content">'+
      run('N_stations[1].marker.getPopup().getContent()')+'</div></div></div>');
    try {
      const doc=popupStyleDom.window.document, style=el=>popupStyleDom.window.getComputedStyle(el);
      const groups=doc.querySelector('button.station-complex-edit'), transfer=doc.querySelector('.station-transfer');
      assert(groups&&transfer,'Multi-service station exposes both actions');
      const groupStyle=style(groups),transferStyle=style(transfer);
      for(const prop of ['color','backgroundColor','font','fontSize','fontFamily','fontWeight','lineHeight','borderTopWidth','borderRadius','padding','margin','cursor'])
        assert.equal(groupStyle[prop],transferStyle[prop],'Platform groups matches Transfer: '+prop);
      assert.equal(groupStyle.borderTopWidth,'0px','No native button border');
    } finally {popupStyleDom.window.close();}
    run("$('.leaflet-popup .station-complex-edit[data-station=1]').trigger('click')");
    assert(run("$('#station-complex-dialog').prop('open')"));
    assert.equal(run("$('#station-complex-station').val()"),'1');
    assert.equal(run("$('#station-complex-services select').length"),3);
    assert.equal(run("$('#station-complex-heading').text()"),'Edit: Complex 1');
    assert(run("$('#station-complex-navigation').prop('hidden')"),'Popup Edit omits the network-wide review controls');
    assert(run("$('#station-complex-switch-note').prop('hidden')"));
    assert.match(run("$('#station-complex-status').text()"),/Automatic layout.*Suggested groups only/);
    assert.deepEqual(snapshot(run),cxBefore,'Opening Edit is read-only');
    run("$('#station-complex-close').trigger('click');station_complex_open(1)");
    assert(!run("$('#station-complex-navigation').prop('hidden')"),'Network-wide tool keeps search and station picker');
    assert(!run("$('#station-complex-switch-note').prop('hidden')"));
    run("$('#station-complex-search').val('Nonexistent station').trigger('input')");
    assert(run("$('#station-complex-apply').prop('disabled')"));
    run("$('#station-complex-search').val('Complex 1').trigger('input')");
    assert.equal(run("$('#station-complex-services select').length"),3);
    run("handle_map_click({latlng:L.latLng(40.7,-74.03)})");
    assert.deepEqual(snapshot(run),cxBefore,'Editor modal must block map construction');
    run("$('#station-complex-close').trigger('click')");
    assert.deepEqual(snapshot(run),cxBefore,'Cancel must not write suggested groups');
    run(`station_complex_open(1);
      $('#station-complex-search').val('Complex').trigger('input');
      $('#station-complex-review').prop('checked',true).trigger('change');
      var cxGroup=station_complex_editor.groups.findIndex(g=>g.services.some(s=>s.id===cxA.id));
      var cxLevel=$('#station-complex-groups select').eq(cxGroup)[0];cxLevel.value='-1';cxLevel.dispatchEvent(new Event('change',{bubbles:true}));
      var cxNameInput=$('#station-complex-groups input').eq(cxGroup)[0];cxNameInput.value='Local <west> & express';cxNameInput.dispatchEvent(new Event('input',{bubbles:true}));
      $('#station-complex-apply').trigger('click');`);
    assert(run("$('#station-complex-dialog').prop('open')"),'Apply must keep the editor open');
    assert(run('station_complex_is_open()'));
    assert.equal(run("$('#station-complex-station').val()"),'1');
    assert.equal(run("$('#station-complex-search').val()"),'Complex');
    assert(run("$('#station-complex-review').prop('checked')"));
    assert.match(run("$('#station-complex-station option:selected').text()"),/configured/);
    assert.match(run("$('#station-complex-summary').text()"),/0 suggested.*1 configured/);
    assert.match(run("$('#station-complex-status').text()"),/Groups applied/);
    assert(!run("$('#station-complex-reset').prop('disabled')"));
    assert.equal(run('N_stations[1].platform_groups.length'),2);
    cxPopupClean();
    assert(run("station_complex_editor.groups.some(g=>g.name==='Local <west> & express'&&g.level===-1&&g.services.length===2)"),'Applied platform settings stay in the editor');
    assert.equal(run("$('#station-complex-groups west').length"),0,'Custom names are text, not HTML');
    assert(run('station_complex_topology().node(1,cxA.id)===station_complex_topology().node(1,cxB.id)'));
    assert(run('station_complex_topology().node(1,cxA.id)!==station_complex_topology().node(1,cxC.id)'));
    const cxAForward=cxSnapshot('drive3d_snapshot(cxA,false)'),cxAReverse=cxSnapshot('drive3d_snapshot(cxA,true)'),cxCForward=cxSnapshot('drive3d_snapshot(cxC,false)');
    assert(cxAForward.terminalEnds.end&&cxAReverse.terminalEnds.start);
    assert.equal(cxAForward.stops.at(-1).id,1);
    assert.notEqual(cxAForward.stops.at(-1).node,1);
    assert.equal(cxAForward.stops.at(-1).level,-1);
    assert.notEqual(cxAForward.stops.at(-1).node,cxCForward.stops[1].node);
    assert(cxAForward.network.edges.every(e=>!e.services.flat().includes(cxCForward.service.id)));
    const cxModel=require('../drive3d/route.js'),cxRoute=cxModel.build(cxAForward);
    assert(cxRoute.terminalEnds.end&&cxRoute.useNetwork);
    assert.equal(cxModel.elevation(cxRoute,cxRoute.total),cxRoute.autoGrade.at(-1)-7);
    assert.equal(cxModel.elevation(cxRoute,0),cxRoute.autoGrade[0]);
    assert.deepEqual(cxSnapshot('find_trip_trace_route(0,3).map(e=>[e.from,e.to,e.line.id])'),cxPassenger);
    assert.deepEqual(score(run),cxScore);
    const cxFirstApplied=snapshot(run);
    // Editing an already applied group is still a detached draft.
    run(`var cxName=$('#station-complex-groups input')[0];cxName.value='Unapplied rename';cxName.dispatchEvent(new Event('input',{bubbles:true}));`);
    assert.deepEqual(snapshot(run),cxFirstApplied,'Editing after Apply must not change saved groups');
    cxPopupClean();
    run(`$('#station-complex-review').prop('checked',false).trigger('change');
      $('#station-complex-station').val('0').trigger('change');
      $('#station-complex-apply').trigger('click');`);
    assert(run("$('#station-complex-dialog').prop('open')"),'Apply consecutively without reopening');
    assert.equal(run("$('#station-complex-station').val()"),'0');
    assert.equal(run('N_stations[0].platform_groups.length'),1);
    assert.deepEqual(snapshot(run).stations[1],cxFirstApplied.stations[1],'Switching stations discards only unapplied draft changes');
    assert.match(run("$('#station-complex-summary').text()"),/2 configured/);
    run("$('#station-complex-close').trigger('click')");
    assert(!run('station_complex_is_open()'));
    assert(!run("$('#station-complex-dialog').prop('open')"));
    const cxSaved=snapshot(run);
    assert.deepEqual(cxSaved.lines,cxBefore.lines);assert.deepEqual(cxSaved.transfers,cxBefore.transfers);
    load(run,cxSaved);
    assert.deepEqual(snapshot(run),cxSaved);
    run("cxA=find_line_by_name('Complex A');cxB=find_line_by_name('Complex B');cxC=find_line_by_name('Complex C')");
    assert.equal(run('drive3d_snapshot(cxA,false).terminalEnds.end'),true);
    cxPopupClean();
    run("N_stations[1].marker.openPopup();$('.leaflet-popup .station-complex-edit[data-station=1]').trigger('click')");
    assert(run("$('#station-complex-dialog').prop('open')"));
    assert.equal(run("$('#station-complex-station').val()"),'1');
    assert(run("station_complex_editor.groups.some(g=>g.name==='Local <west> & express'&&g.level===-1)"),'Editor loads the applied groups');
    assert(run("$('#station-complex-navigation').prop('hidden')"));
    assert.match(run("$('#station-complex-status').text()"),/Saved groups loaded/);
    run("$('#station-complex-apply').trigger('click')");
    assert(run("$('#station-complex-dialog').prop('open')"),'Station Edit also stays open on Apply');
    assert.equal(run("$('#station-complex-status').text()"),'Groups applied. Continue editing or close.');
    assert.deepEqual(snapshot(run),cxSaved,'Applying unchanged settings preserves the save');
    run("$('#station-complex-close').trigger('click')");
    // A new unassigned through service stays independent in the editor.
    // A station with one stopping and one passing service still offers Edit.
    run(`var popupTestService={id:N_lines.length,name:'Pass-only test',category:'subway',draw_map:[0,2,1,3],stations:[0,3]};
      N_lines.push(popupTestService);N_stations[1].generate_popup();N_stations[2].generate_popup();`);
    try {
      cxPopupClean();
      assert.equal(run("$('<div>').html(N_stations[2].marker.getPopup().getContent()).find('.station-complex-edit').text()"),'Edit');
      run("N_stations[1].marker.openPopup();$('.leaflet-popup .station-complex-edit[data-station=1]').trigger('click')");
      assert.match(run("$('#station-complex-services').text()"),/Pass-only test \(passes through\)/);
      assert(run("station_complex_editor.groups.some(g=>g.name==='Pass-only test'&&g.level===0&&g.services.length===1)"));
    } finally {
      run("station_complex_close();N_lines.pop();N_stations[1].generate_popup();N_stations[2].generate_popup()");
    }
    assert.deepEqual(snapshot(run),cxSaved,'Opening unassigned service settings does not save anything');
    // Invalid or duplicated assignments are rejected before replacing a network.
    const cxInvalid=JSON.parse(JSON.stringify(cxSaved));cxInvalid.stations[1].platform_groups[1].services.push(cxInvalid.stations[1].platform_groups[0].services[0]);
    assert.throws(()=>load(run,cxInvalid),/Invalid station/);
    assert.deepEqual(snapshot(run),cxSaved);
    // Apply must use the visible fields, even when no native input/change
    // event fired. Adding another group must not reset those pending edits.
    run(`station_complex_open(1,true);
      var cxAGroup=station_complex_editor.groups.findIndex(g=>g.services.some(s=>s.id===cxA.id));
      var cxCGroup=station_complex_editor.groups.findIndex(g=>g.services.some(s=>s.id===cxC.id));
      $('#station-complex-groups input').eq(cxAGroup).val('Current platform A');
      $('#station-complex-groups select').eq(cxAGroup).val('-2').trigger('change');
      $('#station-complex-groups input').eq(cxCGroup).val('Current platform B').trigger('input');
      $('#station-complex-groups select').eq(cxCGroup).val('1');
      $('#station-complex-services select[aria-label="Complex B platform group"]').val(String(cxCGroup));
      $('#station-complex-add').trigger('click');`);
    assert.equal(run("$('#station-complex-groups input').eq(cxAGroup).val()"),'Current platform A');
    assert.equal(run("$('#station-complex-groups select').eq(cxAGroup).val()"),'-2');
    assert.equal(run("$('#station-complex-groups input').eq(cxCGroup).val()"),'Current platform B');
    assert.equal(run("$('#station-complex-groups select').eq(cxCGroup).val()"),'1');
    assert.equal(run(`$('#station-complex-services select[aria-label="Complex B platform group"]').val()`),run('String(cxCGroup)'));
    assert.equal(run("$('#station-complex-groups input').length"),3);
    assert.deepEqual(snapshot(run),cxSaved,'Adding a group is still an unapplied edit');
    // A malformed selection must not be silently saved as group zero.
    run(`$('#station-complex-services select[aria-label="Complex B platform group"]').val(null);
      $('#station-complex-apply').trigger('click');`);
    assert.match(run("$('#station-complex-status').text()"),/Choose a valid/);
    assert.deepEqual(snapshot(run),cxSaved,'Invalid selections leave applied settings untouched');
    // Fill the added group and change another visible field immediately before
    // Apply, without dispatching any events.
    run(`$('#station-complex-groups input').eq(cxAGroup).val('Current platform A west');
      $('#station-complex-groups input').eq(2).val('Current platform C');
      $('#station-complex-groups select').eq(2).val('2');
      $('#station-complex-services select[aria-label="Complex B platform group"]').val('2');
      $('#station-complex-apply').trigger('click');`);
    const cxEdited=snapshot(run);
    const cxExpected=[
      {name:'Current platform A west',level:-2,services:['Complex A']},
      {name:'Current platform B',level:1,services:['Complex C']},
      {name:'Current platform C',level:2,services:['Complex B']}
    ];
    const cxVisible=()=>cxSnapshot(`Array.from(document.querySelectorAll('#station-complex-groups .complex-group'),(row,i)=>({
      name:row.querySelector('input').value,level:Number(row.querySelector('select').value),
      services:Array.from(document.querySelectorAll('#station-complex-services select')).filter(s=>s.value===String(i)).map(s=>s.previousElementSibling.textContent)
    })).sort((a,b)=>a.name.localeCompare(b.name))`);
    const cxCheckCurrent=()=>{
      assert.deepEqual(cxVisible(),cxExpected,'The visible fields reflect the actual applied settings');
      assert.deepEqual(snapshot(run).stations[1].platform_groups.map(g=>({name:g.name,level:g.level,services:g.services.map(s=>s.name)})).sort((a,b)=>a.name.localeCompare(b.name)),cxExpected);
    };
    cxCheckCurrent();
    assert(run("$('#station-complex-dialog').prop('open')"));
    run("$('#station-complex-groups input').eq(0).val('Not applied');$('#station-complex-close').trigger('click');N_stations[1].marker.openPopup();$('.leaflet-popup .station-complex-edit[data-station=1]').trigger('click')");
    cxCheckCurrent();
    assert.match(run("$('#station-complex-status').text()"),/Saved groups loaded/);
    run("$('#station-complex-apply').trigger('click');station_complex_close();station_complex_open(0);$('#station-complex-station').val('1').trigger('change')");
    cxCheckCurrent();
    run("station_complex_close()");
    assert.deepEqual(snapshot(run),cxEdited,'Unchanged reapply and station navigation preserve saved settings');
    load(run,cxEdited);
    run("cxA=find_line_by_name('Complex A');cxB=find_line_by_name('Complex B');cxC=find_line_by_name('Complex C');station_complex_open(1,true)");
    cxCheckCurrent();
    run("station_complex_close()");
    assert.deepEqual(snapshot(run),cxEdited,'Platform edits survive saving and reloading the game');
    run(`station_complex_open(1,true);
      var layoutFor=l=>station_complex_editor.groups.findIndex(g=>g.services.some(s=>s.id===l.id));
      $('#station-complex-layouts select').eq(layoutFor(cxA)).val('single');
      $('#station-complex-layouts select').eq(layoutFor(cxB)).val('double');
      $('#station-complex-layouts select').eq(layoutFor(cxC)).val('through');
      $('#station-complex-apply').trigger('click');`);
    assert.match(run("$('#station-complex-status').text()"),/Groups applied/);
    assert(run("$('#station-complex-dialog').prop('open')"));
    const cxLayouts=snapshot(run);
    assert.equal(cxLayouts.stations[1].platform_groups.find(g=>g.services[0].name==='Complex A').terminalLayout,'single');
    assert(run("drive3d_snapshot(cxA,false).network.complexNodes.some(r=>r[3]==='single')"));
    assert(run("drive3d_snapshot(cxB,false).network.complexNodes.some(r=>r[3]==='double')"));
    run("$('#station-complex-layouts select').eq(layoutFor(cxC)).val('single');$('#station-complex-apply').trigger('click')");
    assert.match(run("$('#station-complex-status').text()"),/cannot block a continuing route/);
    assert.deepEqual(snapshot(run),cxLayouts);
    run('station_complex_close()');load(run,cxLayouts);
    run("cxA=find_line_by_name('Complex A');cxB=find_line_by_name('Complex B');cxC=find_line_by_name('Complex C');station_complex_open(1,true)");
    assert.equal(run("$('#station-complex-layouts select').eq(layoutFor(cxA)).val()"),'single');
    assert.equal(run("$('#station-complex-layouts select').eq(layoutFor(cxB)).val()"),'double');
    assert.equal(run("$('#station-complex-layouts select').eq(layoutFor(cxC)).val()"),'through');
    // New physical design controls use independent fields and survive
    // Apply, save/reload, and cancellation without changing service IDs.
    run(`var designField=(key)=>$('#station-complex-designs .complex-design').eq(layoutFor(cxB)).find('[data-design-key="'+key+'"]');
      designField('platform').val('island');designField('tracks').val('2');
      designField('labels').val('7, 8');designField('bearing').val('0');
      designField('offset').val('14');designField('length').val('120');
      $('#station-complex-apply').trigger('click')`);
    const cxDesign=snapshot(run),savedDesign=cxDesign.stations[1].platform_groups.find(g=>g.services[0].name==='Complex B').design;
    assert.deepEqual(savedDesign,{platform:'island',tracks:2,labels:['7','8'],bearing:0,offset:14,length:120});
    assert.equal(run("designField('labels').val()"),'7, 8');
    assert(run("drive3d_snapshot(cxB,false).network.complexNodes.some(r=>r[4]?.labels.join(',')==='7,8')"));
    run("designField('labels').val('7, 7');$('#station-complex-apply').trigger('click')");
    assert.deepEqual(snapshot(run),cxDesign,'Duplicate track labels are refused');
    run("station_complex_close()");load(run,cxDesign);
    run("cxA=find_line_by_name('Complex A');cxB=find_line_by_name('Complex B');cxC=find_line_by_name('Complex C');station_complex_open(1,true)");
    assert.equal(run("designField('labels').val()"),'7, 8');
    assert.equal(run("designField('offset').val()"),'14');
    assert.equal(run("designField('height').val()"),'auto','Old platform designs load with automatic height');
    run("designField('height').val('low');$('#station-complex-apply').trigger('click')");
    const lowSaved=snapshot(run);
    assert.deepEqual(lowSaved.stations[1].platform_groups.find(g=>g.services[0].name==='Complex B').design,{...savedDesign,height:'low'});
    assert(run("drive3d_snapshot(cxB,false).stops.some(st=>st.id===1&&st.platformHeight==='low')"),'Height is exported even without network rendering');
    assert(run("drive3d_snapshot(cxB,true).network.complexNodes.some(r=>r[4]?.height==='low')"));
    assert.deepEqual(lowSaved.lines,cxDesign.lines);
    run('station_complex_close()');load(run,lowSaved);
    run("cxA=find_line_by_name('Complex A');cxB=find_line_by_name('Complex B');cxC=find_line_by_name('Complex C');station_complex_open(1,true)");
    assert.equal(run("designField('height').val()"),'low');
    run("designField('height').val('high');station_complex_close()");
    assert.deepEqual(snapshot(run),lowSaved,'Unapplied height edit is discarded');
    run("station_complex_open(1,true);designField('height').val('high');$('#station-complex-apply').trigger('click')");
    assert.equal(snapshot(run).stations[1].platform_groups.find(g=>g.services[0].name==='Complex B').design.height,'high');
    run("designField('height').val('auto');$('#station-complex-apply').trigger('click')");
    assert.deepEqual(snapshot(run),cxDesign,'Automatic restores the old design shape, without a redundant height field');
    assert.equal(run("designField('environment').val()"),'auto');
    for(const environment of ['overground','underground','elevated','street','open_cut']){
        run("designField('environment').val('"+environment+"');$('#station-complex-apply').trigger('click')");
        assert.equal(snapshot(run).stations[1].platform_groups.find(g=>g.services[0].name==='Complex B').design.environment,environment);
        assert(run("drive3d_snapshot(cxB,false).stops.some(st=>st.id===1&&st.environment==='"+environment+"')"));
    }
    const envSaved=snapshot(run);
    run('station_complex_close()');load(run,envSaved);
    run("cxA=find_line_by_name('Complex A');cxB=find_line_by_name('Complex B');cxC=find_line_by_name('Complex C');station_complex_open(1,true)");
    assert.equal(run("designField('environment').val()"),'open_cut');
    run("designField('environment').val('auto');$('#station-complex-apply').trigger('click')");
    assert.deepEqual(snapshot(run),cxDesign);
    run("$('#station-complex-layouts select').eq(layoutFor(cxB)).val('triple');designField('tracks').val('3');designField('labels').val('7, 8, 9');$('#station-complex-apply').trigger('click')");
    assert.equal(snapshot(run).stations[1].platform_groups.find(g=>g.services[0].name==='Complex B').terminalLayout,'triple');
    assert(run("drive3d_snapshot(cxB,false).network.complexNodes.some(r=>r[3]==='triple'&&r[4]?.tracks===3)"));
    run('station_complex_close()');load(run,cxDesign);
    run("cxA=find_line_by_name('Complex A');cxB=find_line_by_name('Complex B');cxC=find_line_by_name('Complex C');station_complex_open(1,true)");

    // A deliberately mixed physical station reserves its own terminating
    // tracks without changing the passenger topology or the service stops.
    run(`var cg=layoutFor(cxC);
      $('#station-complex-services select').val(String(cg));
      $('#station-complex-layouts select').eq(cg).val('mixed');
      var mixedField=key=>$('#station-complex-designs .complex-design').eq(cg).find('[data-design-key="'+key+'"]');
      mixedField('tracks').val('4');mixedField('terminalPosition').val('outer');mixedField('terminalContinuation').val('merge');
      $('#station-complex-apply').trigger('click')`);
    assert.match(run("$('#station-complex-status').text()"),/Groups applied/);
    const cmixed=snapshot(run),mixedGroup=cmixed.stations[1].platform_groups[0];
    assert.equal(cmixed.stations[1].platform_groups.length,1);
    assert.equal(mixedGroup.terminalLayout,'mixed');
    assert.equal(mixedGroup.design.terminalPosition,'outer');
    assert.equal(mixedGroup.design.terminalContinuation,'merge');
    assert.equal(mixedGroup.design.tracks,4);
    assert.deepEqual(cmixed.lines,cxDesign.lines,'Physical design does not edit passenger routes');
    const mixedExport=cxSnapshot('drive3d_snapshot(cxA,false)');
    assert.equal(mixedExport.terminalEnds.end,false,'Mixed terminal must not place buffers across the through tracks');
    assert(mixedExport.service.returns);
    const role=mixedExport.network.mixedTerminals[0];
    assert.deepEqual(role[1].slice().sort((a,b)=>a-b),[run('cxA.id'),run('cxB.id')].sort((a,b)=>a-b));
    assert.deepEqual(role[2],[run('cxC.id')]);
    run('station_complex_close()');load(run,cmixed);
    run("cxA=find_line_by_name('Complex A');cxB=find_line_by_name('Complex B');cxC=find_line_by_name('Complex C');station_complex_open(1,true)");
    assert.equal(run("$('#station-complex-designs [data-design-key=terminalPosition]').val()"),'outer');
    assert.equal(run("$('#station-complex-designs [data-design-key=terminalContinuation]').val()"),'merge');
    run("$('#station-complex-designs [data-design-key=tracks]').val('2');$('#station-complex-apply').trigger('click')");
    assert.match(run("$('#station-complex-status').text()"),/needs three or four physical tracks/);
    assert.deepEqual(snapshot(run),cmixed);
    // Advanced assignment operates in the real editor and survives round trips.
    run('station_complex_close()');load(run,cxDesign);
    run("cxA=find_line_by_name('Complex A');cxB=find_line_by_name('Complex B');cxC=find_line_by_name('Complex C');station_complex_open(1,true)");
    run(`var ag=layoutFor(cxC);
      $('#station-complex-services select').val(String(ag)).trigger('change');
      $('#station-complex-layouts select').eq(ag).val('advanced').trigger('change');
      var advancedField=key=>$('#station-complex-designs .complex-design').eq(ag).find('[data-design-key="'+key+'"]');
      advancedField('tracks').val('6').trigger('change');advancedField('bearing').val('90');
      var setAssignment=(l,f,r)=>{$('[data-advanced-service="'+l.id+'"] select').eq(0).val(String(f));$('[data-advanced-service="'+l.id+'"] select').eq(1).val(String(r))};
      setAssignment(cxA,1,1);setAssignment(cxB,6,6);setAssignment(cxC,3,4);
      $('#station-complex-designs .complex-design').eq(ag).find('[data-track-gap]').prop('checked',false);
      for(const j of [1,3,5])$('#station-complex-designs .complex-design').eq(ag).find('[data-track-gap="'+j+'"]').prop('checked',true);
      $('#station-complex-apply').trigger('click')`);
    assert.match(run("$('#station-complex-status').text()"),/Groups applied/);
    const advancedSaved=snapshot(run),advancedGroup=advancedSaved.stations[1].platform_groups[0];
    assert.equal(advancedGroup.terminalLayout,'advanced');
    assert.equal(advancedGroup.design.tracks,6);
    assert.deepEqual(advancedGroup.design.advanced.gaps,[1,3,5]);
    assert.deepEqual(advancedGroup.services.find(s=>s.name==='Complex A').tracks,[1,1]);
    assert.deepEqual(advancedGroup.services.find(s=>s.name==='Complex C').tracks,[3,4]);
    assert.deepEqual(advancedSaved.lines,cxDesign.lines);
    const advancedExport=cxSnapshot('drive3d_snapshot(cxC,false)');
    assert(advancedExport.network.advancedNodes.some(n=>n[1].some(a=>a[0]===run('cxC.id')&&a[1]===3&&a[2]===4)));
    assert(advancedExport.network.edges.some(e=>e.advancedSlots));
    run('station_complex_close()');load(run,advancedSaved);
    run("cxA=find_line_by_name('Complex A');cxB=find_line_by_name('Complex B');cxC=find_line_by_name('Complex C');station_complex_open(1,true)");
    assert.equal(run("$('[data-advanced-service='+cxC.id+'] select').eq(1).val()"),'4');
    run("setAssignment(cxA,1,2);$('#station-complex-apply').trigger('click')");
    assert.match(run("$('#station-complex-status').text()"),/same berth/);
    assert.deepEqual(snapshot(run),advancedSaved);
    run('station_complex_close()');load(run,cxDesign);
    run("cxA=find_line_by_name('Complex A');cxB=find_line_by_name('Complex B');cxC=find_line_by_name('Complex C');station_complex_open(1,true)");
    assert(!run("station_design_valid({...N_stations[1].platform_groups.find(g=>g.services.some(s=>s.id===cxB.id)).design,height:'invalid'})"));
    run("designField('offset').val('15');station_complex_close()");
    assert.deepEqual(snapshot(run),cxDesign,'Unapplied station geometry remains a draft');
    run("station_complex_close();station_complex_open(2,true)");
    assert(run("$('#station-complex-dialog').prop('open')"));
    assert.equal(run("$('#station-complex-layouts select').length"),1);
    run('station_complex_close()');load(run,cxEdited);
    run("cxA=find_line_by_name('Complex A');cxB=find_line_by_name('Complex B');cxC=find_line_by_name('Complex C')");
    run("delete_line(cxB)");
    assert(run('N_stations[1].platform_groups.every(g=>g.services.every(s=>s.name!=="Complex B"))'));
    run("station_complex_open(1); $('#station-complex-reset').trigger('click')");
    assert.equal(run('N_stations[1].platform_groups'),undefined);
    cxPopupClean();
    run("N_stations[1].marker.openPopup();$('.leaflet-popup .station-complex-edit[data-station=1]').trigger('click')");
    assert.match(run("$('#station-complex-status').text()"),/Automatic layout/);
    run("$('#station-complex-close').trigger('click')");
    assert.equal(run('drive3d_snapshot(cxA,false).terminalEnds.end'),false);
    console.log('Station complex audit, consecutive applies, editor cancellation, separate physical nodes, shared tracks, terminal ends, grade, passenger transfers, slot deletion and save/reload passed.');

    require('./test-shape-approach')(run,snapshot,load);
    require('./test-terrain-editor')(run,snapshot,load);
    require('./test-shared-running-tracks')(run,snapshot,load);
    console.log('Loop itineraries, shared tracks, express stops, one-way routing, playback, edits, curve geometry and save/reload passed.');
    assertNoInactiveLinks(run);
    require('./test-stability')(run, snapshot, load);
    assertNoInactiveLinks(run);
    assert.deepEqual(errors, [], 'Unexpected runtime errors');
    console.log('All startup, scoring, save/load, trip trace, station/transfer, custom line and connector regression tests passed.');
  } finally {
    dom.window.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
