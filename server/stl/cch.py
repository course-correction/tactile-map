import sys
from pathlib import Path
import cadquery as cq
from map_generator import generate_map, generate_legend
import json
from tqdm import tqdm

OUTPUT_DIR = Path(__file__).parent / "output"
OUTPUT_DIR.mkdir(exist_ok=True)

ROOM_LIST = [
    (
        "00EG_Eingangshalle_barrierefreies_WC_rechts",
        "00EG_Eingangshalle_barrierefreies_WC_rechts.json",
    ),
    (
        "00EG_Eingangshalle_barrierefreies_WC_links",
        "00EG_Eingangshalle_barrierefreies_WC_links.json",
    ),
    ("01UG_unten_links_damen", "01UG_unten_links_damen.json"),
    ("01UG_unten_links_herren", "01UG_unten_links_herren.json"),
    ("01UG_unten_rechts_damen", "01UG_unten_rechts_damen.json"),
    ("01UG_unten_rechts_herren", "01UG_unten_rechts_herren.json"),
    ("00EG_links_accessible", "00EG_links_beh_wc.json"),
    ("00EG_mitte_herren", "00EG_mitte_wc_herren.json"),
    ("00EG_mitte_accessible", "00EG_mitte_beh_wc.json"),
    ("00EG_mitte_damen", "00EG_mitte_wc_damen.json"),
    # ("00EG_buehne_kuenstler", "00EG_buehne_kuenstler.json"),
    # ?("00EG_links_damen", "00EG_links_damen_wc.json"),
    ("00EG_oben_rechts_accessible", "00EG_oben_rechts_beh_wc.json"),
    ("00EG_oben_rechts_damen_a", "00EG_oben_rechts_wc_damen_a.json"),
    ("00EG_oben_rechts_damen_b", "00EG_oben_rechts_wc_damen_b.json"),
    ("00EG_oben_rechts_herren_a", "00EG_oben_rechts_wc_herren_a.json"),
    ("00EG_oben_rechts_herren_b", "00EG_oben_rechts_wc_herren_b.json"),
    # ("00EG_oben_rechts_klein", "00EG_oben_rechts_wc_klein.json"),
    ("01OG_links_herren", "01OG_links_herren_wc.json"),
    ("01OG_links_accessible", "01OG_links_beh_wc.json"),
    ("01OG_links_damen", "01OG_links_damen_wc.json"),
    ("01OG_mitte_damen", "01OG_mitte_damen_wc.json"),
    ("01OG_mitte_accessible", "01OG_mitte_beh_wc.json"),
    ("01OG_mitte_herren", "01OG_mitte_herren_wc.json"),
    # ("01OG_mitte_damen_edit", "01OG_mitte_damen_wc_edit.json"),
    # ("01OG_mitte_oben_damen", "01OG_mitte_oben_damen_wc.json"),
    # ("01OG_mitte_oben_herren", "01OG_mitte_oben_herren_wc.json"),
    ("01OG_rechts_damen", "01OG_rechts_damen_wc.json"),
    ("01OG_rechts_accessible", "01OG_rechts_beh_wc.json"),
    ("01OG_rechts_herren", "01OG_rechts_herren_wc.json"),
    # ("01OG_rechts_oben_damen", "01OG_rechts_oben_damen_wc.json"),
    # ("01OG_rechts_oben_herren", "01OG_rechts_oben_herren_wc.json"),
    ("02OG_links_herren", "01OG_links_herren_wc.json"),
    ("02OG_links_accessible", "01OG_links_beh_wc.json"),
    ("02OG_links_damen", "01OG_links_damen_wc.json"),
    ("02OG_mitte_saal_links_damen", "02OG_mitte_saal_links_damen_wc.json"),
    ("02OG_mitte_saal_links_accessible", "02OG_mitte_saal_links_barr_wc.json"),
    ("02OG_mitte_saal_links_herren", "02OG_mitte_saal_links_herren_wc.json"),
    # ("02OG_mitte_saal_links_oben_damen", "02OG_mitte_saal_links_oben_damen_wc.json"),
    # ("02OG_mitte_saal_links_oben_herren", "02OG_mitte_saal_links_oben_herren_wc.json"),
    # ("02OG_mitte_saal_rechts_oben_damen", "02OG_mitte_saal_rechts_oben_damen_wc.json"),
    # ("02OG_mitte_saal_rechts_oben_herren", "02OG_mitte_saal_rechts_oben_herren_wc.json"),
    ("02OG_mitte_saal_unten_damen", "02OG_mitte_saal_unten_rechts_damen.json"),
    ("02OG_mitte_saal_unten_accessible", "02OG_mitte_saal_unten_rechts_barr.json"),
    ("02OG_mitte_saal_unten_herren", "02OG_mitte_saal_unten_rechts_herren.json"),
    ("02OG_rechts_damen", "01OG_rechts_damen_wc.json"),
    ("02OG_rechts_accessible", "01OG_rechts_beh_wc.json"),
    ("02OG_rechts_herren", "01OG_rechts_herren_wc.json"),
    ("03OG_links_damen", "03OG_links_saal_damen.json"),
    ("03OG_links_herren", "03OG_links_saal_herren.json"),
    # ("03OG_oben_damen", "03OG_oben_damen.json"),
    # ("03OG_oben_herren", "03OG_oben_herren.json"),
    ("03OG_rechts_damen", "03OG_rechts_damen_wc.json"),
    ("03OG_rechts_accessible", "01OG_rechts_beh_wc.json"),
    ("03OG_rechts_herren", "03OG_rechts_herren_wc.json"),
    # ("03OG_links_klein_damen", "03OG_links_klein_damen.json"),
    # ("03OG_links_klein_herren", "03OG_links_klein_herren.json"),
    # ("03OG_oben_links_barr", "03OG_oben_links_barr.json"),
    # ("03OG_oben_rechts_barr", "03OG_oben_rechts_barr.json"),
    ("04OG_damen", "04OG_damen.json"),
    ("04OG_herren", "04OG_herren.json"),
]

