// Demand is stored in hundredths of a rider; UInt32 preserves exact values.
function demand_at(row, col) {
    return demand[row * VOXELS_DIM_LNG + col] / 100;
}

function demand_from_json(grid) {
    if (!Array.isArray(grid) || grid.length !== VOXELS_DIM_LAT) throw new Error("Invalid demand row count");
    var values = new Uint32Array(VOXELS_TOTAL);
    grid.forEach(function(row, i) {
        if (!Array.isArray(row) || row.length !== VOXELS_DIM_LNG) throw new Error("Invalid demand column count");
        row.forEach(function(v, j) {
            var units = Math.round(v * 100);
            if (!Number.isFinite(v) || v < 0 || units > 0xffffffff || units / 100 !== v) throw new Error("Invalid demand cell");
            values[i * VOXELS_DIM_LNG + j] = units;
        });
    });
    return values;
}

function demand_from_binary(buffer) {
    if (buffer.byteLength !== VOXELS_TOTAL * 4) throw new Error("Invalid packed demand length");
    var data = new DataView(buffer);
    var values = new Uint32Array(VOXELS_TOTAL);
    for (var i = 0; i < values.length; i++) values[i] = data.getUint32(i * 4, true);
    return values;
}

async function fetch_json(url) {
    var response = await fetch(url);
    if (!response.ok) throw new Error("Could not fetch " + url + " (" + response.status + ")");
    return response.json();
}

async function fetch_demand() {
    if (typeof DecompressionStream !== "undefined") {
        try {
            var response = await fetch("json/demand.u32.gz");
            if (!response.ok) throw new Error("Packed data unavailable");
            var bytes = await response.arrayBuffer();
            var header = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
            if (header[0] === 31 && header[1] === 139) {
                var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
                bytes = await new Response(stream).arrayBuffer();
            }
            return demand_from_binary(bytes);
        } catch (err) {
            if (DEBUG_MODE) console.warn("Packed demand unavailable; falling back to JSON.", err);
        }
    }
    return demand_from_json(await fetch_json("json/demand.json"));
}
