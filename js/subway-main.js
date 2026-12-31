
var neighborhoods = new L.geoJson();
var landmarks = new L.geoJson();
var demand = [];
var N_demand_station_links = {};
var startup_ready = false;
var game_loading = false;

function set_startup_status(message) {
    $('#startup-status').text(message);
}

function set_game_controls_enabled(enabled) {
    $('#game-start-scratch, [data-starter-file], #game-start-load, #game-load')
        .attr('aria-disabled', String(!enabled));
    $('#game-start-scratch, [data-starter-file], #game-start-load, #metro-preset, #fileElem').prop('disabled', !enabled);
    $('#trip-trace-toggle, #drive3d-toggle').prop('disabled', !enabled || !N_game_started);
    if (!enabled && trip_trace_is_open()) trip_trace_close();
    if (!enabled && track_alignment_is_open()) close_track_alignment_panel();
    if (!enabled && loop_is_open()) loop_close();
    if (!enabled) cancel_pending_transfer();
}

function enter_game() {
    N_game_started = true;
    $("#starter").hide();
    $('#map, #options').removeAttr('inert');
    $("#trip-trace-toggle, #drive3d-toggle").prop("disabled", false);
}

function can_start_game() {
    return startup_ready && !game_loading;
}

function initialize_startup_assets() {
    set_game_controls_enabled(false);
    Promise.all([
        fetch_json("geojson/neighborhoods.geojson"),
        fetch_json("geojson/landmarks.geojson"),
        fetch_demand()
    ]).then(function (assets) {
        neighborhoods.addData(assets[0]);
        landmarks.addData(assets[1]);
        demand = assets[2];
        startup_ready = true;
        set_game_controls_enabled(true);
        set_startup_status($('[data-starter-file]').length
            ? "Ready. Choose a starting map or start from scratch."
            : "Ready. Start from scratch or load a saved game.");
    }).catch(function (err) {
        set_startup_status("Could not load local game data. " + err.message + ". Start the local server and reload.");
    });
}

var additional_lines_shown = false;
$('#add-lines').click(function(e) {
    if (additional_lines_shown) {
        $("#add-lines").text("Show Additional Lines");
        $(".subway-hidden").hide();
        additional_lines_shown = false;
    } else {
        $("#add-lines").text("Hide Additional Lines");
        $(".subway-hidden").show();
        additional_lines_shown = true;
    }
    refresh_line_controls();
});

// Normalize only creation-form input; existing saved colors keep their format.
function normalize_custom_line_color(value) {
    var hex = String(value).trim();
    if (/^[0-9a-f]{6}$/i.test(hex)) hex = '#' + hex;
    return is_css_color(hex) ? hex.toUpperCase() : null;
}

function update_custom_line_color(input, palette, property) {
    var color = normalize_custom_line_color(input.val());
    palette.find('button').each(function () {
        $(this).attr('aria-pressed', String($(this).attr('data-color') === color));
    });
    if (color) {
        $('#custom-line-marker').css(property, color);
        input.removeClass('issue');
    }
}

function initialize_custom_line_colors() {
    var choices = [
        { input: '#custom-line-css-bg', palette: '#custom-line-bg-presets', picker: '#custom-line-bg-picker',
            property: 'background-color',
            colors: N_line_group_defaults.map(function (group) { return { color: group.name }; }) },
        { input: '#custom-line-css-text', palette: '#custom-line-text-presets', picker: '#custom-line-text-picker',
            property: 'color',
            colors: [{ color: '#000000', label: 'Black' }, { color: '#FFFFFF', label: 'White' }] }
    ];
    choices.forEach(function (choice) {
        var input = $(choice.input);
        var palette = $(choice.palette).empty();
        choice.colors.forEach(function (preset) {
            var color = preset.color.toUpperCase();
            var name = preset.label ? preset.label + ' (' + color + ')' : color;
            var button = $('<button type="button">').attr({
                'data-color': color, 'aria-label': name, 'title': name, 'aria-pressed': 'false'
            }).css('background-color', color);
            if (preset.label) button.text(preset.label).css('color', color === '#000000' ? '#FFFFFF' : '#000000');
            button.on('click', function () { input.val(color).trigger('input'); });
            palette.append(button);
        });
        input.on('input change keyup', function () {
            update_custom_line_color(input, palette, choice.property);
        });
        update_custom_line_color(input, palette, choice.property);
        initialize_custom_line_picker(input, $(choice.picker), palette);
    });
}

