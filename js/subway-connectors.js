// subway-connectors.js  (v9)
// Connectors created with "Add Line Connector" use the unused "N/A" slots 49-96.
// - Label lookups skip connectors (delete-bullet fix); connector buttons are inline-block.
// - Connectors YOU create go in #custom-connector-group, right after #custom-lines.
//   Built-in connectors (A Euclid, 5 Nereid, AirTrains) stay in #connector-group.
// - v9: your custom lines (#custom-lines) AND your connectors (#custom-connector-group)
//   are hidden until "Show Additional Lines" is clicked, and an EMPTY group is never shown.
//   This is done with CSS rules (!important) because the game's own code calls
//   $("#custom-lines").show() whenever a custom line is added, and the game's
//   Show button calls $(".subway-hidden").show() on every hidden group, even empty ones.
// - "Delete Line" deletes only custom lines/connectors; hidden until one exists.
var CONNECTOR_FIRST_ID = 49;
var CONNECTOR_LAST_ID = 96;

function find_line_by_id(id) {
  id = parseInt(id, 10);
  for (var i = 0; i < N_lines.length; i++) {
    if (N_lines[i] && N_lines[i].id === id) return N_lines[i];
  }
  return null;
}

function is_connector(line) { return !!(line && line.is_connector); }

function find_connector_parent(line) {
  if (line.connector_parent) {
    var p = find_line_by_name(line.connector_parent, 1);
    if (p && p !== line) return p;
  }
  var best = null;
  for (var i = 0; i < N_lines.length; i++) {
    var c = N_lines[i];
    if (!c || c === line || c.name == 'N/A' || is_connector(c)) continue;
    if (line.name.indexOf(c.name + '-') === 0) {
      if (!best || c.name.length > best.name.length) best = c;
    }
  }
  return best;
}

function looks_like_connector(line) { return is_connector(line) || !!find_connector_parent(line); }

function is_created_connector(line) {
  return !!(line && line.id >= CONNECTOR_FIRST_ID && line.id <= CONNECTOR_LAST_ID &&
    line.name != 'N/A' && looks_like_connector(line));
}

function mark_as_connector(line) {
  var p = find_connector_parent(line);
  line.branch = true;
  line.is_connector = true;
  if (p) line.connector_parent = p.name;
  return p;
}

function connectors_refresh_popups() {
  if (typeof regenerate_popups === 'function' && N_active_line) {
    try { regenerate_popups(); }
    catch (err) { console.warn('Connectors: regenerate_popups error (ignored):', err); }
  }
}

function add_connector_to_group(connector, parent) {
  if (typeof N_line_groups === 'undefined' || !N_line_groups) return false;
  for (var g = 0; g < N_line_groups.length; g++) {
    var group = N_line_groups[g];
    for (var key in group) {
      var val = group[key];
      if (Array.isArray(val) && val.indexOf(parent.id) !== -1) {
        if (val.indexOf(connector.id) === -1) val.push(connector.id);
        return true;
      }
    }
  }
  try {
    N_line_groups.push(new LineGroup(parent.color_bg, [parent.id, connector.id]));
    return true;
  } catch (err) {
    console.warn('Connectors: could not create a line group for ' + parent.name, err);
    return false;
  }
}

function redraw_all_lines() {
  try {
    for (var j = 0; j < N_lines.length; j++) N_lines[j].generate_draw_map();
    for (j = 0; j < N_lines.length; j++) N_lines[j].draw();
    if (typeof station_layer !== 'undefined') station_layer.bringToFront();
  } catch (err) {
    console.warn('Connectors: redraw error (ignored):', err);
  }
}

function copy_game_button_look(target) {
  var src = document.getElementById('add-connector-btn');
  if (!src || !target || !target.length) return;
  var cs = window.getComputedStyle(src);
  var props = ['background-color', 'color', 'font-family', 'font-size', 'font-weight',
    'box-shadow', 'text-transform', 'letter-spacing'];
  ['top', 'right', 'bottom', 'left'].forEach(function (s) {
    props.push('padding-' + s, 'border-' + s + '-width', 'border-' + s + '-style', 'border-' + s + '-color');
  });
  ['top-left', 'top-right', 'bottom-left', 'bottom-right'].forEach(function (c) {
    props.push('border-' + c + '-radius');
  });
  props.forEach(function (p) { target.css(p, cs.getPropertyValue(p)); });
}

