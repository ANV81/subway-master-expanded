import json
from pathlib import Path

folder = Path(__file__).resolve().parent
source = folder / "bns_saved_game.json"
output = folder / "bns_saved_game_active_only.json"

data = json.loads(source.read_text(encoding="utf-8-sig"))

# Keep active stations in their existing order and map old IDs to compact IDs.
active = []
old_to_new = {}

for position, station in enumerate(data["stations"]):
    if station.get("active") is True:
        old_id = int(station.get("id", position))
        new_id = len(active)

        if old_id in old_to_new:
            raise ValueError(f"Duplicate station ID: {old_id}")

        old_to_new[old_id] = new_id
        active.append(dict(station))

def remap_ids(values):
    remapped = []
    for value in values or []:
        try:
            old_id = int(value)
        except (TypeError, ValueError):
            continue
        if old_id in old_to_new:
            remapped.append(old_to_new[old_id])
    return remapped

# Update line station references and map-drawing references.
for line in data["lines"]:
    line["stations"] = remap_ids(line.get("stations", []))
    line["draw_map"] = remap_ids(line.get("draw_map", []))

# Update transfers, dropping any whose endpoints were inactive.
transfers = []
for transfer in data.get("transfers", []):
    try:
        start = old_to_new[int(transfer["s"])]
        end = old_to_new[int(transfer["e"])]
    except (KeyError, TypeError, ValueError):
        continue

    transfer["s"] = start
    transfer["e"] = end
    transfers.append(transfer)

data["transfers"] = transfers

# Reindex station records and rebuild their line memberships.
stations = []
for new_id, station in enumerate(active):
    station["id"] = new_id
    station["active"] = True
    station["lines"] = []
    stations.append(station)

for line in data["lines"]:
    for station_id in line["stations"]:
        stations[station_id]["lines"].append(line["id"])

data["stations"] = stations
output.write_text(
    json.dumps(data, ensure_ascii=False, indent=2) + "\n",
    encoding="utf-8"
)

print(f"Created {output.name} with {len(stations)} active stations.")