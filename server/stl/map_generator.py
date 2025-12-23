import cadquery as cq
from pathlib import Path
import json
import math

UNIT_MM_FACTOR = 19.0

WALL_WIDTH = 1.5
WALL_HEIGHT = 1.5
SYMBOL_HIGHT = WALL_HEIGHT
OFFSET_WALL = 3.0 + WALL_WIDTH / 2;
SYMBOL_OFFSET = {
    "WC": OFFSET_WALL,
    "Urinal": OFFSET_WALL,
    "Sink": WALL_WIDTH /2,
    "Entry": -2.5,
}
PADDING = 5.0
BORDER_DISTANCE = 2.0
BORDER_THICKNESS = 1.0
CORNER_RADIUS = 5.0
THICKNESS = 1.0
FONT_SIZE = 24.0
FONT_THICKNESS = 1.2
FONT_CHAMFER = 1.2
CONTENT_BOX_PADDING = 10.0
FONT = "AVHersheySimplexLight.ttf"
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

def _location_json_convert(locations):
    point_rotation = list(map(lambda p: (_units_to_mm(p[0]["x"]), _units_to_mm(p[0]["y"]), p[1]), locations))
    return point_rotation


def _json_wall_cq(points, closed):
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

def generate_map(data) -> cq.Assembly:
    a = cq.Assembly()
    tactile_map = cq.Workplane("XY")

    walls = cq.Workplane("XY")
    for layer in data["sourceWalls"]:
        for segment in layer["segments"]:
            points = _segment_json_convert(segment)
            walls.add(_json_wall_cq(points, segment["closed"]))
        

    wc_locations = []
    for layer in data["symbols"]:
        if layer["layerName"] == "WC1_45_65":
            wc_locations = layer["locations"]

    wc_locations = _location_json_convert(wc_locations)
    wc_icon_dims = cq.importers.importDXF("../../src/symbols/wc.dxf").combine().objects[0].BoundingBox() # type: ignore

    wc_symbols_add = _create_wc_symbol(wc_locations, wc_icon_dims)
    wb_locations = []
    for layer in data["symbols"]:
        if layer["layerName"] == "WB1_50_45":
            wb_locations = layer["locations"]

    wb_locations = _location_json_convert(wb_locations)
    orig_sink_dims = cq.importers.importDXF("../../src/symbols/sink.dxf").combine().objects[0].BoundingBox()  # type: ignore
    wb_base_dims = cq.importers.importDXF("../../src/symbols/sink2_base.dxf").combine().objects[0].BoundingBox()  # type: ignore
    wb_cut_dims = cq.importers.importDXF("../../src/symbols/sink2_cut.dxf").combine().objects[0].BoundingBox()  # type: ignore

    wb_symbols = _create_wb_symbols(wb_locations, wb_base_dims, wb_cut_dims, walls)

    uri_locations = []
    has_urinal = False
    for layer in data["symbols"]:
        if layer["layerName"] == "URI_35-5_40":
            has_urinal = True
            uri_locations = layer["locations"]
    uri_locations = _location_json_convert(uri_locations)
    uri_icon_dims = cq.importers.importDXF("../../src/symbols/urinal.dxf").combine().objects[0].BoundingBox() # type: ignore

    uri_symbols_add = _create_uri_symbols(uri_locations, uri_icon_dims)

    entry_locations = []
    for layer in data["symbols"]:
        if layer["layerName"] == "Entry":
            entry_locations = layer["locations"]

    entry_locations = _location_json_convert(entry_locations)
    entry_icon_dims = cq.importers.importDXF("../../src/symbols/P05_37x30.dxf").combine().objects[0].BoundingBox() # type: ignore

    entry_symbols_add = _create_entry_symbols(entry_locations, entry_icon_dims)

    tactile_map.add(walls)
    tactile_map.add(wc_symbols_add)
    tactile_map.add(wb_symbols)
    tactile_map.add(uri_symbols_add)
    tactile_map.add(entry_symbols_add)

    title_braille = _strToBraille("")
    text_pos = (0, 0, 0)
    braille_pos = (0, 0, 0)


    legend = _place_symbol(
        None,
        "../../src/symbols/P05_37x30.dxf",
        "position",
        rotate=False
    )
    legend = _place_symbol(
        legend,
        "../../src/symbols/wc.dxf",
        "toilet",
        rotate=True
    )
    if has_urinal:
        legend = _place_symbol(
            legend,
            "../../src/symbols/urinal.dxf",
            "urinal",
            rotate=False
        )
    legend = _place_symbol(
        legend,
        "../../src/symbols/sink.dxf",
        "sink",
        rotate=False
    )

    legend_box = legend.combine().objects[0].BoundingBox()  # type: ignore


    tactile_map = tactile_map.combine()
    tactile_map = tactile_map.mirror("XZ")
    tactile_map_box = tactile_map.objects[0].BoundingBox()  # type: ignore
    tactile_map = tactile_map.translate((-tactile_map_box.xmin, 0, 0))
    # shift next to legend
    tactile_map = tactile_map.translate((legend_box.xlen + PADDING, 0, 0))

    content = cq.Workplane("XY")
    content = content.add(legend)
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

    return a

