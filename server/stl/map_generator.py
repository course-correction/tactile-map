import cadquery as cq
import cadquery_png_plugin.plugin
import math
from pathlib import Path

# Paths relative to this file, so the script can be run from any directory.
SYMBOLS_DIR = (Path(__file__).parent.parent.parent / "src" / "symbols").as_posix()

# Millimetres per map unit (metre). Set per map from its "mmPerUnit" field;
# 19 for maps saved before the editor had a scale setting.
DEFAULT_UNIT_MM_FACTOR = 19.0
UNIT_MM_FACTOR = DEFAULT_UNIT_MM_FACTOR
# The map's own scale from its JSON. UNIT_MM_FACTOR differs from it when a
# scaled variant is generated; decisions like merging sinks are made at this
# scale, so variants merge the same sinks as the original.
BASE_UNIT_MM_FACTOR = DEFAULT_UNIT_MM_FACTOR

WALL_WIDTH = 1.5
WALL_HEIGHT = 1.5
SYMBOL_HIGHT = WALL_HEIGHT
STAIR_SYMBOL_HEIGHT = WALL_HEIGHT * 0.8
STAIR_SYMBOL_WIDTH = 10.0
OFFSET_WALL = 3.0 + WALL_WIDTH / 2;
SYMBOL_OFFSET = {
    "WC": OFFSET_WALL,
    "Urinal": OFFSET_WALL,
    "Sink": WALL_WIDTH / 2,
    "Entry": -2.5,
}
PADDING = 5.0
BORDER_DISTANCE = 2.0
BORDER_THICKNESS = 1.0
CORNER_RADIUS = 5.0
THICKNESS = 1.0
FONT_SIZE_LEGEND = 13.0
FONT_THICKNESS = 1.2
FONT_CHAMFER_LEGEND = 1.2
CONTENT_BOX_PADDING = 10.0
FONT = (Path(__file__).parent / "AVHersheySimplexLight.ttf").as_posix()
FONT_STYLE = "regular"

def _units_to_mm(unit: float) -> float:
    return unit * UNIT_MM_FACTOR

eps = 0.01

def _dedupe(points):
    # dedupe via educe there might be multiple consecutive identical points
    if len(points) < 2:
        return points
    out = [points[0]]
    for p in points[1:]:
        # eps
        if abs(p[0] - out[-1][0]) > eps or abs(p[1] - out[-1][1]) > eps:
            out.append(p)
    return out

def _filter_colinear(points):
    if len(points) < 3:
        return points
    out = [points[0]]
    for i in range(1, len(points) - 1):
        p0 = points[i - 1]
        p1 = points[i]
        p2 = points[i + 1]
        area = abs((p0[0] * (p1[1] - p2[1]) + p1[0] * (p2[1] - p0[1]) + p2[0] * (p0[1] - p1[1])) / 2.0)
        if area > eps:
            out.append(p1)
    out.append(points[-1])
    return out

def _segment_json_convert(segment):
    points = segment["points"]
    points_mm = list(map(lambda p: (_units_to_mm(p["x"]), _units_to_mm(p["y"])), points))
    points_mm = _dedupe(points_mm)
    #points_mm = filter_colinear(points_mm)
    if len(points_mm) < 2:
        return []
    return points_mm

# Symbols placed in the editor (layers "WC", "Urinal", "Sink", "Entry") are
# anchored on the wall, as rendered by NativeSymbolLayer in src/map-data.tsx.
# The 3D symbols below are placed by the centre of the original CAD block
# instead. For each type: the editor's mm offset from the wall (SYMBOL_OFFSET_MM
# in map-data.tsx) and its symbol height (src/symbols/*.svg), plus the DXF
# used for the 3D symbol.
_NATIVE_SYMBOLS = {
    "WC": (3.75, 12.750223, "wc.dxf"),
    "Urinal": (3.75, 7.3749997, "urinal.dxf"),
    "Sink": (-0.1, 10.25, "sink2_base.dxf"),
    "Entry": (-2.5, 8.495471, "P05_37x30.dxf"),
}
# Old CAD block layer names and the editor layer names they correspond to.
_CAD_LAYER_NAMES = {"WC1_45_65": "WC", "URI_35-5_40": "Urinal", "WB1_50_45": "Sink"}


