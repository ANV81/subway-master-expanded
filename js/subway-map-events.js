// Keep one map click listener for the lifetime of the map. The normal
// station-popup grace period blocks building, not editor map interactions.
var map_build_block_until = 0;

function create_station_marker(id, latlng_orig) {
    var station = L.circleMarker(latlng_orig, {color: "black", opacity: 1.0, fillColor: "white", fillOpacity: 1.0, zIndexOffset: 100}).setRadius(MARKER_RADIUS_DEFAULT);

    // The bundled Leaflet binds its popup click callback after this marker is
    // created. Suppress that callback only while the trip picker is active.
    var open_station_popup = station._openPopup;
    station._openPopup = function(e) {
        if (!trip_trace_is_open() && !track_alignment_is_open() && !loop_is_open()) open_station_popup.call(this, e);
    };

    station.on('click', function(s_e) {
        // A station click belongs to the station, not to the map's
        // build/waypoint dispatcher. Stop Leaflet's internal propagation
        // as well as native DOM bubbling, regardless of editor mode.
        if (s_e.originalEvent) {
            L.DomEvent.stopPropagation(s_e);
            L.DomEvent.stopPropagation(s_e.originalEvent);
        }
        if (loop_pick_station(id) || track_alignment_pick_station(id) || trip_trace_pick_station(id)) return;

        // Preserve the original brief popup grace period without detaching
        // the map listener or scheduling a delayed duplicate registration.
        map_build_block_until = Date.now() + 1000;

        if (N_transfer_state == 1) {

            N_transfer_end = id;
            N_transfer_state = 0;

            var different_stations = N_transfer_origin != N_transfer_end;
            var stations_exist = (N_stations[N_transfer_origin] && N_stations[N_transfer_origin].active && N_stations[N_transfer_end] && N_stations[N_transfer_end].active);
            if (!stations_exist) return;
            var origin_latlng = N_stations[N_transfer_origin].marker.getLatLng();
            var end_latlng = N_stations[N_transfer_end].marker.getLatLng();
            var point1 = {
            "type": "Feature",
                "properties": {},
                "geometry": {
                    "type": "Point",
                    "coordinates": [origin_latlng.lat, origin_latlng.lng]
                }
            };
            var point2 = {
                "type": "Feature",
                "properties": {},
                "geometry": {
                    "type": "Point",
                    "coordinates": [end_latlng.lat, end_latlng.lng]
                }
            };
            var points = {
                "type": "FeatureCollection",
                "features": [point1, point2]
            };
            var distance = turf.distance(point1, point2, "miles");
            if (different_stations && stations_exist && distance < 0.5 && !transfer_exists(N_transfer_origin, N_transfer_end)) {
                var transfer = new Transfer(N_transfer_origin, N_transfer_end);
                transfer.draw();
                N_transfers.push(transfer);
                refresh_transfer_popups([N_transfer_origin, N_transfer_end]);
            }
            generate_route_diagram(N_active_line);

        }
    });

    station.on('popupclose', function() {
        var closed_station = N_stations[id];
        if (closed_station && closed_station.active && closed_station.marker === station &&
            closed_station.transfer_menu_open) closed_station.generate_popup();
    });

    if (!HEADLESS_MODE) {
        station_layer.addLayer(station);
    }
    
    return station;
}

function handle_map_click(e) {
    if (!can_start_game() || !N_game_started || trip_trace_is_open()) return;
    if (loop_map_click(e) || track_alignment_map_click(e)) return;
    if (Date.now() < map_build_block_until) return;

    var latlng = e.latlng;

    if (N_active_line != null) {

        var geo = new Geocoder(latlng);
        geo.geocode(N_active_line); // Pass the active line in case it changes. Contains a call back to create the station

    }

}

function delete_station_event(e) {

    var station_id = Number($(this).attr('id').replace('delete-', ''));
    var station = N_stations[station_id];
    var impacted_lines = station.drawmaps().concat(station.lines);
    station.del();
    // A local edit can change a pass-through corridor far from the station.
    redraw_affected_lines(impacted_lines);
    regenerate_popups();
    generate_route_diagram(N_active_line);
    calculate_total_ridership();

}

function remove_line_from_station_event(e) {

    var event_comps = $(this).attr('id').split(':');
    var station_id_to_remove = parseInt(event_comps[0]);
    var line_id_to_remove = parseInt(event_comps[1]);

    var station = N_stations[station_id_to_remove];
    var impacted_lines = station.drawmaps().concat(station.lines, [line_id_to_remove]);
    N_lines[line_id_to_remove].remove_station(station_id_to_remove);
    redraw_affected_lines(impacted_lines);

    regenerate_popups();
    generate_route_diagram(N_active_line);

    calculate_ridership(station_id_to_remove, RIDERSHIP_NOCHANGE);
    calculate_total_ridership();

}

