var pending_station_builds = new Map();

function cancel_pending_station_builds() {
    pending_station_builds.clear();
}

class Geocoder {
    constructor (latlng) {

        this.latlng = latlng;
        this.name = '';
        this.info = '';
        this.done = false;

    }

    geocode(line) {

        var geo = this;

        var target = capture_route_target(line);
        if (!route_target_matches(target, line) || !valid_alignment_coordinate(this.latlng)) return;
        var key = [target.generation, line.id, target.revision,
            this.latlng.lat.toFixed(7), this.latlng.lng.toFixed(7)].join(':');
        if (pending_station_builds.has(key) || line.stations.some(function(id) {
            var station=N_stations[id], point=station && station.active && station.marker.getLatLng();
            return point && point.lat.toFixed(7)===geo.latlng.lat.toFixed(7) &&
                point.lng.toFixed(7)===geo.latlng.lng.toFixed(7);
        })) return;
        pending_station_builds.set(key, target);
        var finished = false;
        var timeout = setTimeout(function () { complete(true, null); }, 2500);
        function complete(error, result) {
            if (finished) return;
            finished = true;
            clearTimeout(timeout);
            if (pending_station_builds.get(key) !== target) return;
            pending_station_builds.delete(key);
            if (!route_target_matches(target, line)) return;
            geo.name = '';
            geo.info = '';
            
            var ridership_add = 0.0;
            var ridership_mult = 1.0;

            var geocode_success = false;
            if (error) {
                if (DEBUG_MODE) console.warn("Reverse geocode unavailable; using local labels.");
            } else {
                var address = (result && result.address) ? result.address : {};
                var geocoded_name = address.Address || address.Match_addr || "";

                // Match_addr may include city/region after the street; keep the street part.
                if (!address.Address && geocoded_name.indexOf(",") !== -1) {
                    geocoded_name = geocoded_name.split(",")[0];
                }

                var city = address.City || "";

                if (geocoded_name.trim() !== "") {
                    geo.name = clean_address(geocoded_name);
                    geocode_success = true;
                }

                if (city && city !== "New York") {
                    var cleaned_city = clean_city(city);
                    if (cleaned_city) {
                        geo.name = geo.name
                            ? cleaned_city + " - " + geo.name
                            : cleaned_city;
                        geo.info += cleaned_city;
                    }
                }
            }
            var enc_boroughs = [];
            var enc_neighborhoods = [];

            var enc_landmarks = [];
            var neighborhood_in_station_name = false;
            
            var borough = "None";
            var neighborhood = "None";

            var neighborhood_layer = leafletPip.pointInLayer([geo.latlng.lng, geo.latlng.lat], neighborhoods, true);
            if (neighborhood_layer.length > 0) {
                enc_boroughs.push(neighborhood_layer[0].feature.properties.borough);
                enc_neighborhoods.push(neighborhood_layer[0].feature.properties.neighborhood);
            }

            if (enc_neighborhoods.length > 0) {
                var enc_borough = enc_boroughs[0];
                borough = enc_borough;
                var enc_neighborhood = enc_neighborhoods[0];
                neighborhood = enc_neighborhood;

                if (enc_borough != "Manhattan" && geo.name.match(/\d/g)) {
                    geo.name = enc_neighborhood + ' - ' + geo.name;
                    neighborhood_in_station_name = true;
                }

                for (var i = 0; i < enc_neighborhoods.length; i++) {
                    if ((ENC_NEIGHBORHOODS_ALWAYS_LABEL.indexOf(enc_neighborhoods[i]) != -1) && !neighborhood_in_station_name) {
                        geo.name = enc_neighborhoods[i] + ' - ' + geo.name;
                        neighborhood_in_station_name = true;
                    }
                    if ((ENC_NEIGHBORHOODS_ONLY_LABEL.indexOf(enc_neighborhoods[i]) != -1) && !neighborhood_in_station_name) {
                        geo.name = enc_neighborhoods[i];
                        neighborhood_in_station_name = true;
                    }
                    
                }

                if (!geocode_success) {
                    geo.name = enc_neighborhood;
                }
                // Always show borough, then neighborhood
                geo.info = enc_borough + '<br />' + enc_neighborhood;
            }
            var landmark_layer = leafletPip.pointInLayer([geo.latlng.lng, geo.latlng.lat], landmarks, true);
            if (landmark_layer.length > 0) {
                enc_landmarks.push(landmark_layer[0].feature.properties);
            }
            if (enc_landmarks.length > 0) {
                var landmark_name = enc_landmarks[0].name;
                if (!is_in_array(landmark_name, ENC_LANDMARKS_NEVER_LABEL)) {
                    if (ENC_LANDMARKS_ONLY_LABEL.indexOf(landmark_name) != -1 || geo.name.trim() === '') {
                        // Use the landmark by itself (avoids " - Landmark")
                        geo.name = landmark_name;
                    } else {
                        geo.name = geo.name + ' - ' + landmark_name;
                    }
                }
            }

            // Last resort: never create a station with no name
            if (geo.name.trim() === '') {
                geo.name = 'New Station';
            }

            geocode_to_station(geo, line, borough, neighborhood);
        }
        if (!navigator.onLine || !L.esri || !L.esri.Geocoding) complete(true, null);
        else {
            try { get_geocode_service().reverse().distance(500).latlng(this.latlng).run(complete); }
            catch (err) { complete(true, null); }
        }
    }
}

var geocode_service = null;
function get_geocode_service() {
    if (!geocode_service) {
        geocode_service = L.esri.Geocoding.geocodeService({
            url: "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer"
        });
    }
    return geocode_service;
}

function clean_address(addr) {
    addr = addr.replace(/(\d*-?\d*)\s/g, " ").trim().replace(/^[NWES]\s/g, "");
    addr = addr.replace("Plz", "Plaza");
    addr = addr.trim();
    return addr;
}

function clean_city(city) {
    city = city.replace(" Town of", "");
    city = city.replace(" Twp", "");
    city = city.trim();
    return city;
}