def _native_to_cad_shift(layer_name):
    """Offset (in the symbol's unrotated frame, mm) from the editor's wall
    anchor to the position the 3D symbol code below expects."""
    offset_mm, height_mm, dxf = _NATIVE_SYMBOLS[layer_name]
    bb = cq.importers.importDXF(f"{SYMBOLS_DIR}/{dxf}").combine().objects[0].BoundingBox()  # type: ignore
    # centre of the editor's symbol, relative to its anchor, at rotation 0
    native = (0.0, -offset_mm - height_mm / 2)
    # centre of the 3D symbol relative to the position it is given, rotation 0
    if layer_name == "Sink":
        placed = (bb.xmin / 2 + SYMBOL_OFFSET["Sink"], bb.ymin / 2)
    else:
        placed = (
            (bb.xmin + bb.xmax) / 2 - bb.xlen / 2,
            (bb.ymin + bb.ymax) / 2 - bb.ylen / 2 - SYMBOL_OFFSET[layer_name],
        )
    return (native[0] - placed[0], native[1] - placed[1])


def _symbol_locations(data, layer_name):
    """Positions (x mm, y mm, rotation) of all symbols of one type, in the
    convention of the 3D symbol code. Reads both editor and old CAD layers."""
    result = []
    for layer in data["symbols"]:
        name = layer["layerName"]
        if name == layer_name:
            # placed in the editor: convert from the wall anchor
            dx, dy = _native_to_cad_shift(name)
            for x, y, rotation in _location_json_convert(layer["locations"]):
                rad = math.radians(rotation)
                result.append((
                    x + dx * math.cos(rad) - dy * math.sin(rad),
                    y + dx * math.sin(rad) + dy * math.cos(rad),
                    rotation,
                ))
        elif _CAD_LAYER_NAMES.get(name) == layer_name:
            # from a DXF import, used as before
            result += _location_json_convert(layer["locations"])
    return result


def _location_json_convert(locations):
    point_rotation = list(map(lambda p: (_units_to_mm(p[0]["x"]), _units_to_mm(p[0]["y"]), p[1]), locations))
    return point_rotation


def _json_wall_cq(points, closed):
    if closed and len(points) > 2:
        points = points + [points[0]]  # wall from the last point back to the first
    segments = list(zip(points, points[1:]))
    # for each segment draw polyline with wall width by calculating angle and wall width
    wall = cq.Workplane("XY")
    for p0, p1 in segments:
        x0, y0 = p0
        x1, y1 = p1
        angle = math.atan2(y1 - y0, x1 - x0)
        dx = (WALL_WIDTH / 2) * math.sin(angle)
        dy = (WALL_WIDTH / 2) * -math.cos(angle)
        wall_pts = [
            (x0 - dx, y0 - dy),
            (x0 + dx, y0 + dy),
            (x1 + dx, y1 + dy),
            (x1 - dx, y1 - dy),
        ]

        wall = wall.polyline(wall_pts).close().extrude(WALL_HEIGHT)

    for p in points:
        wall = wall.center(p[0], p[1]).circle(WALL_WIDTH / 2).extrude(WALL_HEIGHT).center(-p[0], -p[1]).union()
    # add circle at corners
    return wall


