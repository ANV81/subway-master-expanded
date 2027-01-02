"""Accept only public Census tract counts and fixed-width geographic IDs."""

POPULATION_COLUMNS = ("P1_001N", "state", "county", "tract")


def normalize_population_rows(rows, fips):
    """Rebuild canonical cache rows from validated numeric values.

    Accept the old Census table format and column order variations, but never
    store a raw HTTP body or arbitrary response fields, including error text.
    """
    if not isinstance(rows, list) or len(rows) < 2 or not isinstance(rows[0], list):
        raise ValueError("Missing population rows")
    if len(rows[0]) != len(POPULATION_COLUMNS) or any(
            rows[0].count(name) != 1 for name in POPULATION_COLUMNS):
        raise ValueError("Unexpected population columns")
    indices = [rows[0].index(name) for name in POPULATION_COLUMNS]
    result = [list(POPULATION_COLUMNS)]
    seen = set()
    for row in rows[1:]:
        if not isinstance(row, list) or len(row) != len(indices):
            raise ValueError("Unexpected population row")
        values = [row[i] for i in indices]
        if any(not isinstance(value, str) or not value.isascii() or not value.isdecimal()
               for value in values):
            raise ValueError("Non-numeric population row")
        pop, state, county, tract = values
        if (len(pop) > 9 or len(state) != 2 or state != fips
                or len(county) != 3 or len(tract) != 6):
            raise ValueError("Invalid population or geographic ID")
        # Convert to numbers and format fresh strings; no arbitrary input text
        # can enter the persisted data. Leading zeros in GEOIDs are preserved.
        geo = (f"{int(state):02d}", f"{int(county):03d}", f"{int(tract):06d}")
        if geo in seen:
            raise ValueError("Duplicate geographic ID")
        seen.add(geo)
        result.append([str(int(pop)), *geo])
    return result
