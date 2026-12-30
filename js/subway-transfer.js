class Transfer {
    constructor(station_origin, station_end) {
        this.origin = Number(station_origin);
        this.end = Number(station_end);
        return this;
    }
    
    to_json() {
        var json = {
            "s": this.origin,
            "e": this.end
        };
        return json;
    }
    
    draw() {
        trip_trace_network_changed();
        var track_options = {color: 'black', weight: TRANSFER_WIDTH, fill: false, smoothFactor: 1.0, offset: 0};
        var track = L.polyline([N_stations[this.origin].marker.getLatLng(), N_stations[this.end].marker.getLatLng()], track_options);
        if (!HEADLESS_MODE) {
            curve_layer.addLayer(track);
            station_layer.bringToFront();
        }
        this.track = track;
    }
    
    undraw() {
        trip_trace_network_changed();
        if (this.track) {
            curve_layer.removeLayer(this.track);
            this.track = null;
        }
    }
}
    
// A walking transfer is bidirectional. Treat the same endpoint pair as
// one link, regardless of selection order or legacy string IDs.
function transfer_matches(transfer, origin, end) {
    return (Number(transfer.origin) === Number(origin) && Number(transfer.end) === Number(end)) ||
        (Number(transfer.origin) === Number(end) && Number(transfer.end) === Number(origin));
}

function transfer_exists(origin, end) {
    return N_transfers.some(function (transfer) {
        return transfer_matches(transfer, origin, end);
    });
}

// Use the stored transfer links as the single source of truth.
function transfer_station_ids(station_id) {
    station_id = Number(station_id);
    var ids = [];
    N_transfers.forEach(function (transfer) {
        var origin = Number(transfer.origin), end = Number(transfer.end);
        var other = origin === station_id ? end : (end === station_id ? origin : -1);
        if (other !== station_id && N_stations[other] && N_stations[other].active &&
            ids.indexOf(other) === -1) ids.push(other);
    });
    return ids;
}

function refresh_transfer_popups(station_ids) {
    station_ids.forEach(function (id) {
        if (N_stations[id] && N_stations[id].active) N_stations[id].generate_popup();
    });
}

// Remove just one bidirectional walking link. Neither endpoint nor any
// service membership is changed; the walking edge is not saved again.
function remove_transfer(origin, end) {
    var index = N_transfers.findIndex(function (transfer) {
        return transfer_matches(transfer, origin, end);
    });
    if (index === -1) return false;
    N_transfers[index].undraw();
    N_transfers.splice(index, 1);
    return true;
}

var N_transfer_state = 0;
var N_transfer_origin = -1;
var N_transfer_end = -1;

function cancel_pending_transfer() {
    N_transfer_state = 0;
    N_transfer_origin = -1;
    N_transfer_end = -1;
    $('#transfer-selection').prop('hidden', true);
    $('#transfer-selection-message').text('');
}

function begin_pending_transfer(id) {
    var origin = N_stations[id];
    if (!origin || !origin.active) return;
    N_transfer_origin = id;
    N_transfer_end = -1;
    N_transfer_state = 1;
    $('#transfer-selection-message').text('Transfer from ' + origin.name + '. Select another station.');
    $('#transfer-selection').prop('hidden', false);
}

function initialize_transfer_selection() {
    var control = document.getElementById('transfer-selection');
    if (!control) return;
    L.DomEvent.disableClickPropagation(control);
    L.DomEvent.disableScrollPropagation(control);
    $('#cancel-transfer').on('click', function(e) {
        e.preventDefault();
        e.stopPropagation();
        cancel_pending_transfer();
    });
    $(document).on('keydown', function(e) {
        if (e.key === 'Escape' && N_transfer_state === 1) {
            e.preventDefault();
            cancel_pending_transfer();
        }
    });
}