def generate_legend(has_steps: bool, has_urinal: bool) -> cq.Assembly:
    a = cq.Assembly()
    legend = cq.Workplane("XY")

    legend_entries_parts = []
    legend_entries_parts.append(
        _create_legend_entry(
            f"{SYMBOLS_DIR}/P05_37x30.dxf", "position", rotate=False
        )
    )
    if has_steps:
        legend_entries_parts.append(_create_legend_entry_steps())

    legend_entries_parts.append(
        _create_legend_entry(f"{SYMBOLS_DIR}/wc.dxf", "toilet", rotate=True)
    )
    if has_urinal:
        legend_entries_parts.append(
            _create_legend_entry(f"{SYMBOLS_DIR}/urinal.dxf", "urinal", rotate=False)
        )
    legend_entries_parts.append(
        _create_legend_entry(f"{SYMBOLS_DIR}/sink.dxf", "sink", rotate=False)
    )

    max_text_width = 0.0
    max_symbol_width = 0.0

    for legend_text, legend_symbol, _ in legend_entries_parts:
        text_box = legend_text.combine().objects[0].BoundingBox()  # type: ignore
        symbol_box = legend_symbol.combine().objects[0].BoundingBox()  # type: ignore
        max_text_width = max(max_text_width, text_box.xlen)
        max_symbol_width = max(max_symbol_width, symbol_box.xlen)

    legend_entries = []

    for legend_text, legend_symbol, legend_braille in legend_entries_parts:
        text_box = legend_text.combine().objects[0].BoundingBox()  # type: ignore

        legend_text = legend_text.translate((max_text_width - text_box.xlen, 0, 0))

        legend_symbol = legend_symbol.translate((max_text_width + PADDING, 0, 0))

        symbol_box = legend_symbol.combine().objects[0].BoundingBox()  # type: ignore

        legend_braille = legend_braille.translate((symbol_box.xmax + PADDING, 0, 0))

        legend_entry = (
            cq.Workplane("XY")
            .add(legend)
            .add(legend_text)
            .add(legend_symbol)
            .add(legend_braille)
        )

        legend_entries.append(legend_entry)

    legend = cq.Workplane("XY")
    start_y = 0.0
    for entry in legend_entries:
        legend = legend.add(entry.translate((0, start_y, 0)))
        legend_box = legend.combine().objects[0].BoundingBox()  # type: ignore
        start_y = legend_box.ymin - PADDING

    legend_box = legend.combine().objects[0].BoundingBox()  # type: ignore

    content = cq.Workplane("XY")
    content = content.add(legend)

    content_box = content.combine().objects[0].BoundingBox()  # type: ignore

    sign_width = PADDING + content_box.xlen + PADDING
    sign_height = PADDING + content_box.ylen + PADDING

    border = (
        cq.Workplane()
        .box(
            sign_width - BORDER_DISTANCE * 2,
            sign_height - BORDER_DISTANCE * 2,
            BORDER_THICKNESS,
        )
        .edges("|Z")
        .fillet(CORNER_RADIUS - BORDER_DISTANCE)
        .faces("+Z or -Z")
        .shell(BORDER_THICKNESS)
        .translate((sign_width / 2, -sign_height / 2, 0))
    )
    background = (
        cq.Workplane()
        .box(sign_width, sign_height, THICKNESS)
        .edges("|Z")
        .fillet(CORNER_RADIUS)
        .translate((sign_width / 2, -sign_height / 2, 0))
    )

    a.add(background, name="background", color=cq.Color("gray4"))
    a.add(
        border.translate((0, 0, (THICKNESS + BORDER_THICKNESS) / 2)),
        name="border",
        color=cq.Color("white"),
    )
    a.add(
        content.translate((PADDING, -PADDING, THICKNESS / 2)),
        name="content",
        color=cq.Color("white"),
    )

    return a


