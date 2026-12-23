import sys
from pathlib import Path
import cadquery as cq
from map_generator import generate_map, generate_legend
import json
from tqdm import tqdm

OUTPUT_DIR = Path(__file__).parent / "output"
OUTPUT_DIR.mkdir(exist_ok=True)

room_list = []

if len(sys.argv) > 1:
    room_list = [(Path(arg).stem, Path(arg).resolve()) for arg in sys.argv[1:]]

print(f"Total rooms to generate: {len(room_list)}")
legend_type_count = {
    (False, False): 0,
    (True, False): 0,
    (False, True): 0,
    (True, True): 0,
}

for room_name, room_file in tqdm(room_list):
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