// ---------- v9: visibility of YOUR lines + YOUR connectors ----------
// Reads the game's own Show/Hide state (variable in subway-main.js, or the button text).
function extras_shown() {
  if (typeof additional_lines_shown !== 'undefined') return !!additional_lines_shown;
  return /^\s*Hide/i.test($('#add-lines').text());
}

// Removes stray whitespace so the CSS ":empty" rule works on a truly empty group.
function strip_blank_text(el) {
  if (!el) return;
  for (var i = el.childNodes.length - 1; i >= 0; i--) {
    var n = el.childNodes[i];
    if ((n.nodeType === 3 && !/\S/.test(n.nodeValue)) || n.nodeType === 8) el.removeChild(n);
  }
}

function update_user_group_visibility() {
  strip_blank_text(document.getElementById('custom-lines'));
  strip_blank_text(document.getElementById('custom-connector-group'));
  $('body').toggleClass('bns-extras-shown', extras_shown());
}

// Kept so older calls still work.
function update_custom_connector_group() { update_user_group_visibility(); }

function ensure_custom_connector_group() {
  var g = $('#custom-connector-group');
  if (!g.length) g = $('<div id="custom-connector-group" class="subway-line-group subway-hidden"></div>');
  var anchor = $('#custom-lines');
  if (anchor.length) {
    if (!g.prev().is(anchor)) g.insertAfter(anchor);
  } else if (!g.parent().length) {
    if ($('#connector-group').length) g.insertAfter('#connector-group');
    else g.prependTo('#option-section-lines');
  }
  return g;
}

function all_connector_buttons() {
  return $('#connector-group [data-connector], #custom-connector-group [data-connector]');
}

function button_line_id(el) {
  var v = $(el).attr('data-line-id');
  if (v === undefined && el.id && el.id.indexOf('subway-connector-') === 0) v = el.id.substring(17);
  return parseInt(v, 10);
}

function move_created_connectors_out_of_builtin() {
  var stray = $('#connector-group').children().filter(function () {
    var is_created = $(this).attr('data-connector') !== undefined ||
      (this.id && this.id.indexOf('subway-connector-') === 0);
    if (!is_created) return false;
    var id = button_line_id(this);
    return isNaN(id) || id >= CONNECTOR_FIRST_ID;
  });
  if (!stray.length) return;
  var g = ensure_custom_connector_group();
  stray.each(function () {
    g.append(this);
    this.style.display = 'inline-block';
  });
  sort_custom_connector_buttons();
  update_user_group_visibility();
}

function sort_custom_connector_buttons() {
  var g = $('#custom-connector-group');
  if (!g.length) return;
  var btns = g.children('[data-connector]').get();
  if (btns.length < 2) return;
  var keyed = btns.map(function (el) {
    var l = find_line_by_id(button_line_id(el));
    var p = l ? find_connector_parent(l) : null;
    return { el: el, a: p ? p.id : 9999, b: l ? l.id : 9999 };
  });
  keyed.sort(function (x, y) { return (x.a - y.a) || (x.b - y.b); });
  for (var i = 0; i < keyed.length; i++) {
    if (btns[i] !== keyed[i].el) { keyed.forEach(function (k) { g.append(k.el); }); return; }
  }
}

function add_connector_button(line) {
  var id = 'subway-connector-' + line.id;
  var old = $('[id="' + id + '"]');
  var was_selected = old.hasClass('subway-selected');
  old.remove();
  var css_class = line.css || 'subway-line';
  var btn = $('<div class="' + css_class + ' subway-clickable tooltip">' +
    '<div class="height_fix"></div><div class="content"></div>' +
    '<span class="tooltiptext info"></span></div>');
  btn.attr('id', id);
  btn.attr('data-connector', line.name);
  btn.attr('data-line-id', line.id);
  btn.css({ 'background-color': line.color_bg, 'color': line.color_text });
  btn.find('.content').html(line.html);
  btn.find('.tooltiptext').text(line.name + ' Connector');
  if (was_selected) btn.addClass('subway-selected');
  ensure_custom_connector_group().append(btn);
  btn.css('display', 'inline-block');
  sort_custom_connector_buttons();
  update_user_group_visibility();
}