def generate_map(data, mm_per_unit: float | None = None) -> tuple[cq.Assembly, bool, bool]:  # map, has_steps, has_urinal
    """mm_per_unit overrides the map's own "mmPerUnit" scale when given."""
    global UNIT_MM_FACTOR, BASE_UNIT_MM_FACTOR
    BASE_UNIT_MM_FACTOR = data.get("mmPerUnit", DEFAULT_UNIT_MM_FACTOR)
    UNIT_MM_FACTOR = mm_per_unit if mm_per_unit is not None else BASE_UNIT_MM_FACTOR
    a = cq.Assembly()
    tactile_map = cq.Workplane("XY")

    walls = cq.Workplane("XY")
    for layer in data["sourceWalls"]:
        for segment in layer["segments"]:
            points = _segment_json_convert(segment)
            walls.add(_json_wall_cq(points, segment["closed"]))

    has_steps = "stairline" in data
    step_symbol = cq.Workplane("XY")
    if has_steps:
        stairline = data["stairline"]
        stair_points = [
            (_units_to_mm(stairline["p0"]["x"]), _units_to_mm(stairline["p0"]["y"])),
            (_units_to_mm(stairline["p1"]["x"]), _units_to_mm(stairline["p1"]["y"])),
        ]
        step_part_z = STAIR_SYMBOL_HEIGHT / 3

        top_y = min(stair_points[0][1], stair_points[1][1])
        bottom_y = max(stair_points[0][1], stair_points[1][1])
        left_x = min(stair_points[0][0], stair_points[1][0])
        right_x = max(stair_points[0][0], stair_points[1][0])

        left_x = (left_x + right_x) / 2 - STAIR_SYMBOL_WIDTH / 2
        right_x = left_x + STAIR_SYMBOL_WIDTH

        step_width = (right_x - left_x) / 3
        step_height = bottom_y - top_y

        for i in [0, 1, 2]:
            step_symbol.add(
                cq.Workplane()
                .box(step_width, step_height, (i + 1) * step_part_z, centered=False)
                .translate((left_x + i * step_width, top_y, 0))
            )

    wc_locations = _symbol_locations(data, "WC")
    wc_icon_dims = cq.importers.importDXF(f"{SYMBOLS_DIR}/wc.dxf").combine().objects[0].BoundingBox()  # type: ignore

    wc_symbols_add = _create_wc_symbol(wc_locations, wc_icon_dims)
    wb_locations = _symbol_locations(data, "Sink")
    orig_sink_dims = cq.importers.importDXF(f"{SYMBOLS_DIR}/sink.dxf").combine().objects[0].BoundingBox()  # type: ignore
    wb_base_dims = cq.importers.importDXF(f"{SYMBOLS_DIR}/sink2_base.dxf").combine().objects[0].BoundingBox()  # type: ignore
    wb_cut_dims = cq.importers.importDXF(f"{SYMBOLS_DIR}/sink2_cut.dxf").combine().objects[0].BoundingBox()  # type: ignore

    wb_symbols = _create_wb_symbols(wb_locations, wb_base_dims, wb_cut_dims, walls)

    uri_locations = _symbol_locations(data, "Urinal")
    has_urinal = len(uri_locations) > 0
    uri_icon_dims = cq.importers.importDXF(f"{SYMBOLS_DIR}/urinal.dxf").combine().objects[0].BoundingBox()  # type: ignore

    uri_symbols_add = _create_uri_symbols(uri_locations, uri_icon_dims)

    entry_locations = _symbol_locations(data, "Entry")
    entry_icon_dims = cq.importers.importDXF(f"{SYMBOLS_DIR}/P05_37x30.dxf").combine().objects[0].BoundingBox()  # type: ignore

    entry_symbols_add = _create_entry_symbols(entry_locations, entry_icon_dims)

    tactile_map.add(walls)
    tactile_map.add(step_symbol)
    tactile_map.add(wc_symbols_add)
    tactile_map.add(wb_symbols)
    tactile_map.add(uri_symbols_add)
    tactile_map.add(entry_symbols_add)

    tactile_map = tactile_map.combine()
    tactile_map = tactile_map.mirror("XZ")
    tactile_map_box = tactile_map.objects[0].BoundingBox()  # type: ignore
    # top left corner to the origin (maps without an entry are not normalized)
    tactile_map = tactile_map.translate(
        (-tactile_map_box.xmin, -tactile_map_box.ymax, 0)
    )

    content = cq.Workplane("XY")
    content = content.add(tactile_map)

    content_box = content.combine().objects[0].BoundingBox()  # type: ignore

    sign_width = PADDING + content_box.xlen + PADDING
    sign_height = PADDING + content_box.ylen + PADDING

    border = (
        cq.Workplane()
        .box(
            sign_width - BORDER_DISTANCE * 2,
            sign_height - BORDER_DISTANCE * 2,
            BORDER_THICKNESS,
        )
        .edges("|Z")
        .fillet(CORNER_RADIUS - BORDER_DISTANCE)
        .faces("+Z or -Z")
        .shell(BORDER_THICKNESS)
        .translate((sign_width / 2, -sign_height / 2, 0))
    )
    background = (
        cq.Workplane()
        .box(sign_width, sign_height, THICKNESS)
        .edges("|Z")
        .fillet(CORNER_RADIUS)
        .translate((sign_width / 2, -sign_height / 2, 0))
    )

    a.add(background, name="background", color=cq.Color("gray4"))
    a.add(
        border.translate((0, 0, (THICKNESS + BORDER_THICKNESS) / 2)),
        name="border",
        color=cq.Color("white"),
    )
    a.add(
        content.translate((PADDING, -PADDING, THICKNESS / 2)),
        name="content",
        color=cq.Color("white"),
    )

    return a, has_steps, has_urinal