def _create_wc_symbol(locations, wc_icon_dims) -> cq.Workplane:
    wc_symbols = cq.Workplane("XY")
    for loc in locations:
        x, y, rotation = loc
        wc_icon = cq.importers.importDXF("../../src/symbols/wc.dxf").extrude(SYMBOL_HIGHT)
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
    face_cut = cq.Shape.cut(face, cut_walls.val())
    return face_cut.faces(cq.selectors.AreaNthSelector(-1))

def _create_wb_symbols(locations, wb_base_dims, wb_cut_dims, walls) -> cq.Workplane:
    locations_m = list(map(lambda loc: cq.Location(
        loc[0],
        loc[1],
        0,
        0,
        0,
        loc[2]), locations))
        
    wb_base = cq.Sketch().importDXF("../../src/symbols/sink2_base.dxf").moved(- (wb_base_dims.xlen  + wb_base_dims.xmin)  / 2 + SYMBOL_OFFSET["Sink"], - (wb_base_dims.ylen  + wb_base_dims.ymin)  / 2, 0)

    wb_fuse = cq.Sketch()
    for loc in locations_m:
        wb_fuse = wb_fuse.face(wb_base.moved(loc))

    wb_base_wp = cq.Workplane("XY").placeSketch(wb_fuse).extrude(SYMBOL_HIGHT)

    wb_base = wb_base_wp.faces("<Z").each(lambda f: _remove_walls(f, walls), combine=False)
    wb_base = cq.Workplane("XY").add(wb_base.wires())


    wb_cut = cq.Sketch().importDXF("../../src/symbols/sink2_cut.dxf").moved(- (wb_cut_dims.xlen + wb_cut_dims.xmin)  / 2 -0.3 + SYMBOL_OFFSET["Sink"], - (wb_cut_dims.ylen  + wb_cut_dims.ymin)  / 2, 0)
    wb_cut_fuse = cq.Sketch()
    for loc in locations_m:
        wb_cut_fuse = wb_cut_fuse.face(wb_cut.moved(loc))
    wb_cut = cq.Workplane("XY").placeSketch(wb_cut_fuse).extrude(SYMBOL_HIGHT)

    wb_base = wb_base.toPending().extrude(SYMBOL_HIGHT).cut(wb_cut)

    return wb_base


def _create_uri_symbols(locations, uri_icon_dims) -> cq.Workplane:
    uri_symbols = cq.Workplane("XY")
    for loc in locations:
        # from dxf
        x, y, rotation = loc
        uri_icon = cq.importers.importDXF("../../src/symbols/urinal.dxf").extrude(SYMBOL_HIGHT)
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
        entry_icon = cq.importers.importDXF("../../src/symbols/P05_37x30.dxf").extrude(SYMBOL_HIGHT)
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
    horizontal_interdot = 2.5
    vertical_interdot = 2.5
    intercell = 6.4
    interline = 11
    dot_height = 1.2
    dot_diameter = 1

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





def _generate_text(
    string: str, size: float, height: float, chamfer: float, rounded_chamfer=True
):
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
                finished_chamfer = chamfer - 0.2
            tmp_wp.add(outline)
            is_first = -1
        out.add(tmp_wp.wires().toPending().extrude(-height - 0.1).edges(">Z").chamfer(finished_chamfer))  # type: ignore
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
        .extrude(Braille.dot_height)
        .faces(">Z")
        .edges()
        .fillet(d - 0.001)
        .translate((d * 2, 0, 0))
    )
    return r


def _place_symbol(legend: cq.Workplane | None, symbol_path: str, symbol_txt: str, rotate: bool = False) -> cq.Workplane:
    start_y = 0
    if legend:
        legend_box = legend.combine().objects[0].BoundingBox()  # type: ignore
        start_y = legend_box.ymin - Braille.interline
    else:
        legend = cq.Workplane("XY")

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

    legend_symbol = legend_symbol.translate((0, start_y, 0))
    legend_symbol_box = legend_symbol.combine().objects[0].BoundingBox()  # type: ignore
    legend = legend.add(legend_symbol)

    legend_box = legend.combine().objects[0].BoundingBox()  # type: ignore

    legend_braille = _generate_braille(_strToBraille(symbol_txt))
    legend_braille_box = legend_braille.combine().objects[0].BoundingBox()  # type: ignore
    # place right to symbol on same height
    legend = legend.add(
        legend_braille.translate(
            (
                legend_symbol_box.xmax + OFFSET_WALL,
                legend_symbol_box.ymin + legend_symbol_box.ylen,
                0,
            )
        )
    )

    return legend