function fix_connector_button_display() {
  all_connector_buttons().each(function () {
    if (this.style.display === 'block') this.style.display = 'inline-block';
  });
}

function sync_connector_buttons() {
  if (typeof N_lines === 'undefined' || !N_lines) return;
  ensure_custom_connector_group();
  move_created_connectors_out_of_builtin();
  $('#custom-connector-group [data-connector]').each(function () {
    var l = find_line_by_id(button_line_id(this));
    if (!l || !is_created_connector(l) || l.name !== $(this).attr('data-connector')) $(this).remove();
  });
  for (var i = CONNECTOR_FIRST_ID; i <= CONNECTOR_LAST_ID && i < N_lines.length; i++) {
    var l = N_lines[i];
    if (!is_created_connector(l)) continue;
    if (!is_connector(l)) {
      var p = mark_as_connector(l);
      if (p) add_connector_to_group(l, p);
    }
    var btn = $('[id="subway-connector-' + l.id + '"]');
    if (btn.length !== 1 || !btn.parent().is('#custom-connector-group')) add_connector_button(l);
  }
  sort_custom_connector_buttons();
  update_user_group_visibility();
}

function rebuild_connector_buttons() {
  all_connector_buttons().filter(function () {
    var id = button_line_id(this);
    return isNaN(id) || id >= CONNECTOR_FIRST_ID;
  }).remove();
  for (var i = CONNECTOR_FIRST_ID; i <= CONNECTOR_LAST_ID; i++) {
    var l = N_lines[i];
    if (!l || l.name == 'N/A') continue;
    var parent = find_connector_parent(l);
    if (!parent) continue;
    mark_as_connector(l);
    add_connector_to_group(l, parent);
    add_connector_button(l);
  }
  redraw_all_lines();
  update_delete_line_button();
  update_user_group_visibility();
}

function make_connector(parent, suffix) {
  if (!parent) return 'Pick a line.';
  if (looks_like_connector(parent)) return '"' + parent.name + '" is a connector. Pick its main line instead.';
  suffix = (suffix || '').trim();
  if (!suffix) return 'Enter a connector name.';
  var name = parent.name + '-' + suffix;
  if (find_line_by_name(name, 1)) return '"' + name + '" already exists.';
  var slot = null;
  for (var i = CONNECTOR_FIRST_ID; i <= CONNECTOR_LAST_ID; i++) {
    var l = N_lines[i];
    if (l && l.name == 'N/A' && (!l.stations || l.stations.length == 0)) { slot = l; break; }
  }
  if (!slot) return 'No free line slots left.';
  slot.name = name;
  slot.html = parent.html;
  slot.css = parent.css;
  slot.color_bg = parent.color_bg;
  slot.color_text = parent.color_text;
  slot.branch = true;
  slot.is_connector = true;
  slot.connector_parent = parent.name;
  add_connector_to_group(slot, parent);
  add_connector_button(slot);
  redraw_all_lines();
  update_delete_line_button();
  update_user_group_visibility();
  return null;
}

