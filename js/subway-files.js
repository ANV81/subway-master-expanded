function report_load_error(message) {
    game_loading = false;
    set_game_controls_enabled(startup_ready);
    set_startup_status(message);
    if (!$('#starter').is(':visible')) window.alert(message);
}

function finish_game_load(data) {
    try {
        load_game_json(data);
        enter_game();
        game_loading = false;
        set_game_controls_enabled(true);
    } catch (err) {
        report_load_error("Unable to load game: " + err.message);
    }
}

function handle_files(files) {
    if (!can_start_game() || !files.length) return;
    game_loading = true;
    set_game_controls_enabled(false);
    var reader = new FileReader();
    reader.onload = function(e) {
        try { finish_game_load(JSON.parse(e.target.result)); }
        catch (err) { report_load_error("Invalid save file: " + err.message); }
    };
    reader.onerror = function() { report_load_error("Could not read save file."); };
    reader.readAsText(files[0]);
    $('#fileElem').val('');
}

function handle_server_file(file) {
    if (!can_start_game()) return;
    game_loading = true;
    set_game_controls_enabled(false);
    set_startup_status("Loading starting map…");
    $.getJSON(file).done(finish_game_load).fail(function() {
        report_load_error("Could not load the starting map. Check the local server and try again.");
    });
}

function valid_saved_bullet(l) {
    if (typeof l.html !== 'string' || l.html.includes('<') || typeof l.css !== 'string') return false;
    var allowed = /^(?:subway-line(?:-long|-diamond)?|subway-(?:blue|green|orange|red|light-yellow|yellow|gray|brown|purple|turquoise|light-green|silver|black|maroon))$/;
    var classes = l.css.trim().split(/\s+/);
    return classes.every(function (name) { return allowed.test(name); }) &&
        classes.some(function (name) { return name === 'subway-line' || name === 'subway-line-long'; });
}

// Check IDs and data shape before changing the active map. Line membership is
// rebuilt from line station lists to support older saves with stale memberships.
function validate_save_shape(data) {
    if (!data || !Array.isArray(data.lines) || !Array.isArray(data.stations) || !Array.isArray(data.transfers)) {
        throw new Error("Expected lines, stations and transfers arrays.");
    }
    data.stations.forEach(function (s, id) {
        if (!s || s.id !== id || !valid_alignment_coordinate(s) ||
            typeof s.name !== 'string' || typeof s.info !== 'string' || typeof s.active !== 'boolean' ||
            (s.platform_groups !== undefined && !station_complex_valid(s.platform_groups))) {
            throw new Error("Invalid station " + id);
        }
    });
    data.lines.forEach(function (l, id) {
        if (!l || l.id !== id || typeof l.name !== 'string' || !valid_saved_bullet(l) ||
            typeof l.color_bg !== 'string' || typeof l.color_text !== 'string' ||
            !is_css_color(l.color_bg) || !is_css_color(l.color_text) ||
            !Array.isArray(l.stations) || !l.stations.every(function (sid) { return Number.isInteger(sid) && data.stations[sid]; }) ||
            (l.loop_path !== undefined && (!loop_valid_shape(l.loop_path,data.stations) || loop_validate(l,l.loop_path,data.stations))) ||
            (l.alignment_infill !== undefined && (!Array.isArray(l.alignment_infill) ||
                new Set(l.alignment_infill).size!==l.alignment_infill.length ||
                !l.alignment_infill.every(function(sid){return Number.isInteger(sid)&&l.stations.includes(sid)&&data.stations[sid].active;}))) ||
            (l.terrain_transitions !== undefined && !BNSDriveTerrain.validList(l.terrain_transitions,data.stations)) ||
            (l.track_alignments !== undefined && (!Array.isArray(l.track_alignments) || !l.track_alignments.every(valid_track_alignment)))) {
            throw new Error("Invalid line " + id);
        }
    });
    data.transfers.forEach(function (t) {
        if (!t || !/^\d+$/.test(String(t.s)) || !/^\d+$/.test(String(t.e)) || !data.stations[Number(t.s)] || !data.stations[Number(t.e)]) {
            throw new Error("Invalid transfer endpoint.");
        }
    });
}

// Legacy saves contain an entry for every retired built-in, even if unused.
// Keep used routes (or a previously restored route, or a parent needed by a
// saved connector) as custom routes; never recreate empty historical defaults.
function should_restore_retired_route(data, d) {
    if (d.name === 'N/A') return false;
    if (d.restored_retired_builtin === true || d.stations.some(function(sid) { return data.stations[sid].active; })) return true;
    return data.lines.some(function(other) {
        if (other.id === d.id || other.name === 'N/A' || !is_custom_route_slot(other.id)) return false;
        if (other.connector_parent === d.name) return true;
        return other.id >= CONNECTOR_FIRST_ID && other.id <= CONNECTOR_LAST_ID &&
            other.name.indexOf(d.name + '-') === 0;
    });
}

