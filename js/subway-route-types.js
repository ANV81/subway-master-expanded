// Route categories are metadata, independent of the route's color or geometry.
// Keep the stored values stable for save-file compatibility.
var ROUTE_CATEGORY_LABELS = Object.freeze({
    subway: 'Subway / Rapid Transit',
    commuter_rail: 'Commuter Rail',
    light_rail: 'Light Rail',
    airtrain: 'AirTrain',
    unassigned: 'Needs category'
});

function valid_route_category(category) {
    return typeof category === 'string' &&
        Object.prototype.hasOwnProperty.call(ROUTE_CATEGORY_LABELS, category);
}

// The legacy sentinel remains valid in saved data, but is not an assignable
// route type. Only defined transit modes may be chosen in creation or editing.
function selectable_route_category(category) {
    return valid_route_category(category) && category !== 'unassigned';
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
    if (visited.has(line)) return 'unassigned';
    visited.add(line);
    var parent = route_category_parent(line);
    if (parent) return get_route_category(parent, visited);
    if (valid_route_category(line.category)) return line.category;
    return 'unassigned';
}

function route_category_label(line) {
    return ROUTE_CATEGORY_LABELS[get_route_category(line)];
}

function sync_route_categories() {
    N_lines.forEach(function (line) { line.category = get_route_category(line); });
}

function set_route_category(line, category) {
    if (!editable_line(line) || route_category_parent(line) || !selectable_route_category(category)) return false;
    var categoryChanged = get_route_category(line) !== category;
    line.category = category;
    sync_route_categories();
    if (categoryChanged) calculate_total_ridership();
    return true;
}

// Route appearance is independent of category. Retain the current shape when
// its label is unchanged; for a new label use the existing length rule.
function line_bullet_class(line, label) {
    if (label === bullet_text(line.html)) return /(?:^|\s)subway-line-long(?:\s|$)/.test(line.css) ? 'subway-line-long' : 'subway-line';
    return Array.from(label).length > 2 ? 'subway-line-long' : 'subway-line';
}

function encode_line_text(text) {
    return $('<div>').text(text).html();
}

// Main services may share a label or a background, but not both. Compare
// visible text (not HTML encoding) and the case-insensitive hex background.
// Text color, category and shape do not make a duplicate bullet distinct.
function bullet_identity(label, bg) {
    return JSON.stringify([String(label).trim().replace(/[ \t\r\n\f]+/g, ' ').normalize('NFC'), String(bg).toUpperCase()]);
}

function find_bullet_conflict(label, bg, exceptLine) {
    var key = bullet_identity(label, bg);
    return N_lines.find(function (line) {
        return line && line !== exceptLine && line.name !== 'N/A' && !looks_like_connector(line) &&
            bullet_identity(bullet_text(line.html), line.color_bg) === key;
    }) || null;
}

function bullet_conflict_message(line) {
    return 'Bullet already in use by ' + line.name + '. Choose different bullet text or background color.';
}

function route_bullet_group_key(line) {
    var main = route_category_parent(line) || line;
    return /^S-[1-4]$/.test(main.name) ?
        'shuttle:' + main.html + ' ' + main.color_bg + ' ' + main.color_text : 'line:' + main.id;
}

function update_line_button_appearance(button, line) {
    if (!line || line.name === 'N/A') return;
    var label = bullet_text(line.html);
    button.removeClass('subway-line subway-line-long').addClass(line_bullet_class(line, label));
    button.css({'background-color': line.color_bg, 'color': line.color_text});
    if (!button.hasClass('subway-shuttle-add')) button.children('.content').text(label);
    button.attr('title', line.name);
}

function sync_line_button_appearances() {
    $('#option-section-lines .subway-clickable[data-line-id]').each(function () {
        update_line_button_appearance($(this), find_line_by_id($(this).attr('data-line-id')));
    });
}