function add_panel_styles() {
  if ($('#connector-panel-style').length) return;
  $('<style id="connector-panel-style">').text(
    '#connector-panel, #delete-line-panel { margin: 6px 0; padding: 8px; border: none; border-radius: 4px; color: #fff;' +
    '  background: transparent; font-size: 13px; box-sizing: border-box; }' +
    '#connector-panel .cp-row, #delete-line-panel .cp-row { margin-bottom: 4px; }' +
    '#connector-panel label, #delete-line-panel label { display: block; font-weight: bold; margin-bottom: 2px; }' +
    '#connector-panel select, #connector-panel input, #delete-line-panel select { width: 50%; box-sizing: border-box; padding: 3px; background: transparent; color: #fff; border: 1px solid #ddd; }' +
    '#connector-panel input::placeholder { color: #ccc; }' +
    '#connector-panel option, #delete-line-panel option, #delete-line-panel optgroup { background: #333; color: #fff; }' +
    '#connector-preview, #delete-line-preview { color: #ddd; margin-bottom: 4px; }' +
    '#connector-message, #delete-line-message { margin-bottom: 4px; }' +
    '#connector-preview:empty, #connector-message:empty, #delete-line-preview:empty, #delete-line-message:empty { display: none; }' +
    '#connector-message.cp-error, #delete-line-message.cp-error { color: #c00; }' +
    '#connector-message.cp-ok, #delete-line-message.cp-ok { color: #080; }' +
    '#connector-panel .cp-buttons button, #delete-line-panel .cp-buttons button { margin-right: 4px; cursor: pointer; }' +
    '#connector-group [data-connector][style*="display: block"] { display: inline-block !important; }' +
    '#custom-connector-group [data-connector] { display: inline-block !important; }' +
    // v9 visibility rules: hidden unless "Show Additional Lines" is on, and never shown when empty.
    'body:not(.bns-extras-shown) #custom-lines, body:not(.bns-extras-shown) #custom-connector-group,' +
    ' #custom-lines:empty, #custom-connector-group:empty { display: none !important; }' +
    'body.bns-extras-shown #custom-lines:not(:empty), body.bns-extras-shown #custom-connector-group:not(:empty) { display: inline-block !important; }'
  ).appendTo('head');
}

function build_connector_panel() {
  if ($('#connector-panel').length) return;
  add_panel_styles();
  var panel = $(
    '<div id="connector-panel" style="display:none">' +
      '<div class="cp-row"><label for="connector-parent">Line</label>' +
      '<select id="connector-parent"></select></div>' +
      '<div class="cp-row"><label for="connector-suffix">Connector name</label>' +
      '<input id="connector-suffix" type="text" placeholder="e.g. Dyre" maxlength="40"></div>' +
      '<div id="connector-preview"></div>' +
      '<div id="connector-message"></div>' +
      '<div class="cp-buttons"><button type="button" id="connector-create">Create</button></div>' +
    '</div>'
  );
  if ($('#additional-options').length) $('#additional-options').append(panel);
  else $('#add-connector-btn').after(panel);
  copy_game_button_look($('#connector-create'));
  panel.on('keydown keyup keypress', function (e) {
    e.stopPropagation();
    if (e.type === 'keydown' && e.key === 'Enter') { e.preventDefault(); submit_connector_panel(); }
    if (e.type === 'keydown' && e.key === 'Escape') { close_connector_panel(); }
  });
  panel.on('click', function (e) { e.stopPropagation(); });
  $('#connector-parent').on('change', update_connector_preview);
  $('#connector-suffix').on('input', update_connector_preview);
  $('#connector-create').on('click', submit_connector_panel);
}

function fill_connector_parent_list() {
  var sel = $('#connector-parent');
  var prev = sel.val();
  sel.empty();
  for (var i = 0; i < N_lines.length; i++) {
    var l = N_lines[i];
    if (!l || l.name == 'N/A' || looks_like_connector(l)) continue;
    $('<option>').val(l.id).text(l.name).appendTo(sel);
  }
  if (prev && sel.find('option[value="' + prev + '"]').length) sel.val(prev);
}

function set_connector_message(text, ok) {
  $('#connector-message').text(text || '').toggleClass('cp-ok', !!ok).toggleClass('cp-error', !ok);
}

function update_connector_preview() {
  var parent = find_line_by_id($('#connector-parent').val());
  var suffix = ($('#connector-suffix').val() || '').trim();
  $('#connector-preview').text(parent && suffix ? 'Will create: ' + parent.name + '-' + suffix : '');
  set_connector_message('');
}

