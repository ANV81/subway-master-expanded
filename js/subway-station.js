// ---- Station popup bullet order ----
// 1) Letter bullets (1-2 letters: A, N, SI ...)  alphabetical
// 2) Number bullets (1, 2, 3 ... 9, 10, 11; "6X" sorts right after 6)
// 3) Longer names (3+ characters: e.g. Port Jervis Line)  alphabetical
// 4) Symbols (airplane AirTrain / JFK lines)  alphabetical by line name
function bullet_text(html) {
    var decoder = document.createElement('textarea');
    decoder.innerHTML = String(html).replace(/</g, '&lt;');
    return decoder.value.trim();
}

function bullet_sort_key(line) {
    var t = bullet_text(line.html);
    if (/^[A-Za-z]{1,2}$/.test(t)) return {cat: 0, num: 0, text: t.toUpperCase()};
    var m = t.match(/^(\d+)(.*)$/);
    if (m) return {cat: 1, num: parseInt(m[1], 10), text: m[2].toUpperCase()};
    if (/[A-Za-z0-9]/.test(t)) return {cat: 2, num: 0, text: t.toUpperCase()};
    return {cat: 3, num: 0, text: String(line.name).toUpperCase()};
}

function compare_line_bullets(a, b) {
    var ka = bullet_sort_key(a), kb = bullet_sort_key(b);
    if (ka.cat !== kb.cat) return ka.cat - kb.cat;
    if (ka.num !== kb.num) return ka.num - kb.num;
    if (ka.text < kb.text) return -1;
    if (ka.text > kb.text) return 1;
    var na = String(a.name).toUpperCase(), nb = String(b.name).toUpperCase();
    return na < nb ? -1 : (na > nb ? 1 : 0);
}

// Derive the shared bullet's shape from the served stops, not draw_map
// (pass-through geometry). A bullet is a terminal only when every service
// represented by it ends here; a single through service keeps it normal.
// This applies equally to related branches and independent identical bullets.
function station_bullet_is_terminal(sid, ids) {
    var served = false;
    for (var i = 0; i < ids.length; i++) {
        var line = N_lines[ids[i]];
        if (!line || line.stations.indexOf(sid) === -1) continue;
        served = true;
        if(line.loop_path){if(!loop_station_is_terminal(line,sid))return false;continue;}
        var intermediate = line.stations.indexOf(sid, 1);
        if (intermediate !== -1 && intermediate < line.stations.length - 1) return false;
    }
    return served;
}

function station_bullet_class(line, terminal) {
    if (!terminal) return line.css;
    // Use the visible text length, not a historical saved size class.
    var shape = Array.from(bullet_text(line.html)).length > 2 ? 'subway-line-long' : 'subway-line';
    // An express terminal is square but retains a diamond inside the square
    // so the local and express services remain visually distinguishable.
    if (is_diamond_bullet(line.css)) shape += ' subway-line-diamond';
    return shape + ' subway-line-terminal';
}

class Station {
    constructor(lat, lng, name, info) {
        this.name = name;
        this.info = info;
        this.borough = "None";
        this.neighborhood = "None";
        this.riders = 0.0;

        this.lines = []; // Lines that contain this station.
        //this.drawmaps = []; // Lines that contain this station within its draw map.
        this.transfers = [];

        this.id = station_id_generator.generate();

        this.marker = create_station_marker(this.id, [lat, lng]);

        this.active = true;
    }

    to_json() {
        var json = {
            "lat": this.marker.getLatLng().lat,
            "lng": this.marker.getLatLng().lng,
            "name": this.name,
            "info": this.info,
            "riders": this.riders,
            "lines": this.lines,
            //"drawmaps": this.drawmaps,
            "id": this.id,
            "active": this.active
        };
        if (this.active && this.platform_groups?.length) json.platform_groups = this.platform_groups.map(g=>({name:g.name,level:g.level,services:g.services.map(s=>({...s}))}));
        return json;
    }

