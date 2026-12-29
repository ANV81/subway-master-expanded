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
function transfer_exists(origin, end) {
    origin = Number(origin);
    end = Number(end);
    return N_transfers.some(function (transfer) {
        return (Number(transfer.origin) === origin && Number(transfer.end) === end) ||
            (Number(transfer.origin) === end && Number(transfer.end) === origin);
    });
}

var N_transfer_state = 0;
var N_transfer_origin = -1;
var N_transfer_end = -1;