function open_connector_panel() {
  close_delete_line_panel();
  fill_connector_parent_list();
  $('#connector-suffix').val('');
  update_connector_preview();
  $('#connector-panel').show();
  $('#connector-suffix').focus();
}

function close_connector_panel() { $('#connector-panel').hide(); }

function toggle_connector_panel() {
  if ($('#connector-panel').is(':visible')) close_connector_panel();
  else open_connector_panel();
}

function submit_connector_panel() {
  var parent = find_line_by_id($('#connector-parent').val());
  var suffix = $('#connector-suffix').val();
  var err = make_connector(parent, suffix);
  if (err) { set_connector_message(err, false); return; }
  var name = parent.name + '-' + suffix.trim();
  $('#connector-suffix').val('').focus();
  $('#connector-preview').text('');
  set_connector_message('Created ' + name + '.' + (extras_shown() ? '' : ' Click "Show Additional Lines" to see its button.'), true);
}

var delete_line_pending_id = null;

function line_kind(line) {
  if (!line || line.name == 'N/A' || line.id < CONNECTOR_FIRST_ID) return 'builtin';
  if (looks_like_connector(line)) return 'connector';
  return 'custom';
}

function is_user_added_line(line) { return line_kind(line) !== 'builtin'; }

function has_user_added_lines() {
  if (typeof N_lines === 'undefined' || !N_lines) return false;
  for (var i = CONNECTOR_FIRST_ID; i < N_lines.length; i++) {
    if (is_user_added_line(N_lines[i])) return true;
  }
  return false;
}

function update_delete_line_button() {
  var btn = $('#delete-line-btn');
  if (!btn.length) return;
  var show = false;
  try { show = has_user_added_lines(); } catch (err) { show = false; }
  if (show) {
    if (!btn.is(':visible')) btn.show();
  } else {
    if (btn.is(':visible') || btn.css('display') !== 'none') btn.hide();
    if ($('#delete-line-panel').is(':visible')) close_delete_line_panel();
  }
}

function count_active_stations(line) {
  var n = 0;
  for (var i = 0; i < line.stations.length; i++) {
    var st = N_stations[line.stations[i]];
    if (st && st.active) n++;
  }
  return n;
}

function station_word(n) { return n + (n === 1 ? ' station' : ' stations'); }

function connectors_of(line) {
  var list = [];
  for (var i = CONNECTOR_FIRST_ID; i < N_lines.length; i++) {
    var c = N_lines[i];
    if (!c || c === line || c.name == 'N/A') continue;
    if (looks_like_connector(c) && find_connector_parent(c) === line) list.push(c);
  }
  return list;
}

function clear_line_stations(line) {
  var kept = [];
  var ids = line.stations.slice(0);
  for (var i = 0; i < ids.length; i++) {
    var sid = ids[i];
    var st = N_stations[sid];
    if (!st) continue;
    var others = st.lines.filter(function (id) {
      return id !== line.id && N_lines[id] && N_lines[id].stations.indexOf(sid) !== -1;
    });
    if (others.length === 0) {
      if (st.active) st.del();
    } else {
      var pos = line.stations.indexOf(sid);
      if (pos > -1) line.stations.splice(pos, 1);
      var lpos = st.lines.indexOf(line.id);
      if (lpos > -1) st.lines.splice(lpos, 1);
      kept.push(sid);
    }
  }
  line.stations = [];
  line.draw_map = [];
  line.control_points = [];
  return kept;
}

function remove_line_from_groups(line) {
  if (typeof N_line_groups === 'undefined' || !N_line_groups) return;
  for (var g = 0; g < N_line_groups.length; g++) {
    var lines = N_line_groups[g].lines;
    if (!Array.isArray(lines)) continue;
    var pos;
    while ((pos = lines.indexOf(line.id)) !== -1) lines.splice(pos, 1);
  }
}

function remove_line_button(line, kind) {
  if (kind === 'connector') {
    all_connector_buttons().filter('[data-line-id="' + line.id + '"]').remove();
    return;
  }
  var html = line.html;
  $('#custom-lines .subway-clickable').filter(function () {
    if ($(this).attr('data-connector')) return false;
    return $(this).children('.content').html() === html || $(this).children('.content').text() === html;
  }).remove();
}

