function is_in_array(value, array) {
  return array.indexOf(value) > -1;
}

function is_in_2d_array(arr, i, j) {
    for (var a = 0; a < arr.length; a++) {
        var p = arr[a];
        if (p.indexOf(i) > -1 && p.indexOf(j) > -1) {
            return true;
        }
    }
    return false;
}

function intersect(a, b) {
    var t;
    if (b.length > a.length) t = b, b = a, a = t; // indexOf to loop over shorter
    return a.filter(function (e) {
        if (b.indexOf(e) !== -1) return true;
    });
}

function sort_by_group(line_ids) {
    // Takes an array of line IDs, and sorts based on the group they're in.
    // e.g. [B,C] -> [B,C], [A,B,C,D] -> [A,C,B,D]

    return line_ids.sort(function(x,y) {
        var group_x = lines_to_groups([x])[0];
        var group_y = lines_to_groups([y])[0];
        if (group_x == group_y) {
            return N_line_groups[group_x].lines.indexOf(x) > N_line_groups[group_y].lines.indexOf(y);
        } else {
            return group_x > group_y;
        }
    });
}

function debug_stations(station_id_list) {
    for (var i = 0; i < station_id_list.length; i++) {
        console.log(N_stations[station_id_list[i]]);
    }
}

function debug_lines(line_id_list) {
    for (var i = 0; i < line_id_list.length; i++) {
        console.log(N_lines[line_id_list[i]]);
    }
}

function find_stations_by_name(station_name) {
    var stations = [];
    for (var i = 0; i < N_stations.length; i++) {
        if (N_stations[i].name == station_name && N_stations[i].active) {
            stations.push(N_stations[i]);
        }
    }
    return stations;
}

function debug_voxels() {

    for (var lat = LAT_MIN; lat < LAT_MAX; lat += VOXELS_RES_LAT) {
        for (var lng = LNG_MIN; lng < LNG_MAX; lng += VOXELS_RES_LNG) {
            var voxel_i = Math.round((lat - LAT_MIN)/VOXELS_RES_LAT);
            var voxel_j = Math.round((lng - LNG_MIN)/VOXELS_RES_LNG);

            console.log("Adding voxel at "+voxel_i.toString()+","+voxel_j.toString());
            var voxel = L.rectangle([[lat, lng], [lat+VOXELS_RES_LAT, lng+VOXELS_RES_LNG]], {color: "#ff7800", weight: 0, fillOpacity: demand_at(voxel_i, voxel_j)/1000.0});
            voxel.addTo(map);

        }
    }
}

function show_demand_layer() {
    var image_url = "tools/demand_metro_preview.png";
    var image_bounds = [[LAT_MIN, LNG_MIN], [LAT_MAX, LNG_MAX]];
    L.imageOverlay(image_url, image_bounds).addTo(map);
}

function debug_control_points(c) {
    for (var i = 0; i < c.length; i++) {
        console.log("Set: ("+c[i][0][0]+","+c[i][0][1]+"), ("+c[i][1][0]+","+c[i][1][1]+")");
    }
}

function redraw_all_lines() {
    generate_all_draw_maps();
    N_lines.forEach(function (line) { line.generate_control_points(); });
    N_lines.forEach(function (line) { line.draw(); });
    station_layer.bringToFront();
    loop_note_network_change();
}

// Station edits can affect a shared stretch anywhere along a route. Rebuild
// all inexpensive draw maps so there is no distance cap on dependency
// detection, but only regenerate controls and redraw services whose geometry
// changed or whose shared tracks depend on it.
function redraw_affected_lines(edited_ids) {
    var changed = new Set(edited_ids);
    var old_maps = N_lines.map(function (line) { return line.draw_map.slice(); });
    generate_all_draw_maps();
    N_lines.forEach(function (line) {
        var old = old_maps[line.id];
        if (old.length !== line.draw_map.length ||
            old.some(function (id, i) { return id !== line.draw_map[i]; })) {
            changed.add(line.id);
        }
    });

    var affected_stations = new Set();
    changed.forEach(function (id) {
        var line = N_lines[id];
        old_maps[id].forEach(function (station) { affected_stations.add(station); });
        line.draw_map.forEach(function (station) { affected_stations.add(station); });
        line.generate_control_points();
    });

    N_lines.forEach(function (line) {
        if (changed.has(line.id) ||
            old_maps[line.id].some(function (id) { return affected_stations.has(id); }) ||
            line.draw_map.some(function (id) { return affected_stations.has(id); })) {
            line.draw();
        }
    });
    station_layer.bringToFront();
    loop_note_network_change();
}

