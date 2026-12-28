// The color square uses HSV: horizontal saturation, vertical brightness.
// The hue slider changes the underlying color independently.
function custom_color_hex_to_hsv(hex, fallbackHue) {
    var r = parseInt(hex.slice(1, 3), 16) / 255;
    var g = parseInt(hex.slice(3, 5), 16) / 255;
    var b = parseInt(hex.slice(5, 7), 16) / 255;
    var max = Math.max(r, g, b);
    var delta = max - Math.min(r, g, b);
    var hue = fallbackHue || 0;
    if (delta) {
        if (max === r) hue = 60 * ((g - b) / delta);
        else if (max === g) hue = 60 * ((b - r) / delta + 2);
        else hue = 60 * ((r - g) / delta + 4);
        hue = (hue + 360) % 360;
    }
    return { h: hue, s: max ? delta / max : 0, v: max };
}

function custom_color_hsv_to_hex(hsv) {
    var hue = ((hsv.h % 360) + 360) % 360 / 60;
    var chroma = hsv.v * hsv.s;
    var x = chroma * (1 - Math.abs(hue % 2 - 1));
    var m = hsv.v - chroma;
    var rgb = [[chroma, x, 0], [x, chroma, 0], [0, chroma, x],
        [0, x, chroma], [x, 0, chroma], [chroma, 0, x]][Math.floor(hue)];
    return '#' + rgb.map(function (channel) {
        return Math.round((channel + m) * 255).toString(16).padStart(2, '0').toUpperCase();
    }).join('');
}

function close_custom_line_color_pickers() {
    $('.custom-line-picker').prop('hidden', true);
    $('.custom-line-picker-toggle').attr('aria-expanded', 'false');
}

var CUSTOM_COLOR_SLOT_COUNTS = Object.freeze({ background: 8, text: 4 });

function read_custom_color_slots(key, count) {
    var saved = [];
    try {
        var value = JSON.parse(localStorage.getItem(key));
        if (Array.isArray(value)) saved = value;
    } catch (error) { /* Storage may be disabled or contain stale data. */ }
    return Array.from({ length: count }, function (_, index) {
        return typeof saved[index] === 'string' ? normalize_custom_line_color(saved[index]) : null;
    });
}