def _create_wc_symbol(locations, wc_icon_dims) -> cq.Workplane:
    wc_symbols = cq.Workplane("XY")
    for loc in locations:
        x, y, rotation = loc
        wc_icon = cq.importers.importDXF(f"{SYMBOLS_DIR}/wc.dxf").extrude(SYMBOL_HIGHT)
        wc_icon = wc_icon.translate((-wc_icon_dims.xlen / 2, -wc_icon_dims.ylen / 2, 0))
        wc_icon = wc_icon.translate((0, -SYMBOL_OFFSET["WC"], 0))
        wc_icon = wc_icon.rotate((0, 0, 0), (0, 0, 1), rotation)
        wc_icon = wc_icon.translate((x, y, 0))

        wc_symbols = wc_symbols.add(wc_icon)
    wc_symbols = wc_symbols.union()
    return wc_symbols


def _remove_walls(face, walls: cq.Workplane):
    cut_walls = walls.translate(cq.Vector(0,0,-1))
    cut_walls = cut_walls.faces("<Z").extrude(4, combine=False)
    #face_cut = cq.Shape.cut(face, cut_walls.val())
    # Cut wall by wall: cutting with all walls at once as a single compound
    # fails (returns an empty shape) when wall solids overlap or touch?
    face_cut = face
    for wall in cut_walls.solids().vals():
        a, b = face_cut.BoundingBox(), wall.BoundingBox()
        if a.xmax < b.xmin or b.xmax < a.xmin or a.ymax < b.ymin or b.ymax < a.ymin:
            continue
        result = cq.Shape.cut(face_cut, wall)
        if result.Faces():
            face_cut = result
    return face_cut.faces(cq.selectors.AreaNthSelector(-1))

# Neighbouring sinks closer than this (along the wall, in mm at the map's own
# scale) are merged into one. Sinks snapped next to each other in the editor
# are about 15 mm apart, a bit less than the sink's own width.
SINK_MERGE_DISTANCE = 17.0


def _sink_neighbours(locations):
    """Pairs of sinks that are merged into one: same row, same direction and
    closer than SINK_MERGE_DISTANCE at the map's own scale. Yields
    (a, dx, dy) with b's position in a's frame (x along the wall)."""
    max_dx = SINK_MERGE_DISTANCE * UNIT_MM_FACTOR / BASE_UNIT_MM_FACTOR
    for i, (xa, ya, ra) in enumerate(locations):
        rad = math.radians(ra)
        for xb, yb, rb in locations[i + 1:]:
            if abs((ra - rb + 180) % 360 - 180) > 1:
                continue  # not facing the same way
            dx = (xb - xa) * math.cos(rad) + (yb - ya) * math.sin(rad)
            dy = -(xb - xa) * math.sin(rad) + (yb - ya) * math.cos(rad)
            if abs(dy) > 0.5 or not 0 < abs(dx) < max_dx:
                continue  # not next to each other in the same row
            yield (xa, ya, ra), dx, dy


def _sink_bridges(locations, xmin, xmax, ymin, ymax) -> list[cq.Sketch]:
    """Rectangles joining the given box (in the sink's own frame) of every
    pair of merged neighbouring sinks, from a's edge to b's opposite edge."""
    bridges = []
    for (xa, ya, ra), dx, dy in _sink_neighbours(locations):
        # slightly overlapping both boxes
        if dx > 0:
            x0, x1 = xmax - 0.1, dx + xmin + 0.1
        else:
            x0, x1 = dx + xmax - 0.1, xmin + 0.1
        if x1 <= x0:
            continue  # boxes already overlap
        bridge = (
            cq.Sketch()
            .push([((x0 + x1) / 2, (ymin + ymax) / 2 + dy / 2)])
            .rect(x1 - x0, ymax - ymin)
        )
        bridges.append(bridge.moved(cq.Location(xa, ya, 0, 0, 0, ra)))
    return bridges


