import numpy
from stl import mesh
from pathlib import Path

IN_DIR = Path(__file__).parent / "output"

def print_stl_size(stl_path: Path):
    """Print the size of an STL file."""
    sign_mesh = mesh.Mesh.from_file(str(stl_path))
    min_x = numpy.min(sign_mesh.x)
    max_x = numpy.max(sign_mesh.x)
    min_y = numpy.min(sign_mesh.y)
    max_y = numpy.max(sign_mesh.y)
    size_x = max_x - min_x
    size_y = max_y - min_y
    warn = size_x > 250 or size_y > 250
    if warn:
        print(
            f"!STL: {stl_path.name}, Size X: {size_x:.2f} mm, Size Y: {size_y:.2f} mm"
        )
    else:
        print(
            f"STL: {stl_path.name}, Size X: {size_x:.2f} mm, Size Y: {size_y:.2f} mm"
        )

files = list(IN_DIR.glob("*.stl"))
files.sort()

for stl_file in files:
    print_stl_size(stl_file)