function build_to_station_event(e) {


    var station_id = Number($(this).attr('id').replace('build-', ''));
    var build_classes = $(this).attr('class').split(' ');
    var station_lines = [];
    for (var c in build_classes) {
        if (build_classes[c].indexOf('line-') > -1) {
            station_lines.push(parseInt(build_classes[c].replace('line-', '')));
        }
    }

    station_lines.forEach(function (id) {
        N_lines[id].insert_station(station_id);
    });
    redraw_affected_lines(station_lines);

    calculate_ridership(station_id, RIDERSHIP_NOCHANGE);
    calculate_total_ridership();

    regenerate_popups();
    generate_route_diagram(N_active_line);
}

function transfer_station_event(e) {

    var station_id = Number($(this).attr('id').replace('transfer-', ''));
    var station = N_stations[station_id];

    if (N_transfer_state == 0) {
        N_transfer_origin = station_id;
        N_transfer_state = 1;
    }

}

function toggle_transfer_removal_event(e) {
    e.preventDefault();
    e.stopPropagation();
    var station_id = Number($(this).attr('data-station'));
    var station = N_stations[station_id];
    if (!station || !station.active || !transfer_station_ids(station_id).length) return;
    station.generate_popup(!station.transfer_menu_open);
    // Leaflet rebuilds the popup content. Restore focus to the new control.
    var button = document.getElementById('remove-transfer-'+station_id);
    if (button) button.focus();
}

function remove_transfer_station_event(e) {
    e.preventDefault();
    e.stopPropagation();
    var origin = Number($(this).attr('data-origin'));
    var end = Number($(this).attr('data-end'));
    if (!remove_transfer(origin, end)) return;
    // Cancel any pending add-transfer selection so the next station click
    // does not inadvertently create a new transfer.
    N_transfer_state = 0;
    N_transfer_origin = -1;
    N_transfer_end = -1;
    refresh_transfer_popups([origin, end]);
    generate_route_diagram(N_active_line);
}

function line_select_click_handler(td) {

    if ($(td).hasClass('subway-selected')) {
        $(td).removeClass('subway-selected');
        active_line = 'None';
        N_active_line = null;
    } else {
        $('.subway-clickable').removeClass('subway-selected');
        $(td).addClass('subway-selected');
        
        if ($(td).attr('data-line-id') !== undefined && !$(td).hasClass('subway-shuttle')) {
            N_active_line = find_line_by_id($(td).attr('data-line-id'));
        } else if ($(td).attr('data-connector')) {
            // Connectors created with the Add Line Connector button.
            N_active_line = find_line_by_name($(td).attr('data-connector'), 1);
        } else if ($(td).attr('id') == "subway-airtrain-jfk") {
            // Special case for AirTrain.
            N_active_line = find_line_by_name("AirTrain JFK", 1);

        } else if ($(td).attr('id') == "subway-airtrain-lga") {
            // Special case for AirTrain.
            N_active_line = find_line_by_name("AirTrain LGA", 1);
        } else if ($(td).attr('id') == "subway-airtrain-ewr") {
            // Special case for AirTrain.
            N_active_line = find_line_by_name("AirTrain EWR", 1);
        } else if ($(td).attr('id') == "subway-airtrain-jfk-howard") {
            // Special case for AirTrain.
            N_active_line = find_line_by_name("AirTrain JFK-Howard", 1);
        } else if ($(td).attr('id') == "subway-airtrain-jfk-archer") {
            // Special case for AirTrain.
            N_active_line = find_line_by_name("AirTrain JFK-Archer", 1);
        } else if ($(td).attr('id') == "subway-a-euclid") {
            // Special case for A Train.
            N_active_line = find_line_by_name("A-Euclid", 1);
        } else if ($(td).attr('id') == "subway-5-nereid") {
            // Special case for 5 Train.
            N_active_line = find_line_by_name("5-Nereid", 1);

        } else if ($(td).hasClass("subway-shuttle")) {
            active_line = $(td).attr('id');
            N_active_line = find_line_by_name($(td).attr('id'));
            if ($(td).hasClass("subway-shuttle-add")) {
                $(td).children(".content").text(bullet_text(N_active_line.html));
                $(td).removeClass("subway-shuttle-add");
                number_of_shuttles += 1;
                if (number_of_shuttles < 4) {
                    $(td).parent().append(newShuttleTemplate(number_of_shuttles+1));
                }
                sync_line_button_appearances();
            }
        } else {
            active_line = $(td).text();
            N_active_line = find_line_by_html($(td).children('.content').html());
        }
    }
    regenerate_popups();
    generate_route_diagram(N_active_line);
}