def _sink_cut_bridges(locations, wb_cut: cq.Sketch) -> list[cq.Sketch]:
    """Extra cut-outs that join the hollow interiors of neighbouring sinks.

    The interior cut-out of one sink is narrower than the editor's sink
    spacing, so without these a thin ridge stays between neighbours."""
    # the rectangular part of the cut-out, in the sink's own frame
    cut_box = _sink_cut_box(wb_cut)
    return _sink_bridges(locations, cut_box.xmin, cut_box.xmax, cut_box.ymin, cut_box.ymax)


def _sink_cut_box(wb_cut: cq.Sketch):
    return max(wb_cut._faces.Faces(), key=lambda f: f.BoundingBox().xlen).BoundingBox()  # type: ignore


def _sink_base_bridges(locations, wb_base: cq.Sketch, wb_cut: cq.Sketch) -> list[cq.Sketch]:
    """Extra base pieces that keep merged neighbours one solid sink when they
    are further apart than the base is wide (scaled-up variants).

    Covers the rectangular body of the base: the cut-out's rectangle plus the
    base's rim around it (the bowls on the wall side are left out)."""
    base_box = wb_base._faces.BoundingBox()  # type: ignore
    cut_box = _sink_cut_box(wb_cut)
    rim = base_box.ymax - cut_box.ymax
    return _sink_bridges(locations, base_box.xmin, base_box.xmax, cut_box.ymin - rim, base_box.ymax)


def _create_wb_symbols(locations, wb_base_dims, wb_cut_dims, walls) -> cq.Workplane:
    locations_m = list(map(lambda loc: cq.Location(
        loc[0],
        loc[1],
        0,
        0,
        0,
        loc[2]), locations))

    wb_base = cq.Sketch().importDXF(f"{SYMBOLS_DIR}/sink2_base.dxf").moved(- (wb_base_dims.xlen  + wb_base_dims.xmin)  / 2 + SYMBOL_OFFSET["Sink"], - (wb_base_dims.ylen  + wb_base_dims.ymin)  / 2, 0)

    wb_cut = cq.Sketch().importDXF(f"{SYMBOLS_DIR}/sink2_cut.dxf").moved(- (wb_cut_dims.xlen + wb_cut_dims.xmin)  / 2 -0.3 + SYMBOL_OFFSET["Sink"], - (wb_cut_dims.ylen  + wb_cut_dims.ymin)  / 2, 0)

    wb_fuse = cq.Sketch()
    for loc in locations_m:
        wb_fuse = wb_fuse.face(wb_base.moved(loc))
    for bridge in _sink_base_bridges(locations, wb_base, wb_cut):
        wb_fuse = wb_fuse.face(bridge)

    wb_base_wp = cq.Workplane("XY").placeSketch(wb_fuse).extrude(SYMBOL_HIGHT)

    wb_base = wb_base_wp.faces("<Z").each(lambda f: _remove_walls(f, walls), combine=False)
    wb_base = cq.Workplane("XY").add(wb_base.wires())

    wb_cut_fuse = cq.Sketch()
    for loc in locations_m:
        wb_cut_fuse = wb_cut_fuse.face(wb_cut.moved(loc))
    for bridge in _sink_cut_bridges(locations, wb_cut):
        wb_cut_fuse = wb_cut_fuse.face(bridge)
    wb_cut = cq.Workplane("XY").placeSketch(wb_cut_fuse).extrude(SYMBOL_HIGHT)

    wb_base = wb_base.toPending().extrude(SYMBOL_HIGHT).cut(wb_cut)

    wb_add = (
        cq.Sketch()
        .importDXF(f"{SYMBOLS_DIR}/sink2_add.dxf")
        .moved(
            -(wb_base_dims.xlen + wb_base_dims.xmin) / 2 + SYMBOL_OFFSET["Sink"],
            -(wb_base_dims.ylen + wb_base_dims.ymin) / 2,
            0,
        )
    )
    wb_add_fuse = cq.Sketch()
    for loc in locations_m:
        wb_add_fuse = wb_add_fuse.face(wb_add.moved(loc))
    wb_add = cq.Workplane("XY").placeSketch(wb_add_fuse).extrude(SYMBOL_HIGHT)

    wb_base = wb_base.union(wb_add)

    return wb_base