function reset_line_slot(line) {
  line.name = 'N/A';
  line.html = 'N/A';
  line.css = 'subway-line-long';
  line.color_bg = '#808183';
  line.color_text = '#FFFFFF';
  line.branch = false;
  line.is_connector = false;
  line.connector_parent = null;
}

function redraw_after_delete() {
  var j;
  for (j = 0; j < N_lines.length; j++) {
    try { N_lines[j].generate_draw_map(); N_lines[j].generate_control_points(); }
    catch (err) { console.warn('Delete line: redraw prep error on ' + N_lines[j].name + ' (ignored):', err); }
  }
  for (j = 0; j < N_lines.length; j++) {
    try { N_lines[j].draw(); }
    catch (err) { console.warn('Delete line: draw error on ' + N_lines[j].name + ' (ignored):', err); }
  }
  if (typeof station_layer !== 'undefined') station_layer.bringToFront();
}

function select_default_line() {
  N_active_line = find_line_by_name('A');
  $('.subway-clickable').removeClass('subway-selected');
  $('#option-section-lines .subway-clickable').filter(function () {
    return !this.id && !$(this).attr('data-connector') && $(this).children('.content').text() === 'A';
  }).first().addClass('subway-selected');
}

function delete_line(line) {
  if (!is_user_added_line(line)) return null;
  var kind = line_kind(line);
  var name = line.name;
  var targets = [{ line: line, kind: kind }];
  if (kind === 'custom') {
    connectors_of(line).forEach(function (c) { targets.push({ line: c, kind: 'connector' }); });
  }
  var kept = [];
  for (var i = 0; i < targets.length; i++) {
    var t = targets[i];
    kept = kept.concat(clear_line_stations(t.line));
    remove_line_button(t.line, t.kind);
    remove_line_from_groups(t.line);
    reset_line_slot(t.line);
  }
  update_user_group_visibility();
  redraw_after_delete();
  if (typeof calculate_ridership === 'function' && typeof RIDERSHIP_NOCHANGE !== 'undefined') {
    for (var k = 0; k < kept.length; k++) {
      try { calculate_ridership(kept[k], RIDERSHIP_NOCHANGE); } catch (err) { }
    }
  }
  if (!N_active_line || N_active_line.name === 'N/A') select_default_line();
  if (typeof map !== 'undefined' && map.closePopup) map.closePopup();
  connectors_refresh_popups();
  if (N_active_line) generate_route_diagram(N_active_line);
  if (typeof calculate_total_ridership === 'function') calculate_total_ridership();
  if (targets.length > 1) return 'Deleted ' + name + ' and ' + (targets.length - 1) + ' connector(s).';
  return 'Deleted ' + name + '.';
}

function build_delete_line_panel() {
  if ($('#delete-line-panel').length) return;
  add_panel_styles();
  if (!$('#delete-line-btn').length) {
    $('<div id="delete-line-btn" class="game-button" style="display:none">Delete Line</div>').insertAfter('#add-connector-btn');
  }
  var panel = $(
    '<div id="delete-line-panel" style="display:none">' +
      '<div class="cp-row"><label for="delete-line-select">Custom line or connector</label>' +
      '<select id="delete-line-select"></select></div>' +
      '<div id="delete-line-preview"></div>' +
      '<div id="delete-line-message"></div>' +
      '<div class="cp-buttons">' +
        '<button type="button" id="delete-line-go">Delete</button>' +
        '<button type="button" id="delete-line-cancel" style="display:none">Cancel</button>' +
      '</div>' +
    '</div>'
  );
  if ($('#additional-options').length) $('#additional-options').append(panel);
  else $('#delete-line-btn').after(panel);
  copy_game_button_look($('#delete-line-go'));
  copy_game_button_look($('#delete-line-cancel'));
  panel.on('keydown keyup keypress', function (e) {
    e.stopPropagation();
    if (e.type === 'keydown' && e.key === 'Enter') { e.preventDefault(); submit_delete_line_panel(); }
    if (e.type === 'keydown' && e.key === 'Escape') { close_delete_line_panel(); }
  });
  panel.on('click', function (e) { e.stopPropagation(); });
  $('#delete-line-select').on('change', update_delete_line_preview);
  $('#delete-line-go').on('click', submit_delete_line_panel);
  $('#delete-line-cancel').on('click', function () { reset_delete_confirm(); set_delete_line_message(''); });
  $('#delete-line-btn').on('click', toggle_delete_line_panel);
}