function average_control_points(cpta) {

    // Takes in a 3d array of pairs of control points (each control point being an x,y pair)
    var num_sets = cpta.length;
    var cp_average = [[0.0,0.0],[0.0,0.0]];
    for (var i = 0; i < num_sets; i++) {
        for (var j = 0; j < 2; j++) {
            for (var k = 0; k < 2; k++) {
                cp_average[j][k] += (cpta[i][j][k] * 1.0) / (num_sets * 1.0);
            }
        }
    }
    return cp_average;

}

function number_of_active_stations() {
    var n = 0;
    for (var i = 0; i < N_stations.length; i++) {
        if (N_stations[i].active) {
            n += 1;
        }
    }
    return n;
}

function number_of_active_platforms() {
    var n = 0;
    for (var i = 0; i < N_stations.length; i++) {
        if (N_stations[i].active) {
            n += N_stations[i].lines.length;
        }
    }
    return n;
}

function regenerate_popups() {

    for (var i = 0; i < N_stations.length; i++) {
        var station = N_stations[i];
        if (station.active)
            station.generate_popup();
    }

}

function clear_debug_layer() {

    map.removeLayer(debug_layer);
    debug_layer = L.featureGroup();
    map.addLayer(debug_layer);
}

function recalculate_all_ridership(instruction) {
    if (instruction === RIDERSHIP_ADD) N_demand_station_links = {};
    for (var i = 0; i < N_stations.length; i++) {
        if (N_stations[i] && N_stations[i].active) calculate_ridership(i, instruction);
    }

}

function futz_boroughs() {
    for (var i = 0; i < N_stations.length; i++) {
        var station_info = N_stations[i].info.split("<br />");
        N_stations[i].borough = station_info[0];
        N_stations[i].neighborhood = station_info[1];
    }
}

function is_css_color(s) {
    return String(s).match(/^#[0-9A-Fa-f]{6}$/);
}

function add_custom_line(custom_line_name, custom_line_css_class, custom_line_css_bg, custom_line_css_text, category) {
    if (!selectable_route_category(category)) return null;
    if (find_bullet_conflict(custom_line_name, custom_line_css_bg)) return null;
    var line = new Line(custom_line_name, encode_line_text(custom_line_name), custom_line_css_class, custom_line_css_bg, custom_line_css_text, category);
    N_lines.push(line);
    var line_group_exists = false;
    for (var i = 0; i < N_line_groups.length; i++) {
        if (N_line_groups[i].name.toUpperCase() === custom_line_css_bg.toUpperCase()) {
            N_line_groups[i].add_line(line.id);
            line_group_exists = true;
        }
    }
    if (!line_group_exists) {
        N_line_groups.push(new LineGroup(custom_line_css_bg, [line.id]));
    }
    return line;
}

function add_custom_line_selector(custom_line_name, custom_line_css_class, custom_line_css_bg, custom_line_css_text, line) {
    // Older internal callers pass the label. New calls supply the actual line
    // because distinct routes may intentionally have the same display label.
    if (!line) line = N_lines.find(function (l) {
        return l && l.name === custom_line_name && !looks_like_connector(l);
    });
    if (!line) return;
    var button = $('<div>').addClass('subway-clickable subway-imaginary').attr('data-line-id', line.id);
    button.append($('<div>').addClass('height_fix'), $('<div>').addClass('content'));
    $('#custom-lines').append(button).show();
    update_line_button_appearance(button, line);
}

function newShuttleTemplate(num) {
    return '<div class="subway-line subway-clickable subway-gray subway-shuttle subway-shuttle-add" id="S-'+num.toString()+'" data-line-id="'+find_line_by_name('S-'+num).id+'"><div class="height_fix"></div><div class="content">+</div></div>'
}