var N_custom_line_shown = false;
$('#custom-line').click(function(e) {
    loop_close();
    close_custom_line_color_pickers();
    if (N_custom_line_shown) {
        $('#custom-line-options').hide();
        N_custom_line_shown = false;
    } else {
        close_track_alignment_panel();
        close_express_panel();
        close_edit_line_panel();
        close_connector_panel();
        close_delete_line_panel();
        $('#custom-line-options').show();
        N_custom_line_shown = true;
        $("#option-section-lines").animate({scrollTop: $('#option-section-lines').prop('scrollHeight')}, 1000);
    }
})

var route_diagram_shown = false;
$("#route-header").click(function(e) {
    if (!route_diagram_shown) {
        $("#route-diagram").show();
        $("#route-triangle").html('<i class="fa fa-caret-down" aria-hidden="true"></i>');
        route_diagram_shown = true;
    } else {
        $("#route-diagram").hide();
        $("#route-triangle").html('<i class="fa fa-caret-right" aria-hidden="true"></i>');
        route_diagram_shown = false;
    }
});

var N_number_of_shuttles = 0;
var N_game_started = false;
var game_generation = 0;

// A numeric route slot can be reused even within the same loaded game.
function capture_route_target(line) {
    return line ? {generation: game_generation, line: line, revision: line.slot_revision} : null;
}

function route_target_matches(target, line) {
    return !!target && !!line && target.generation === game_generation &&
        target.line === line && target.revision === line.slot_revision &&
        N_lines[line.id] === line && line.name !== 'N/A';
}
var HEADLESS_MODE = false;
var N_line_group_defaults = [];