function fill_delete_line_list() {
  var sel = $('#delete-line-select');
  var prev = sel.val();
  sel.empty();
  var groups = { custom: $('<optgroup label="Custom lines">'), connector: $('<optgroup label="Connectors">') };
  var any = false;
  for (var i = 0; i < N_lines.length; i++) {
    var l = N_lines[i];
    if (!is_user_added_line(l)) continue;
    $('<option>').val(l.id).text(l.name + ' (' + station_word(count_active_stations(l)) + ')').appendTo(groups[line_kind(l)]);
    any = true;
  }
  ['custom', 'connector'].forEach(function (k) { if (groups[k].children().length) groups[k].appendTo(sel); });
  if (!any) {
    $('<option>').val('').text('No custom lines or connectors yet').prop('disabled', true).prop('selected', true).appendTo(sel);
  }
  $('#delete-line-go').prop('disabled', !any);
  if (prev && sel.find('option[value="' + prev + '"]').length) sel.val(prev);
  else if (N_active_line && sel.find('option[value="' + N_active_line.id + '"]').length) sel.val(N_active_line.id);
}

function set_delete_line_message(text, ok) {
  $('#delete-line-message').text(text || '').toggleClass('cp-ok', !!ok).toggleClass('cp-error', !ok);
}

function reset_delete_confirm() {
  delete_line_pending_id = null;
  $('#delete-line-go').text('Delete');
  $('#delete-line-cancel').hide();
}

function update_delete_line_preview() {
  reset_delete_confirm();
  set_delete_line_message('');
  var line = find_line_by_id($('#delete-line-select').val());
  if (!line || !is_user_added_line(line)) { $('#delete-line-preview').text(''); return; }
  var n = count_active_stations(line);
  var text;
  if (line_kind(line) === 'connector') {
    text = 'Deletes connector ' + line.name + ' (' + station_word(n) + ') and its button. Its main line stays.';
  } else {
    text = 'Deletes ' + line.name + ' (' + station_word(n) + ') and its button.';
    var conns = connectors_of(line);
    if (conns.length) text += ' Also deletes its connectors: ' + conns.map(function (c) { return c.name; }).join(', ') + '.';
  }
  text += ' Stations not on any other line are deleted too.';
  $('#delete-line-preview').text(text);
}

function open_delete_line_panel() {
  close_connector_panel();
  fill_delete_line_list();
  update_delete_line_preview();
  $('#delete-line-panel').show();
  $('#delete-line-select').focus();
  $('#option-section-lines').animate({scrollTop: $('#option-section-lines').prop('scrollHeight')}, 500);
}

function close_delete_line_panel() {
  reset_delete_confirm();
  $('#delete-line-panel').hide();
}

function toggle_delete_line_panel() {
  if ($('#delete-line-panel').is(':visible')) close_delete_line_panel();
  else open_delete_line_panel();
}

function submit_delete_line_panel() {
  var line = find_line_by_id($('#delete-line-select').val());
  if (!line) { set_delete_line_message('Pick a custom line or connector.', false); return; }
  if (!is_user_added_line(line)) {
    reset_delete_confirm();
    set_delete_line_message('Only custom lines and connectors can be deleted.', false);
    return;
  }
  if (delete_line_pending_id !== line.id) {
    delete_line_pending_id = line.id;
    $('#delete-line-go').text('Confirm');
    $('#delete-line-cancel').show();
    set_delete_line_message('Are you sure? This cannot be undone, so save first if unsure. Click Confirm to delete ' + line.name + '.', false);
    return;
  }
  var msg;
  try { msg = delete_line(line); }
  catch (err) {
    console.error('Delete line failed:', err);
    reset_delete_confirm();
    set_delete_line_message('Something went wrong. Check the Console (F12).', false);
    return;
  }
  reset_delete_confirm();
  fill_delete_line_list();
  update_delete_line_preview();
  if (msg) set_delete_line_message(msg, true);
  else set_delete_line_message('Only custom lines and connectors can be deleted.', false);
  update_delete_line_button();
}