def _create_uri_symbols(locations, uri_icon_dims) -> cq.Workplane:
    uri_symbols = cq.Workplane("XY")
    for loc in locations:
        # from dxf
        x, y, rotation = loc
        uri_icon = cq.importers.importDXF(f"{SYMBOLS_DIR}/urinal.dxf").extrude(SYMBOL_HIGHT)
        uri_icon = uri_icon.translate((-uri_icon_dims.xlen / 2, -uri_icon_dims.ylen / 2, 0))
        uri_icon = uri_icon.translate((0, -SYMBOL_OFFSET["Urinal"], 0))
        uri_icon = uri_icon.rotate((0, 0, 0), (0, 0, 1), rotation)
        uri_icon = uri_icon.translate((x, y, 0))
        uri_symbols = uri_symbols.add(uri_icon)
    return uri_symbols

def _create_entry_symbols(locations, entry_icon_dims) -> cq.Workplane:
    entry_symbols = cq.Workplane("XY")
    for loc in locations:
        x, y, rotation = loc
        entry_icon = cq.importers.importDXF(f"{SYMBOLS_DIR}/P05_37x30.dxf").extrude(SYMBOL_HIGHT)
        entry_icon = entry_icon.translate((-entry_icon_dims.xlen / 2, -entry_icon_dims.ylen / 2, 0))
        entry_icon = entry_icon.translate((0, -SYMBOL_OFFSET["Entry"], 0))
        entry_icon = entry_icon.rotate((0, 0, 0), (0, 0, 1), rotation)
        entry_icon = entry_icon.translate((x, y, 0))
        entry_symbols = entry_symbols.add(entry_icon)
    return entry_symbols


class Point(object):
    def __init__(self, x, y):
        self.x = x
        self.y = y

    def __add__(self, other):
        return Point(self.x + other.x, self.y + other.y)

    def __len__(self):
        return 2

    def __getitem__(self, index):
        return (self.x, self.y)[index]

    def __str__(self):
        return "({}, {})".format(self.x, self.y)


class Braille:
    horizontal_interdot = 2.7
    vertical_interdot = 2.7
    intercell = 6.6
    interline = 10.8
    dot_diameter = 1.1

    def brailleToPoints(self, text):
        # Unicode bit pattern (cf. https://en.wikipedia.org/wiki/Braille_Patterns).
        mask1 = 0b00000001
        mask2 = 0b00000010
        mask3 = 0b00000100
        mask4 = 0b00001000
        mask5 = 0b00010000
        mask6 = 0b00100000
        mask7 = 0b01000000
        mask8 = 0b10000000
        masks = (mask1, mask2, mask3, mask4, mask5, mask6, mask7, mask8)

        # Corresponding dot position
        w = self.horizontal_interdot
        h = self.vertical_interdot
        pos1 = Point(0, 2 * h)
        pos2 = Point(0, h)
        pos3 = Point(0, 0)
        pos4 = Point(w, 2 * h)
        pos5 = Point(w, h)
        pos6 = Point(w, 0)
        pos7 = Point(0, -h)
        pos8 = Point(w, -h)
        pos = (pos1, pos2, pos3, pos4, pos5, pos6, pos7, pos8)

        # Braille blank pattern (u'\u2800').
        blank = "⠀"
        points = []
        # Position of dot1 along the x-axis (horizontal).
        character_origin = 0
        for c in text:
            for m, p in zip(masks, pos):
                delta_to_blank = ord(c) - ord(blank)
                if m & delta_to_blank:
                    points.append(p + Point(character_origin, 0))
            character_origin += self.intercell
        return points


def _strToBraille(text):
    az_map = {
        "a": "⠁",
        "b": "⠃",
        "c": "⠉",
        "d": "⠙",
        "e": "⠑",
        "f": "⠋",
        "g": "⠛",
        "h": "⠓",
        "i": "⠊",
        "j": "⠚",
        "k": "⠅",
        "l": "⠇",
        "m": "⠍",
        "n": "⠝",
        "o": "⠕",
        "p": "⠏",
        "q": "⠟",
        "r": "⠗",
        "s": "⠎",
        "t": "⠞",
        "u": "⠥",
        "v": "⠧",
        "w": "⠺",
        "x": "⠭",
        "y": "⠽",
        "z": "⠵",
        " ": "⠀",
        "ä": "⠜",
        "ö": "⠪",
        "ü": "⠳",
        "ß": "⠮",
    }
    braille_text = ""
    for c in text.lower():
        if c in az_map:
            braille_text += az_map[c]
    return braille_text