// Preserve the original palette ordering, but move recolored services and
// their branches to the correct color group for shared-track rendering.
function sync_line_color_groups() {
    var groups = N_line_group_defaults.map(function (g) { return new LineGroup(g.name, []); });
    var order = N_line_group_defaults.reduce(function (ids, g) { return ids.concat(g.lines); }, []);
    N_lines.forEach(function (line) { if (order.indexOf(line.id) === -1) order.push(line.id); });
    order.forEach(function (id) {
        var line = N_lines[id];
        if (!line || line.name === 'N/A') return;
        var color = line.color_bg.toUpperCase();
        var group = groups.find(function (g) { return g.name.toUpperCase() === color; });
        if (!group) { group = new LineGroup(color, []); groups.push(group); }
        group.add_line(id);
    });
    N_line_groups = groups;
}

function editable_line(line) {
    return is_user_added_line(line) && !looks_like_connector(line);
}

function has_editable_lines() {
    return Array.isArray(N_lines) && N_lines.some(editable_line);
}

function inherited_line_appearance(line) {
    var parent = route_category_parent(line);
    if (!parent) return;
    line.html = parent.html;
    line.css = parent.css;
    line.color_bg = parent.color_bg;
    line.color_text = parent.color_text;
    line.category = get_route_category(parent);
}

function sync_connector_appearances() {
    N_lines.forEach(inherited_line_appearance);
}

// Only display metadata can change. Names are stable identities for the
// connector references and other name-based lookups; never rewrite them here.
function apply_line_edit(line, values) {
    if (!editable_line(line)) return 'Only custom main lines can be edited.';
    if (!values || (values.name !== undefined && values.name !== line.name)) return 'Line names are locked.';
    var label = String(values.label || '').trim();
    var bg = String(values.bg || '').toUpperCase(), fg = String(values.fg || '').toUpperCase();
    var category = values.category;
    if (!label || (label !== bullet_text(line.html) && Array.from(label).length > 20)) return 'Enter bullet text of 1–20 characters.';
    if (!is_css_color(bg) || !is_css_color(fg)) return 'Enter valid six-digit hex colors.';
    if (!selectable_route_category(category)) return 'Choose a transit category.';
    // Existing saved duplicates are not rewritten or prevented from changing
    // unrelated metadata. Only an edit that introduces a collision is blocked.
    if (bullet_identity(label, bg) !== bullet_identity(bullet_text(line.html), line.color_bg)) {
        var conflict = find_bullet_conflict(label, bg, line);
        if (conflict) return bullet_conflict_message(conflict);
    }

    var colorChanged = bg !== line.color_bg.toUpperCase();
    var categoryChanged = get_route_category(line) !== category;
    if (label !== bullet_text(line.html)) {
        line.css = line_bullet_class(line, label);
        line.html = encode_line_text(label);
    }
    if (colorChanged || fg !== line.color_text.toUpperCase()) {
        line.color_bg = bg;
        line.color_text = fg;
    }
    line.category = category;
    sync_connector_appearances();
    sync_route_categories();
    if (colorChanged) { sync_line_color_groups(); redraw_all_lines(); }
    else if (trip_trace_is_open()) trip_trace_network_changed();
    refresh_line_controls();
    regenerate_popups();
    generate_route_diagram(N_active_line);
    if (categoryChanged) calculate_total_ridership();
    return null;
}

function fill_edit_line_list(preferredId) {
    var select = $('#edit-line-line'), previous = preferredId == null ? select.val() : String(preferredId);
    select.empty();
    N_lines.forEach(function (line) {
        if (!editable_line(line)) return;
        $('<option>').val(line.id).text(line.name + ' · ' + route_category_label(line)).appendTo(select);
    });
    if (!select.find('option').length) select.append($('<option>').val('').text('No custom main lines yet').prop('disabled', true).prop('selected', true));
    if (previous != null && select.find('option').filter(function () { return this.value === previous; }).length) select.val(previous);
    update_edit_line_selection();
}

function update_edit_line_preview() {
    var line = find_line_by_id($('#edit-line-line').val());
    if (!editable_line(line)) {
        $('#edit-line-preview-bullet').children('.content').text('?');
        return;
    }
    var label = $('#edit-line-bullet').val().trim();
    var bg = $('#edit-line-bg').val(), fg = $('#edit-line-text').val();
    var bullet = $('#edit-line-preview-bullet');
    bullet.removeClass('subway-line subway-line-long').addClass(line_bullet_class(line, label));
    bullet.css({'background-color': is_css_color(bg) ? bg : line.color_bg,
        'color': is_css_color(fg) ? fg : line.color_text});
    bullet.children('.content').text(label || '?');
}