$(function () {
  add_panel_styles();
  ensure_custom_connector_group();
  update_user_group_visibility();
  build_connector_panel();
  build_delete_line_panel();
  $('#add-connector-btn').on('click', toggle_connector_panel);
  rebuild_connector_buttons();
  move_created_connectors_out_of_builtin();
  update_delete_line_button();

  // Runs right after the game's own Show/Hide handler: follow its state.
  $('#add-lines').on('click', function () {
    update_user_group_visibility();
    setTimeout(function () { update_user_group_visibility(); fix_connector_button_display(); }, 0);
  });

  var builtin = document.getElementById('connector-group');
  if (builtin && window.MutationObserver) {
    new MutationObserver(function () {
      try { move_created_connectors_out_of_builtin(); } catch (err) { }
    }).observe(builtin, { childList: true });
  }

  setInterval(function () {
    try { sync_connector_buttons(); } catch (err) { console.warn('Connectors: sync error (ignored):', err); }
    update_delete_line_button();
    fix_connector_button_display();
    update_user_group_visibility();
  }, 1000);
});

$(function () {
  if (typeof load_game_json !== 'function') return;
  var original_load_game_json = load_game_json;
  window.load_game_json = function () {
    var result = original_load_game_json.apply(this, arguments);
    try { sync_connector_buttons(); } catch (err) { console.warn('Connectors: sync after load failed (ignored):', err); }
    update_delete_line_button();
    update_user_group_visibility();
    return result;
  };
});

$(function () {
  if (typeof add_custom_line_selector !== 'function') return;
  var original_add_custom_line_selector = add_custom_line_selector;
  window.add_custom_line_selector = function (custom_line_name) {
    if (custom_line_name == 'N/A') return;
    var result = original_add_custom_line_selector.apply(this, arguments);
    ensure_custom_connector_group();
    update_user_group_visibility();
    update_delete_line_button();
    setTimeout(update_delete_line_button, 0);
    return result;
  };
});

$(function () {
  window.find_line_by_html = function (html) {
    var fallback = null;
    for (var i = 0; i < N_lines.length; i++) {
      var l = N_lines[i];
      if (!l || l.html != html) continue;
      if (!looks_like_connector(l)) return l;
      if (!fallback) fallback = l;
    }
    return fallback;
  };
  console.log('Connectors v9 loaded: your lines + connectors stay hidden until Show Additional Lines; empty groups never show.');
});

$(function () {
  if (typeof line_select_click_handler !== 'function') {
    console.warn('Connectors: line_select_click_handler not found.');
    return;
  }
  var original_line_select_click_handler = line_select_click_handler;
  line_select_click_handler = function (el) {
    var connector_id = el.attr('data-line-id');
    if (!el.attr('data-connector') || connector_id === undefined) {
      var result = original_line_select_click_handler(el);
      if (is_connector(N_active_line)) {
        var parent = find_connector_parent(N_active_line);
        if (parent) {
          N_active_line = parent;
          connectors_refresh_popups();
          generate_route_diagram(N_active_line);
        }
      }
      return result;
    }
    var line = find_line_by_id(connector_id);
    if (!line) {
      console.warn('Connectors: no line with id ' + connector_id);
      return original_line_select_click_handler(el);
    }
    try { original_line_select_click_handler(el); }
    catch (err) { console.warn('Connectors: original handler error (ignored):', err); }
    N_active_line = line;
    $('.subway-selected').removeClass('subway-selected');
    el.addClass('subway-selected');
    connectors_refresh_popups();
    generate_route_diagram(N_active_line);
  };
});