def _generate_text(string: str, size: float, rounded_chamfer=True):
    string = string.upper()
    # chamfer = 1.5
    # size 25 mm for title
    # size 13 mm for handrail and multline
    height = 0.6666 + 0.0534 * size
    chamfer = height - 0.5
    faces = (
        cq.Workplane()
        .text(
            string,
            size,
            height,
            fontPath=FONT,
            kind=FONT_STYLE,
            valign="top",
            halign="left",
        )
        .faces(">Z")
        .vals()
    )
    out = cq.Workplane("XY")
    count = 0
    for face in faces:
        wires = cq.Workplane("XY").add(face).toPending().wires().vals()
        tmp_wp = cq.Workplane("XY")
        is_first = 1
        for wire in wires:
            outline = (
                cq.Workplane("XY")
                .add(wire)
                .toPending()
                .offset2D(is_first * chamfer, "arc")
            )
            if rounded_chamfer:
                outline = outline.offset2D(-is_first * 0.001, "arc")
                finished_chamfer = chamfer - 0.005
            else:
                finished_chamfer = chamfer - 0.005
            tmp_wp.add(outline)
            is_first = -1

        out.add(tmp_wp.wires().toPending().extrude(-height - 0.1).edges(">Z").chamfer(finished_chamfer).translate(cq.Vector(count * 3.0, 0, 0)))  # type: ignore
        count += 1
    text_box = out.combine().objects[0].BoundingBox()  # type: ignore
    out = out.translate((-text_box.xmin, -text_box.ymax, 0))
    return out


def _generate_braille(string: str):
    dot_pos = []
    line_start_pos = Point(0, -Braille.intercell)
    for text in string.split("\n"):
        dots = Braille().brailleToPoints(text)
        dots = [p + line_start_pos for p in dots]
        dot_pos += dots
        line_start_pos += Point(0, -Braille.interline)

    d = Braille.dot_diameter
    r = (
        cq.Workplane()
        .pushPoints(dot_pos)
        .circle(d)
        .extrude(d + 0.1)
        .faces(">Z")
        .edges()
        .fillet(d - 0.001)
        .translate((d * 2, 0, 0))
    )
    return r


def _create_legend_entry_steps() -> (
    tuple[cq.Workplane, cq.Workplane, cq.Workplane]
):  # text, symbol, braille
    legend_text = _generate_text("steps", FONT_SIZE_LEGEND, rounded_chamfer=False)

    step_symbol = cq.Workplane("XY")
    step_part_z = SYMBOL_HIGHT / 3
    step_width = 12.0 / 3
    step_height = 8.0

    for i in [0, 1, 2]:
        step_symbol.add(
            cq.Workplane()
            .box(step_width, step_height, (i + 1) * step_part_z, centered=False)
            .translate((i * step_width, 0, 0))
        )
    step_symbol = step_symbol.combine().edges("|Z").fillet(1)

    legend_symbol_box = step_symbol.combine().objects[0].BoundingBox()  # type: ignore
    step_symbol = step_symbol.translate(
        (-legend_symbol_box.xmin, -legend_symbol_box.ymax, 0)
    )

    legend_braille = _generate_braille(_strToBraille("steps"))
    return (legend_text, step_symbol, legend_braille)


def _create_legend_entry(
    symbol_path: str, symbol_txt: str, rotate: bool = False
) -> tuple[cq.Workplane, cq.Workplane, cq.Workplane]:  # text, symbol, braille
    legend_text = _generate_text(symbol_txt, FONT_SIZE_LEGEND, rounded_chamfer=False)

    legend_symbol = (
        cq.importers.importDXF(symbol_path)
        .extrude(SYMBOL_HIGHT)
    )
    if rotate:
        legend_symbol = legend_symbol.rotate((0, 0, 0), (0, 0, 1), 90)

    legend_symbol_box = legend_symbol.combine().objects[0].BoundingBox()  # type: ignore
    legend_symbol = legend_symbol.translate((
        -legend_symbol_box.xmin,
        -legend_symbol_box.ymax,
        0
    ))

    legend_braille = _generate_braille(_strToBraille(symbol_txt))
    return (legend_text, legend_symbol, legend_braille)