function initialize_custom_line_picker(input, panel, palette) {
    var toggle = $('[aria-controls="' + panel.attr('id') + '"]');
    var chip = toggle.find('.custom-line-picker-chip');
    var hsv = { h: 0, s: 0, v: 1 };
    var fromPicker = false;
    var activePointer = null;
    var slotKey = 'bns.custom-colors.v1.' + panel.attr('id');
    var type = panel.attr('id').includes('-bg-') ? 'background' : 'text';
    var slots = read_custom_color_slots(slotKey, CUSTOM_COLOR_SLOT_COUNTS[type]);
    var slotButtons = [];
    var selectedSlot = null;
    var editingSlot = null;

    var square = $('<div class="custom-line-color-square" aria-hidden="true">');
    var cursor = $('<span class="custom-line-color-cursor">').appendTo(square);

    // Native range inputs provide a keyboard-accessible equivalent to the
    // two-dimensional square, as well as an explicit brightness control.
    function slider(name, type, max) {
        var id = panel.attr('id') + '-' + type;
        var control = $('<input type="range" min="0" step="any">').attr({
            id: id, max: max, 'class': 'custom-line-color-slider custom-line-' + type + '-slider'
        });
        var label = $('<label>').attr('for', id).text(name);
        panel.append(label, control);
        return control;
    }
    panel.append(square);
    var hue = slider('Hue', 'hue', 360);
    var saturation = slider('Saturation', 'saturation', 100);
    var brightness = slider('Brightness', 'brightness', 100);
    var slotActions = $('<div class="custom-line-slot-actions" hidden>').appendTo(panel);
    var slotLabel = $('<span class="custom-line-slot-label">').appendTo(slotActions);
    var saveSlot = $('<button type="button" class="custom-line-save-slot">Save color</button>').appendTo(slotActions);
    var clearSlot = $('<button type="button" class="custom-line-clear-slot">Clear slot</button>').appendTo(slotActions);
    var cancelSlot = $('<button type="button" class="custom-line-cancel-slot">Cancel</button>').appendTo(slotActions);

    function render() {
        var color = custom_color_hsv_to_hex(hsv);
        square[0].style.setProperty('--picker-hue', custom_color_hsv_to_hex({ h: hsv.h, s: 1, v: 1 }));
        cursor.css({ left: (hsv.s * 100) + '%', top: ((1 - hsv.v) * 100) + '%' });
        hue.val(hsv.h);
        saturation.val(hsv.s * 100);
        brightness.val(hsv.v * 100);
        chip.css('background-color', color);
    }

    function syncFromHex() {
        if (fromPicker) return;
        var color = normalize_custom_line_color(input.val());
        if (!color) return; // Incomplete typing keeps the last valid color.
        if (selectedSlot !== null && slots[selectedSlot] !== color) selectedSlot = null;
        hsv = custom_color_hex_to_hsv(color, hsv.h);
        render();
    }

    function apply() {
        render();
        // Keep the unrounded HSV values while dragging, especially at black
        // or white where hue cannot be recovered from an RGB hex value.
        fromPicker = true;
        try { input.val(custom_color_hsv_to_hex(hsv)).trigger('input'); }
        finally { fromPicker = false; }
    }

    function clamp(value, max) { return Math.max(0, Math.min(max, value)); }
    function selectPoint(event) {
        var rect = square[0].getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        hsv.s = clamp((event.clientX - rect.left) / rect.width, 1);
        hsv.v = 1 - clamp((event.clientY - rect.top) / rect.height, 1);
        apply();
    }

    square[0].addEventListener('pointerdown', function (event) {
        if (event.button !== 0 || activePointer !== null) return;
        event.preventDefault();
        activePointer = event.pointerId;
        if (square[0].setPointerCapture) square[0].setPointerCapture(activePointer);
        selectPoint(event);
    });
    square[0].addEventListener('pointermove', function (event) {
        if (activePointer === event.pointerId) selectPoint(event);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (type) {
        square[0].addEventListener(type, function (event) {
            if (activePointer === event.pointerId) {
                if (type === 'pointerup') selectPoint(event);
                activePointer = null;
            }
        });
    });

    hue.on('input change', function () {
        hsv.h = clamp(Number(this.value), 360);
        apply();
    });
    saturation.on('input change', function () {
        hsv.s = clamp(Number(this.value) / 100, 1);
        apply();
    });
    brightness.on('input change', function () {
        hsv.v = clamp(Number(this.value) / 100, 1);
        apply();
    });

    function persistSlots() {
        try { localStorage.setItem(slotKey, JSON.stringify(slots)); }
        catch (error) {
            $('#custom-line-error').text('Saved colors are available for this session only because browser storage is unavailable.');
        }
    }

    function renderSlot(index) {
        var color = slots[index];
        var button = slotButtons[index];
        var name = 'Custom ' + type + ' color ' + (index + 1);
        button.toggleClass('custom-line-empty-slot', !color)
            .attr('aria-label', color ? name + ': ' + color : 'Save ' + name)
            .attr('title', color ? color + ' (select, then Pick to edit)' : 'Save ' + name)
            .text(color ? '' : '+');
        if (color) button.attr('data-color', color).css('background-color', color);
        else button.removeAttr('data-color').css('background-color', '');
        button.attr('aria-pressed', String(!!color && normalize_custom_line_color(input.val()) === color));
    }

    function openPicker(index) {
        close_custom_line_color_pickers();
        editingSlot = index;
        slotActions.prop('hidden', index === null);
        if (index !== null) {
            slotLabel.text('Custom ' + type + ' color ' + (index + 1));
            clearSlot.prop('hidden', !slots[index]);
        }
        panel.prop('hidden', false);
        toggle.attr('aria-expanded', 'true');
        if (panel[0].scrollIntoView) panel[0].scrollIntoView({ block: 'nearest' });
    }

    function finishSlot() {
        close_custom_line_color_pickers();
        var button = editingSlot === null ? toggle : slotButtons[editingSlot];
        editingSlot = null;
        button.trigger('focus');
    }

    slots.forEach(function (color, index) {
        var button = $('<button type="button" class="custom-line-saved-slot">').attr({
            'data-saved-slot': index, 'aria-controls': panel.attr('id')
        }).appendTo(palette);
        slotButtons.push(button);
        renderSlot(index);
        button.on('click', function () {
            if (slots[index]) {
                close_custom_line_color_pickers();
                input.val(slots[index]).trigger('input');
                selectedSlot = index;
            } else {
                openPicker(index);
            }
        });
    });

    // Default preset clicks are ordinary color choices, not edits to a saved slot.
    palette.find('button:not([data-saved-slot])').on('click', function () {
        selectedSlot = null;
    });

    saveSlot.on('click', function () {
        if (editingSlot === null || panel.prop('hidden')) return;
        var color = normalize_custom_line_color(input.val());
        if (!color) {
            // Use the last valid picker color even if the hex input is incomplete.
            color = custom_color_hsv_to_hex(hsv);
        }
        slots[editingSlot] = color;
        selectedSlot = editingSlot;
        renderSlot(editingSlot);
        persistSlots();
        input.val(color).trigger('input');
        finishSlot();
    });
    clearSlot.on('click', function () {
        if (editingSlot === null || panel.prop('hidden')) return;
        slots[editingSlot] = null;
        selectedSlot = null;
        renderSlot(editingSlot);
        persistSlots();
        finishSlot();
    });
    cancelSlot.on('click', finishSlot);

    toggle.on('click', function () {
        var wasOpen = !panel.prop('hidden');
        close_custom_line_color_pickers();
        if (!wasOpen) {
            var index = selectedSlot !== null &&
                slots[selectedSlot] === normalize_custom_line_color(input.val()) ? selectedSlot : null;
            openPicker(index);
        }
    });
    panel.on('keydown', function (event) {
        if (event.key === 'Escape') {
            finishSlot();
        }
    });
    input.on('input change keyup', syncFromHex);
    syncFromHex();
}