    generate_popup(show_transfers) {

        // Reuse the bound popup so changes also refresh an already-open popup.
        var station_popup = this.marker.getPopup() || L.popup({'className': 'station-popup'});

        var station_content = '<div class="station-name" id="station-'+this.id.toString()+'">'+encode_line_text(this.name)+'   <i class="fa fa-pencil" style="margin-left: 5px;" aria-hidden="true"></i></div>';
        station_content += '<div class="station-content"><div class="station-info">'+this.info.split('<br />').map(encode_line_text).join('<br />')+'<br /><i class="fa fa-user" aria-hidden="true"></i> '+Math.round(this.riders).toString()+'</div>';
        station_content += '<div class="station-info subway-lines">';

        // Drop line ids from this station if that line no longer actually has this station.
        var sid = this.id;
        this.lines = this.lines.filter(function (id) {
            return N_lines[id] && N_lines[id].stations.indexOf(sid) !== -1;
        });

        // Group by visible bullet identity, even for distinct main services.
        // Keep every actual route ID for service-specific removal and scoring.
        var groups = [];
        for (var i = 0; i < this.lines.length; i++) {
            var line_id = this.lines[i];
            var shown = N_lines[line_id];
            shown = route_category_parent(shown) || shown;
            var key = bullet_identity(bullet_text(shown.html), shown.color_bg, shown.css);
            var group = groups.find(function (g) { return g.key == key; });
            if (!group) { group = {key: key, shown: shown, ids: []}; groups.push(group); }
            group.ids.push(line_id);
        }

        // Sort bullets: letters, numbers, longer names, then symbols.
        groups.sort(function (x, y) { return compare_line_bullets(x.shown, y.shown); });

        // One bullet per group. Clicking it deletes the selected line if it's in the group.
        for (var i = 0; i < groups.length; i++) {
            var g = groups[i];
            var target = (N_active_line && g.ids.indexOf(N_active_line.id) !== -1) ? N_active_line.id : g.ids[0];
            station_content += '<div id="'+this.id.toString()+":"+target.toString()+'" class="tooltip subway-deletable '+station_bullet_class(g.shown, station_bullet_is_terminal(sid, g.ids))+'" style="'+route_bullet_color_style(g.shown)+'"><div class="height_fix"></div><div class="content">'+g.shown.html+'</div><span class="tooltiptext">Click to delete ' +encode_line_text(N_lines[target].name)+'</span></div>';
        }
        station_content += ' </div>';

        station_content += '<div class="station-buttons"><div class="station-content-button station-transfer" id="transfer-'+this.id.toString()+'">Transfer</div>';

        // Preserve the classic sign above: only the existing controls change.
        var transfer_ids = transfer_station_ids(this.id);
        this.transfer_menu_open = !!show_transfers && transfer_ids.length > 0;
        if (transfer_ids.length) {
            station_content += '<button type="button" class="station-content-button station-transfer-toggle" id="remove-transfer-'+sid+'" data-station="'+sid+
                '" aria-controls="transfer-list-'+sid+'" aria-expanded="'+this.transfer_menu_open+'">Remove Transfer</button>';
        }

        var platform_summary = station_complex_popup_summary(this);
        if (platform_summary) {
            station_content += '<button type="button" class="station-content-button station-complex-edit" data-station="'+sid+'" title="View and edit platform groups">Edit platforms</button>';
        }

        // Build shows whenever the selected line isn't at this station.
        if (N_active_line && N_active_line.stations.indexOf(this.id) === -1) {
            station_content += '<div class="station-content-button station-build line-'+N_active_line.id.toString()+'" id="build-'+this.id.toString()+'">Build <div class="subway-line-mini '+N_active_line.css+'" style="'+route_bullet_color_style(N_active_line)+'"><div class="height_fix"></div><div class="content">'+N_active_line.html+'</div></div></div>';
        }

        station_content += '<div class="station-content-button station-delete ';
        for (i = 0; i < this.lines.length; i++) {
            var line = this.lines[i];
            station_content += 'line-'+N_lines[line].id.toString()+' ';
        }
        station_content += '" id="delete-'+this.id.toString()+'">Delete</div>';
        station_content += '</div><div style="clear: both;"></div>';

        station_content += platform_summary;

        // Only reveal destination choices after the dedicated button is used.
        if (transfer_ids.length) {
            station_content += '<div class="station-transfer-list" id="transfer-list-'+sid+'"'+
                (this.transfer_menu_open ? '' : ' hidden')+'>';
            transfer_ids.forEach(function (id) {
                var destination = N_stations[id];
                var services = destination.lines.filter(function (line_id) {
                    return N_lines[line_id] && N_lines[line_id].stations.indexOf(id) !== -1;
                }).map(function (line_id) { return N_lines[line_id].name; });
                station_content += '<div class="station-transfer-row"><div class="station-transfer-destination">'+
                    encode_line_text(destination.name);
                if (services.length) station_content += '<div class="station-transfer-services">'+
                    encode_line_text(services.join(', '))+'</div>';
                station_content += '</div><button type="button" class="station-content-button station-transfer-remove" data-origin="'+
                    sid+'" data-end="'+id+'">Remove</button></div>';
            });
            station_content += '</div>';
        }

        if (DEBUG_MODE) {
            station_content += '<div>'+this.id.toString()+'</div>';
        }

        station_content += '</div>';

        if (station_popup.getContent() !== station_content) station_popup.setContent(station_content);

        if (this.marker.getPopup() !== station_popup) this.marker.bindPopup(station_popup);

        return station_popup;
    }