function update_edit_line_selection() {
    var line = find_line_by_id($('#edit-line-line').val());
    var valid = editable_line(line);
    $('#edit-line-bullet').val(valid ? bullet_text(line.html) : '').prop('disabled', !valid);
    $('#edit-line-bg').val(valid ? line.color_bg : '').prop('disabled', !valid);
    $('#edit-line-text').val(valid ? line.color_text : '').prop('disabled', !valid);
    var category = valid ? get_route_category(line) : null;
    $('#edit-line-value').val(selectable_route_category(category) ? category : '')
        .prop('disabled', !valid);
    $('#edit-line-save').prop('disabled', !valid);
    var details = valid ? 'ID: ' + line.id + ' · ' + station_word(count_active_stations(line)) : '';
    if (valid) {
        var count = N_lines.filter(function (child) { return route_category_parent(child) === line; }).length;
        details += ' · ' + count + ' connector(s).';
    }
    $('#edit-line-details').text(details);
    $('#edit-line-message').text('');
    update_edit_line_preview();
}

function close_edit_line_panel() {
    $('#edit-line-panel').hide();
    $('#edit-line-message').text('');
    $('#edit-line-btn').attr('aria-expanded', 'false');
}

function open_edit_line_panel() {
    if (!has_editable_lines()) return;
    close_connector_panel();
    close_delete_line_panel();
    $('#custom-line-options').hide();
    N_custom_line_shown = false;
    var selected = route_category_parent(N_active_line) || N_active_line;
    fill_edit_line_list(selected && selected.id);
    $('#edit-line-panel').show();
    $('#edit-line-btn').attr('aria-expanded', 'true');
    $('#edit-line-line').focus();
    var section = $('#option-section-lines');
    // The complete editor is taller than the sidebar: start at the line
    // selector instead of jumping straight to the Update/Close buttons.
    var top = section.scrollTop() + $('#edit-line-panel').offset().top - section.offset().top;
    section.stop(true).animate({scrollTop: Math.max(0, top - 4)}, 250);
}

function refresh_edit_line_panel() {
    var available = has_editable_lines();
    $('#edit-line-btn').toggle(available);
    if (!available) { close_edit_line_panel(); return; }
    if ($('#edit-line-panel').css('display') !== 'none') fill_edit_line_list();
}

function submit_edit_line_panel() {
    var line = find_line_by_id($('#edit-line-line').val());
    var err = apply_line_edit(line, {
        label: $('#edit-line-bullet').val(),
        bg: $('#edit-line-bg').val(), fg: $('#edit-line-text').val(), category: $('#edit-line-value').val()
    });
    if (err) { $('#edit-line-message').text(err); return; }
    fill_edit_line_list(line.id);
    $('#edit-line-message').text('Updated ' + line.name + '.');
}

function initialize_edit_line_controls() {
    copy_game_button_look($('#edit-line-save'));
    copy_game_button_look($('#edit-line-cancel'));
    $('#edit-line-btn').on('click', function () {
        if ($('#edit-line-panel').css('display') === 'none') open_edit_line_panel();
        else close_edit_line_panel();
    }).on('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            $(this).trigger('click');
        }
    });
    $('#edit-line-line').on('change', update_edit_line_selection);
    $('#edit-line-bullet, #edit-line-bg, #edit-line-text').on('input', update_edit_line_preview);
    $('#edit-line-save').on('click', submit_edit_line_panel);
    $('#edit-line-cancel').on('click', close_edit_line_panel);
    $('#edit-line-panel').on('keydown keyup keypress', function (e) {
        e.stopPropagation();
        if (e.type === 'keydown' && e.key === 'Enter') { e.preventDefault(); submit_edit_line_panel(); }
        if (e.type === 'keydown' && e.key === 'Escape') close_edit_line_panel();
    }).on('click', function (e) { e.stopPropagation(); });
}
