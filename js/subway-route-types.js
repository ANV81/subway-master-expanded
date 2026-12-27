// Route categories are metadata, independent of the route's color or geometry.
// Keep the stored values stable for save-file compatibility.
var ROUTE_CATEGORY_LABELS = Object.freeze({
    subway: 'Subway / Rapid Transit',
    commuter_rail: 'Commuter Rail',
    light_rail: 'Light Rail',
    airtrain: 'AirTrain',
    unassigned: 'Unassigned'
});

function valid_route_category(category) {
    return typeof category === 'string' &&
        Object.prototype.hasOwnProperty.call(ROUTE_CATEGORY_LABELS, category);
}

function infer_route_category(name, html) {
    name = String(name || '').trim().toUpperCase();
    var label = String(html || '').trim().toUpperCase();
    if (!name || name === 'N/A') return 'unassigned';
    if (/AIR\s*TRAIN/.test(name) || /(?:✈|&#0*9992;|&#X0*2708;)/.test(name + ' ' + label) ||
        name === 'JFK EXPRESS') return 'airtrain';
    if (/^(?:PATH|SIRR)(?:$|-)/.test(name) || name === 'STATEN ISLAND RAILWAY') return 'subway';
    if (/\b(?:LINE|BRANCH)\b/.test(name) ||
        /^(?:NORTHEAST CORRIDOR|DINKY SHUTTLE)(?:$|-)/.test(name)) return 'commuter_rail';
    if (/^(?:[A-Z]|[0-9]+)$/.test(label) ||
        /^(?:[A-Z]|[0-9]+)(?:$|-)/.test(name)) return 'subway';
    if (/^H\s+[0-9]+(?:$|-)/.test(name) || /^[A-Z]{2,}(?:$|-)/.test(name)) return 'light_rail';
    return 'unassigned';
}

function route_category_parent(line) {
    // Built-in branches and user-created connectors both inherit the main type.
    if (!line || !(line.branch || line.is_connector) || typeof find_connector_parent !== 'function' ||
        !Array.isArray(N_lines)) return null;
    var parent = find_connector_parent(line);
    return parent && parent !== line && parent.name !== 'N/A' ? parent : null;
}

function get_route_category(line, visited) {
    if (!line || line.name === 'N/A') return 'unassigned';
    visited = visited || new Set();
    if (visited.has(line)) return infer_route_category(line.name, line.html);
    visited.add(line);
    var parent = route_category_parent(line);
    if (parent) return get_route_category(parent, visited);
    if (valid_route_category(line.category)) return line.category;
    return infer_route_category(line.name, line.html);
}

function route_category_label(line) {
    return ROUTE_CATEGORY_LABELS[get_route_category(line)];
}

function sync_route_categories() {
    N_lines.forEach(function (line) { line.category = get_route_category(line); });
}

function set_route_category(line, category) {
    if (!line || line.name === 'N/A' || route_category_parent(line) || !valid_route_category(category)) return false;
    line.category = category;
    sync_route_categories();
    return true;
}

function refresh_route_category_panel(line) {
    var panel = $('#route-category-panel');
    var selected = line && line.name !== 'N/A';
    panel.prop('hidden', !selected);
    if (!selected) return;
    var parent = route_category_parent(line);
    $('#route-category-name').text(line.name);
    $('#route-category-select').val(get_route_category(line)).prop('disabled', !!parent);
    $('#route-category-note').text(parent ? 'Inherited from ' + parent.name : '').prop('hidden', !parent);
}

function initialize_route_category_controls() {
    $('#route-category-select').on('change', function () {
        if (set_route_category(N_active_line, this.value) && trip_trace_is_open()) {
            trip_trace_refresh_services();
        }
        refresh_route_category_panel(N_active_line);
    });
    refresh_route_category_panel(N_active_line);
}