filter = "00EG_oben_rechts_herren_b"

if len(sys.argv) > 1:
    ROOM_LIST = [(Path(arg).stem, Path(arg).resolve()) for arg in sys.argv[1:]]
    filter = None

print(f"Total rooms to generate: {len(ROOM_LIST)}")
legend_type_count = {
    (False, False): 0,
    (True, False): 0,
    (False, True): 0,
    (True, True): 0,
}
for room_name, room_file in tqdm(ROOM_LIST):
    if filter and filter not in room_name:
        continue
    room_path = Path(__file__).parent.parent.parent / "out_json" / room_file
    with open(room_path, "r") as f:
        room_data = json.load(f)

    assembly, has_steps, has_urinal = generate_map(room_data)
    legend_type_count[(has_steps, has_urinal)] += 1
    output_path = OUTPUT_DIR / f"{room_name}.stl"
    assembly.export(str(output_path), "STL")
    png_render_options = {
        "width": 1500,
        "height": 1500,
        "color_theme": "default",
        "view": "top",
        "zoom": 1.0,
        "edge_width": 0,
    }

    export_png = OUTPUT_DIR / f"{room_name}.png"
    assembly.exportPNG(file_path=export_png.as_posix(), options=png_render_options)

print("Legend type counts:")
for (has_steps, has_urinal), count in legend_type_count.items():
    print(f"  Steps: {has_steps}, Urinal: {has_urinal} => {count}")

print("Generting legends")
steps_false_urinal_false = generate_legend(False, False)
steps_false_urinal_true = generate_legend(False, True)
steps_true_urinal_false = generate_legend(True, False)
steps_true_urinal_true = generate_legend(True, True)
steps_false_urinal_false.export(
    str(OUTPUT_DIR / "legend_stepsFalse_urinalFalse.stl"), "STL"
)
steps_false_urinal_true.export(
    str(OUTPUT_DIR / "legend_stepsFalse_urinalTrue.stl"), "STL"
)
steps_true_urinal_false.export(
    str(OUTPUT_DIR / "legend_stepsTrue_urinalFalse.stl"), "STL"
)
steps_true_urinal_true.export(
    str(OUTPUT_DIR / "legend_stepsTrue_urinalTrue.stl"), "STL"
)
png_render_options = {
    "width": 800,
    "height": 800,
    "color_theme": "default",
    "view": "top",
    "zoom": 1.0,
    "edge_width": 0,
}
export_png = OUTPUT_DIR / f"legend_stepsFalse_urinalFalse.png"
steps_false_urinal_false.exportPNG(
    file_path=export_png.as_posix(), options=png_render_options
)
export_png = OUTPUT_DIR / f"legend_stepsFalse_urinalTrue.png"
steps_false_urinal_true.exportPNG(
    file_path=export_png.as_posix(), options=png_render_options
)
export_png = OUTPUT_DIR / f"legend_stepsTrue_urinalFalse.png"
steps_true_urinal_false.exportPNG(
    file_path=export_png.as_posix(), options=png_render_options
)
export_png = OUTPUT_DIR / f"legend_stepsTrue_urinalTrue.png"
steps_true_urinal_true.exportPNG(
    file_path=export_png.as_posix(), options=png_render_options
)