function load_game_json(data) {
    if (!startup_ready) throw new Error("Game data is not ready.");
    validate_save_shape(data);
    initialize_game_state();
    $("#custom-lines").empty().hide();
    $("#custom-connector-group").empty();

    data.lines.forEach(function(d) {
        var retired = RETIRED_BUILTIN_ROUTES[d.id];
        if (retired && !should_restore_retired_route(data, d)) return;
        var line = N_lines[d.id];
        if (!line) {
            line = new Line(d.name, d.html, d.css, d.color_bg, d.color_text);
            N_lines.push(line);
        } else if (line.name === 'N/A') {
            line.name = d.name;
            line.html = d.html;
            line.css = d.css;
            line.color_bg = d.color_bg;
            line.color_text = d.color_text;
        }
        if (retired) {
            // A legacy built-in without category metadata retains its old type.
            line.category = retired.category;
            if (!d.restored_retired_builtin && !d.appearance_customized && retired.css) line.css = retired.css;
            if (retired.parent) {
                line.branch = true;
                line.is_connector = true;
                line.connector_parent = retired.parent;
            }
        }
        // Older saved maps have historical palettes. Only an explicit edit
        // marker opts built-in lines into restoring edited appearance.
        if (d.id < CONNECTOR_FIRST_ID && d.appearance_customized === true && line.name === d.name) {
            line.html = d.html;
            line.css = is_diamond_bullet(d.css) ? EXPRESS_BULLET_CLASS :
                /(?:^|\s)subway-line-long(?:\s|$)/.test(d.css) ? 'subway-line-long' : 'subway-line';
            line.color_bg = d.color_bg;
            line.color_text = d.color_text;
            line.appearance_customized = true;
        }
        // Explicit saved categories win; built-in default values are authored
        // in initialize_game_state. Untyped custom lines remain unassigned.
        if (valid_route_category(d.category)) line.category = d.category;
        // Unknown future fleet IDs safely restore the classic train.
        if (BNSDriveFleet.valid(d.drive_fleet)) line.drive_fleet=d.drive_fleet;
        else delete line.drive_fleet;
        line.terrain_transitions = (d.terrain_transitions||[]).map(t=>({...t}));
        line.stations = d.stations.filter(function(sid, index, ids) {
            return data.stations[sid].active && ids.indexOf(sid) === index;
        });
        line.draw_map = [];
        line.loop_path = d.loop_path ? loop_copy(d.loop_path) : null;
        line.track_alignments = d.track_alignments ? JSON.parse(JSON.stringify(d.track_alignments)) : [];
        line.alignment_infill = d.alignment_infill ? d.alignment_infill.slice() : [];
        alignment_remember_anchor_order(line,d.draw_map);
        if (d.is_connector) {
            line.branch = true;
            line.is_connector = true;
            line.connector_parent = d.connector_parent;
        }
    });

    // All custom lines must exist before resolving connector parents.
    for (var i = 0; i < N_lines.length; i++) {
        var line = N_lines[i];
        if (!is_user_added_line(line)) continue;
        if (is_created_connector(line)) {
            var parent = mark_as_connector(line);
            if (parent) {
                line.html = parent.html;
                line.css = parent.css;
                line.color_bg = parent.color_bg;
                line.color_text = parent.color_text;
            }
        } else {
            var group = N_line_groups.find(function(g) { return g.name === line.color_bg; });
            if (group) group.add_line(line.id);
            else N_line_groups.push(new LineGroup(line.color_bg, [line.id]));
            add_custom_line_selector(line.html, line.css, line.color_bg, line.color_text, line);
        }
    }
    N_lines.forEach(function(line) {
        if (!is_connector(line)) return;
        var parent = find_connector_parent(line);
        if (parent) add_connector_to_group(line, parent);
    });

    sync_connector_appearances();
    sync_route_categories();
    sync_line_color_groups();

    data.stations.forEach(function(d) {
        var station = new Station(d.lat, d.lng, d.name, d.info);
        station.active = d.active;
        if (d.platform_groups?.length) station.platform_groups = d.platform_groups.map(station_complex_copy_group);
        var info = d.info.split("<br />");
        station.borough = info[0] || "None";
        station.neighborhood = info[1] || "None";
        N_stations[station.id] = station;
        if (!station.active) station_layer.removeLayer(station.marker);
    });
    N_lines.forEach(function(line) {
        line.stations.forEach(function(sid) { N_stations[sid].lines.push(line.id); });
    });
    loop_repair_legacy_deleted_branches();
    data.transfers.forEach(function(d) {
        // Legacy saves can contain transfers attached to deleted stations.
        var origin = Number(d.s), end = Number(d.e);
        if (origin === end || !N_stations[origin].active || !N_stations[end].active || transfer_exists(origin, end)) return;
        var transfer = new Transfer(origin, end);
        transfer.draw();
        N_transfers.push(transfer);
    });

    select_default_line();
    redraw_all_lines();
    refresh_line_controls();
    generate_route_diagram(N_active_line);
    recalculate_all_ridership(RIDERSHIP_ADD);
    calculate_total_ridership();
}

function serialize_game() {
    return {
        lines: N_lines.map(function(line) { return line.to_json(); }),
        stations: N_stations.map(function(station) { return station.to_json(); }),
        transfers: N_transfers.map(function(transfer) { return transfer.to_json(); }),
        version: GAME_VERSION
    };
}

function save_game_json() {
    var blob = new Blob([JSON.stringify(serialize_game())], {type: "application/json;charset=utf-8"});
    saveAs(blob, "bns_saved_game.json", { autoBom: false });
}