function initialize_game_state() {

    // Clear old map layers in bulk without redistributing their demand.
    game_generation++;
    map_build_block_until=0;
    trip_trace_close();
    station_complex_close();
    loop_close();
    reset_track_alignment_state();
    close_express_panel();
    close_edit_line_panel();
    close_connector_panel();
    close_delete_line_panel();
    close_custom_line_color_pickers();
    $('#custom-line-options').hide();
    N_custom_line_shown = false;
    cancel_pending_station_builds();
    cancel_pending_transfer();
    map.closePopup();
    station_layer.clearLayers();
    curve_layer.clearLayers();
    station_layer.bringToFront();

    number_of_shuttles = 1;

    station_id_generator.reset();
    line_id_generator.reset();

    N_stations = [];
    N_lines = [];
    N_transfers = [];

    // NEVER CHANGE THE ORDER OF THESE or you break saved games
    // Only add to the end
    N_lines.push(new Line('A', 'A', 'subway-line', '#0039A6', '#FFFFFF', 'subway'));
    N_lines.push(new Line('B', 'B', 'subway-line', '#FF6319', '#FFFFFF', 'subway'));
    N_lines.push(new Line('C', 'C', 'subway-line', '#0039A6', '#FFFFFF', 'subway'));
    N_lines.push(new Line('D', 'D', 'subway-line', '#FF6319', '#FFFFFF', 'subway'));
    N_lines.push(new Line('E', 'E', 'subway-line', '#0039A6', '#FFFFFF', 'subway'));
    N_lines.push(new Line('F', 'F', 'subway-line', '#FF6319', '#FFFFFF', 'subway'));
    N_lines.push(new Line('G', 'G', 'subway-line', '#6CBE45', '#FFFFFF', 'subway'));
    N_lines.push(new Line('J', 'J', 'subway-line', '#996633', '#FFFFFF', 'subway'));
    N_lines.push(new Line('L', 'L', 'subway-line', '#A7A9AC', '#FFFFFF', 'subway'));
    N_lines.push(new Line('M', 'M', 'subway-line', '#FF6319', '#FFFFFF', 'subway'));
    N_lines.push(new Line('N', 'N', 'subway-line', '#FCCC0A', '#000000', 'subway'));
    N_lines.push(new Line('Q', 'Q', 'subway-line', '#FCCC0A', '#000000', 'subway'));
    N_lines.push(new Line('R', 'R', 'subway-line', '#FCCC0A', '#000000', 'subway'));
    N_lines.push(new Line('S-1', 'S', 'subway-line', '#808183', '#FFFFFF', 'subway'));
    N_lines.push(new Line('S-2', 'S', 'subway-line', '#808183', '#FFFFFF', 'subway'));
    N_lines.push(new Line('S-3', 'S', 'subway-line', '#808183', '#FFFFFF', 'subway'));
    N_lines.push(new Line('Z', 'Z', 'subway-line', '#996633', '#FFFFFF', 'subway'));
    N_lines.push(new Line('1', '1', 'subway-line', '#EE352E', '#FFFFFF', 'subway'));
    N_lines.push(new Line('2', '2', 'subway-line', '#EE352E', '#FFFFFF', 'subway'));
    N_lines.push(new Line('3', '3', 'subway-line', '#EE352E', '#FFFFFF', 'subway'));
    N_lines.push(new Line('4', '4', 'subway-line', '#00933C', '#FFFFFF', 'subway'));
    N_lines.push(new Line('5', '5', 'subway-line', '#00933C', '#FFFFFF', 'subway'));
    N_lines.push(new Line('6', '6', 'subway-line', '#00933C', '#FFFFFF', 'subway'));
    N_lines.push(new Line('7', '7', 'subway-line', '#B933AD', '#FFFFFF', 'subway'));
    N_lines.push(new Line('SIRR', 'SI', 'subway-line', '#0039A6', '#FFFFFF', 'subway'));
    N_lines.push(new Line('AirTrain JFK', '&#9992;', 'subway-line', '#FFF200', '#000000', 'airtrain'));
    N_lines.push(new Line('AirTrain LGA', '&#9992;', 'subway-line', '#FFF200', '#000000', 'airtrain'));
    N_lines.push(new Line('T', 'T', 'subway-line', '#00ADD0', '#FFFFFF', 'subway'));
    N_lines.push(new Line('N/A', 'N/A', 'subway-line-long', '#808183', '#FFFFFF', 'unassigned')); // Retired ID 28: BQX
    N_lines.push(new Line('S-4', 'S', 'subway-line', '#808183', '#FFFFFF', 'subway'));
    N_lines.push(new Line('W', 'W', 'subway-line', '#FCCC0A', '#000000', 'subway'));
    N_lines.push(new Line('8', '8', 'subway-line', '#00933C', '#FFFFFF', 'subway'));
    N_lines.push(new Line('9', '9', 'subway-line', '#EE352E', '#FFFFFF', 'subway'));
    N_lines.push(new Line('10', '10', 'subway-line', '#00933C', '#FFFFFF', 'subway'));
    N_lines.push(new Line('11', '11', 'subway-line', '#B933AD', '#FFFFFF', 'subway'));
    N_lines.push(new Line('12', '12', 'subway-line', '#00933C', '#FFFFFF', 'subway'));
    N_lines.push(new Line('13', '13', 'subway-line', '#EE352E', '#FFFFFF', 'subway'));
    N_lines.push(new Line('H', 'H', 'subway-line', '#0039A6', '#FFFFFF', 'subway'));
    N_lines.push(new Line('K', 'K', 'subway-line', '#0039A6', '#FFFFFF', 'subway'));
    N_lines.push(new Line('V', 'V', 'subway-line', '#FF6319', '#FFFFFF', 'subway'));
    N_lines.push(new Line('JFK Express', '&#9992;', 'subway-line', '#00ADD0', '#FFFFFF', 'airtrain'));
    N_lines.push(new Line('N/A', 'N/A', 'subway-line-long', '#808183', '#FFFFFF', 'unassigned')); // Retired ID 41: MJ
    N_lines.push(new Line('A-Euclid', 'A', 'subway-line', '#0039A6', '#FFFFFF', 'subway'));
    N_lines.push(new Line('AirTrain JFK-Howard', '&#9992;', 'subway-line', '#FFF200', '#000000', 'airtrain'));
    N_lines.push(new Line('AirTrain JFK-Archer', '&#9992;', 'subway-line', '#FFF200', '#000000', 'airtrain'));
    N_lines.push(new Line('N/A', 'N/A', 'subway-line-long', '#808183', '#FFFFFF', 'unassigned')); // Retired ID 45: AirTrain JFK-Connectors
    N_lines.push(new Line('N/A', 'N/A', 'subway-line-long', '#808183', '#FFFFFF', 'unassigned')); // Retired ID 46: TriboroRX
    N_lines.push(new Line('AirTrain EWR', '&#9992;', 'subway-line', '#FFF200', '#000000', 'airtrain'));
    N_lines.push(new Line('5-Nereid', '5', 'subway-line', '#00933C', '#FFFFFF', 'subway'));

    // Preserve the 48 legacy connector slots so old custom line IDs remain stable.
    for(var i = 0; i < 48; i++) {
        N_lines.push(new Line('N/A', 'N/A', 'subway-line-long', '#808183', '#FFFFFF', 'unassigned'));
    }


    find_line_by_name('A-Euclid').branch = true;
    find_line_by_name('AirTrain JFK-Howard').branch = true;
    find_line_by_name('AirTrain JFK-Archer').branch = true;
    find_line_by_name('5-Nereid').branch = true;


    N_active_line = find_line_by_name('A');

    N_line_groups = [];
    N_line_groups.push(new LineGroup('#0039A6', [find_line_by_name('A').id, find_line_by_name('A-Euclid').id, find_line_by_name('C').id, find_line_by_name('E').id, find_line_by_name('H').id, find_line_by_name('K').id, find_line_by_name('SIRR').id]));
    N_line_groups.push(new LineGroup('#FF6319', [find_line_by_name('B').id, find_line_by_name('D').id, find_line_by_name('F').id, find_line_by_name('M').id, find_line_by_name('V').id]));
    N_line_groups.push(new LineGroup('#6CBE45', [find_line_by_name('G').id]));
    N_line_groups.push(new LineGroup('#996633', [find_line_by_name('J').id, find_line_by_name('Z').id]));
    N_line_groups.push(new LineGroup('#A7A9AC', [find_line_by_name('L').id]));
    N_line_groups.push(new LineGroup('#FCCC0A', [find_line_by_name('N').id, find_line_by_name('Q').id, find_line_by_name('R').id, find_line_by_name('W').id]));
    N_line_groups.push(new LineGroup('#808183', [find_line_by_name('S-1').id, find_line_by_name('S-2').id, find_line_by_name('S-3').id, find_line_by_name('S-4').id]));
    N_line_groups.push(new LineGroup('#EE352E', [find_line_by_name('1').id, find_line_by_name('2').id, find_line_by_name('3').id, find_line_by_name('9').id, find_line_by_name('13').id]));
    N_line_groups.push(new LineGroup('#00933C', [find_line_by_name('4').id, find_line_by_name('5').id, find_line_by_name('6').id, find_line_by_name('8').id, find_line_by_name('10').id, find_line_by_name('12').id, find_line_by_name('5-Nereid').id]));
    N_line_groups.push(new LineGroup('#B933AD', [find_line_by_name('7').id, find_line_by_name('11').id]));
    N_line_groups.push(new LineGroup('#FFF200', [find_line_by_name('AirTrain JFK').id, find_line_by_name('AirTrain JFK-Howard').id, find_line_by_name('AirTrain JFK-Archer').id, find_line_by_name('AirTrain LGA').id, find_line_by_name('AirTrain EWR').id]));
    N_line_groups.push(new LineGroup('#00ADD0', [find_line_by_name('JFK Express').id, find_line_by_name('T').id]));


    N_line_group_defaults = N_line_groups.map(function (g) { return new LineGroup(g.name, g.lines.slice()); });
    N_custom_line_colors = {};
    // Always start the shuttle selector with one S and the original +.
    // Existing shuttle routes remain loaded; clicking + reveals them in order.
    $('#S-1').siblings('.subway-shuttle').remove();
    $('#S-1').after(newShuttleTemplate(2));
    sync_line_button_appearances();

    // Initialize demand matrix
    N_demand_station_links = {};
    N_demand_station_links[0] = {};
    N_demand_station_links[0][0] = [];


}