    drawmaps() {
        var drawmaps = [];
        for (var i = 0; i < N_lines.length; i++) {
            if (is_in_array(this.id, N_lines[i].draw_map)) {
                drawmaps.push(N_lines[i].id);
            }
        }
        return drawmaps;
    }

    del() {
        if (!this.active) return;
        trip_trace_network_changed();

        // Remove the marker.
        if (!HEADLESS_MODE) {
            station_layer.removeLayer(this.marker);
        }

        // Set the station to "inactive".
        var deleted_loop_points=loop_station_deleted(this);
        this.active = false;
        delete this.platform_groups;
        if (N_transfer_origin === this.id || N_transfer_end === this.id) {
            cancel_pending_transfer();
        }

        var impacted_lines = [];

        for (var i = 0; i < N_lines.length; i++) {

            // Remove from station array.
            var was_served=is_in_array(this.id, N_lines[i].stations);
            if (was_served) {
                if (!is_in_array(i, impacted_lines)) {
                    impacted_lines.push(i);
                }
                var station_id_index = N_lines[i].stations.indexOf(this.id);
                N_lines[i].stations.splice(station_id_index, 1);
                N_lines[i].alignment_infill=N_lines[i].alignment_infill.filter(id=>id!==this.id);
            }

            loop_repair_path(N_lines[i],was_served ? deleted_loop_points : undefined);

            // Remove from drawmap.
            if (is_in_array(this.id, N_lines[i].draw_map)) {
                if (!is_in_array(i, impacted_lines)) {
                    impacted_lines.push(i);
                }
                var station_id_index = N_lines[i].draw_map.indexOf(this.id);
                N_lines[i].draw_map.splice(station_id_index, 1);
            }

        }

        loop_cleanup_deleted_points(deleted_loop_points);

        // Remove transfers and refresh the remaining endpoint popups.
        var transfer_ids = transfer_station_ids(this.id);
        for (var j = N_transfers.length - 1; j >= 0; j--) {
            var transfer = N_transfers[j];
            if (this.id == transfer.origin || this.id == transfer.end) {
                transfer.undraw();
                N_transfers.splice(j, 1);
            }
        }
        refresh_transfer_popups(transfer_ids);

        // Trigger ridership recalculation for nearby stations
        this.lines = [];
        calculate_ridership(this.id, RIDERSHIP_DELETE);

    }

    set_marker_style() {
        var drawn=this.drawmaps(), served=drawn.filter(id=>N_lines[id].has_station(this.id)).length;
        var groups=lines_to_groups(drawn).length;
        if (groups >= STATION_MARKER_SCALE_THRESHOLD) {
            this.marker.setRadius(groups * TRACK_WIDTH / 2.0);
        } else if (groups >= STATION_MARKER_HUGE_THRESHOLD || served > 12) {
            this.marker.setRadius(MARKER_RADIUS_HUGE);
        } else if (groups >= STATION_MARKER_LARGE_THRESHOLD || served > 8) {
            this.marker.setRadius(MARKER_RADIUS_LARGE);
        } else {
            this.marker.setRadius(MARKER_RADIUS_DEFAULT);
        }
        if (drawn.length > served || served === 1) {
            this.marker.setStyle({color: "white", fillColor: "black", weight: 2});
        } else {
            this.marker.setStyle({color: "black", fillColor: "white", weight: 3});
        }
    }
}

function geocode_to_station(geo, line, borough, neighborhood) {



    var N_station = new Station(geo.latlng.lat, geo.latlng.lng, geo.name, geo.info);

    N_stations[N_station.id] = N_station;
    line.insert_station(N_station.id);

    N_station.borough = borough;
    N_station.neighborhood = neighborhood;

    calculate_ridership(N_station.id, RIDERSHIP_ADD);

    if (!loop_is_open() && !track_alignment_is_open() && !trip_trace_is_open()) N_station.marker.openPopup();

    // Rebuild shared paths even when an express service's next stop is far away.
    redraw_affected_lines([line.id]);
    // Adding a distant station can turn the previous terminal into a through
    // stop even when it is outside the ridership recalculation neighborhood.
    regenerate_popups();
    generate_route_diagram(N_active_line);

    calculate_total_ridership();

}

var N_stations = [];
