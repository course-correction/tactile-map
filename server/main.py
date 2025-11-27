from tempfile import NamedTemporaryFile
from fastapi import FastAPI, Request, UploadFile
from ezdxf.entities.insert import Insert
from ezdxf.entities.lwpolyline import LWPolyline
from ezdxf.filemanagement import readfile as dxf_readfile
import uvicorn

app = FastAPI()

def start():
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)

@app.post("/dxf_convert")
async def post_dxf_convert(request: Request):
    with NamedTemporaryFile(delete_on_close=False) as fp:
        async for chunk in request.stream():
            fp.write(chunk)
        fp.close()

        doc = dxf_readfile(fp.name)
    
    msp = doc.modelspace()

    inserts = msp.query("INSERT")
    res_blocks = {}

    for e in inserts:
        if not isinstance(e, Insert):
            raise Exception()
        block = e.block()
        if not block:
            continue

        if block.name not in res_blocks:
            res_blocks[block.name] = []

        res_blocks[block.name].append(
            {
                "rotation": e.dxf.rotation,
                "location": e.dxf.insert.xyz,
            }
        )

    res_polylines = {}
    polylines = msp.query("LWPOLYLINE")

    for e in polylines:
        if not isinstance(e, LWPolyline):
            raise Exception()

        if e.dxf.layer not in res_polylines:
            res_polylines[e.dxf.layer] = []

        obj = {
            "vertices": list(map(lambda x: x.xyz, e.vertices_in_ocs())),
            "closed": e.closed,
        }
        res_polylines[e.dxf.layer].append(obj)
        
    return {
        "blocks": res_blocks,
        "polylines": res_polylines,
    }