// Main

var map = L.map('map', {
    fullscreenControl: true,
    attributionControl: false
}).setView([40.713, -74.006], 13);


if (navigator.onLine) L.tileLayer.provider('OpenStreetMap.Mapnik').addTo(map);
/*
L.tileLayer('http://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
        attribution: '',
        maxZoom: 16,
        minZoom: 12
}).addTo(map);
*/
var station_layer = L.featureGroup();
var curve_layer = L.featureGroup();
var debug_layer = L.featureGroup();

map.addLayer(curve_layer);
map.addLayer(station_layer);
map.addLayer(debug_layer);

initialize_game_state();

var CUSTOM_CITY_NAME = "";

$(function() {

    initialize_trip_trace();
    initialize_station_complex_editor();
    initialize_transfer_selection();
    initialize_edit_line_controls();
    initialize_express_controls();
    initialize_custom_line_colors();
    initialize_startup_assets();
    calculate_total_ridership();

    // Event handlers
    map.on('click', handle_map_click);
    $(document).on('click', '.station-delete', delete_station_event);
    $(document).on('click', '.station-transfer', transfer_station_event);
    $(document).on('click', '.station-transfer-toggle', toggle_transfer_removal_event);
    $(document).on('click', '.station-transfer-remove', remove_transfer_station_event);
    $(document).on('click', '.station-build', build_to_station_event);
    $(document).on('click', '.subway-deletable', remove_line_from_station_event);
    $(document).on('click', '.station-name', function() {
        var text = $(this).text();
        var sn = $(this);
        $(this).text('');
        $('<textarea class="station-name-edit"></textarea>').appendTo($(this)).val(text).select().blur(

        function() {
            var newText = $(this).val();
            $(this).parent().text(newText).find('textarea').remove();
            var station_id = sn.attr('id').replace('station-', '');
            var station = N_stations[station_id];
            station.name = newText;
            trip_trace_network_changed();
            station.generate_popup();
            refresh_transfer_popups(transfer_station_ids(station.id));
            generate_route_diagram(N_active_line);
        });
    });
    $(document).on('click', '.subway-clickable', function() {
        line_select_click_handler($(this));
        return false;
    });
    $('#game-save').click(function() {
        //generateGameJSON();
        save_game_json();
    });
    $('#game-load, #game-start-load').click(function(e) {
        if (can_start_game()) document.getElementById("fileElem").click();
        e.preventDefault(); // prevent navigation to "#"
    });

    $('#custom-line-name').on('input keyup', function() {
        var custom_line_name = $(this).val().substring(0, 20);

        if (custom_line_name.length > 2) {
            $('#custom-line-marker').removeClass('subway-line');
            $('#custom-line-marker').addClass('subway-line-long');
        } else {
            $('#custom-line-marker').addClass('subway-line');
            $('#custom-line-marker').removeClass('subway-line-long');
        }

        $('#custom-line-marker-content').text(custom_line_name);

    });
    $('#custom-line-category').on('change', function() {
        if (selectable_route_category($(this).val())) {
            $(this).removeAttr('aria-invalid');
            if ($('#custom-line-error').text() === 'Choose a transit category.') $('#custom-line-error').text('');
        }
    });
    $("#custom-line-add").click(function() {
        var custom_line_name = $("#custom-line-name").val().substring(0, 20);
        var custom_line_css_bg = normalize_custom_line_color($("#custom-line-css-bg").val());
        var custom_line_css_text = normalize_custom_line_color($("#custom-line-css-text").val());
        var category = $("#custom-line-category").val();
        var issue = false;
        if (custom_line_name.length == 0) {
            $('#custom-line-name').addClass('issue');
            $('#custom-line-error').text('Enter a name.');
            issue = true;
        }
        if (find_line_by_name(custom_line_name) != null) {
            $('#custom-line-name').addClass('issue');
            $('#custom-line-error').text('Name already in use. Choose a unique line name; you can change its bullet in Edit Line.');
            issue = true;
        }
        if (!is_css_color(custom_line_css_bg)) {
            $('#custom-line-css-bg').addClass('issue');
            $('#custom-line-error').text('Enter a valid six-digit hex color (e.g. #0039A6).');
            issue = true;
        }
        if (!is_css_color(custom_line_css_text)) {
            $('#custom-line-css-text').addClass('issue');
            $('#custom-line-error').text('Enter a valid six-digit hex color (e.g. #0039A6).');
            issue = true;
        }
        if (custom_line_name.trim() && is_css_color(custom_line_css_bg)) {
            var conflict = find_bullet_conflict(custom_line_name, custom_line_css_bg);
            if (conflict) {
                $('#custom-line-name, #custom-line-css-bg').addClass('issue');
                $('#custom-line-error').text(bullet_conflict_message(conflict));
                issue = true;
            }
        }
        // Keep the old error priority for invalid names, colors and bullets.
        // A missing category cannot silently become a new unassigned route.
        if (!selectable_route_category(category)) {
            $('#custom-line-category').attr('aria-invalid', 'true');
            if (!issue) $('#custom-line-error').text('Choose a transit category.');
            issue = true;
        }
        var custom_line_css_class = 'subway-line';
        if ($("#custom-line-marker").hasClass('subway-line-long')) {
            custom_line_css_class = 'subway-line-long';
        }
        if (!issue) {
            // Canonical values also keep color-group matching consistent.
            $('#custom-line-css-bg').val(custom_line_css_bg).trigger('input');
            $('#custom-line-css-text').val(custom_line_css_text).trigger('input');
            var newLine = add_custom_line(custom_line_name, custom_line_css_class, custom_line_css_bg, custom_line_css_text, category);
            add_custom_line_selector(custom_line_name, custom_line_css_class, custom_line_css_bg, custom_line_css_text, newLine);
            refresh_line_controls();

            $('#custom-line-name').removeClass('issue');
            $('#custom-line-css-bg').removeClass('issue');
            $('#custom-line-css-text').removeClass('issue');
            $('#custom-line-error').text('');
            $('#custom-line-category').val('').removeAttr('aria-invalid');
            
            close_custom_line_color_pickers();
            $("#custom-line-options").hide();
            N_custom_line_shown = false;
        } else {
            $("#option-section-lines").animate({scrollTop: $('#option-section-lines').prop('scrollHeight')}, 1000);
        }
    });

    // UI edits

    $(".subway-hidden").hide();
    $("#custom-line-options").hide();
    $("#custom-lines").hide();

    // Starter screen: local data must be ready before players can edit or load.
    $("#game-start-scratch").click(function() {
        if (!can_start_game()) return;
        enter_game();
    });

    // Bundled starting maps supply their JSON path with data-starter-file.
    $("[data-starter-file]").click(function() {
        if (!can_start_game()) return;
        handle_server_file($(this).attr("data-starter-file"));
    });

    $('#metro-preset').on('change', function () {
        if (!can_start_game() || !this.value) return;
        var coords = this.value.split(',').map(Number);
        map.setView(coords, 13);
        enter_game();
    });
});
