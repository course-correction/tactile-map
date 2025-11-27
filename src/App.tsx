import {
  ChangeEvent,
  ReactNode,
  RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as d3 from "d3";
import * as modD3Axis from "./mod-d3-axis";
import { Poly } from "./geometry";
import { MapDataManager } from "./map-data";

function OpenCad({ onFileSelected }: { onFileSelected: (f: File) => void }) {
  function handleFileInputchange(event: ChangeEvent<HTMLInputElement>): void {
    if (event.target.files == null) {
      return;
    }
    const file = event.target.files[0];
    onFileSelected(file);
  }

  return (
    <div className="pointer-events-auto place-self-center border p-5">
      <p>Select XDF file</p>
      <input
        className="file: file:rounded file:border-2 file:border-black file:bg-blue-400 file:p-2 file:text-white hover:file:border-2 hover:file:border-black hover:file:bg-blue-300"
        type="file"
        accept=".dxf"
        onChange={handleFileInputchange}
      />
    </div>
  );
}

function Button({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      onClick={() => {
        onClick();
      }}
      type="button"
      className="cursor-pointer rounded border border-black bg-gray-200 p-2 text-black hover:border hover:border-black hover:bg-white"
    >
      {children}
    </button>
  );
}

function Tools({ onClip }: { onClip: () => void }) {
  return (
    <div className="pointer-events-auto fixed top-0 right-0 border bg-white p-5">
      <Button onClick={onClip}>Kladderadatsch</Button>
    </div>
  );
}

function LayerSelect({
  wallLayers,
  onWallLayerChange,
}: {
  wallLayers: [string, boolean][];
  onWallLayerChange: (wallLayers: [string, boolean][]) => void;
}) {
  return (
    <div className="pointer-events-auto fixed right-0 bottom-0 border bg-white p-5">
      <p>Wall layers</p>
      <fieldset>
        {wallLayers.map(([layer, isActive]) => {
          return (
            <label key={layer} className="block">
              <input
                type="checkbox"
                value={layer}
                checked={isActive}
                onChange={(e) => {
                  const change = Array.from(wallLayers);
                  for (const idx of change.keys()) {
                    if (change[idx][0] == e.target.value) {
                      change[idx] = [change[idx][0], e.target.checked];
                      break;
                    }
                  }
                  onWallLayerChange(change);
                }}
              />
              {layer}
            </label>
          );
        })}
      </fieldset>
    </div>
  );
}

function ClipTool({
  svgRef,
  clipToolActive,
  onClip,
}: {
  svgRef: RefObject<SVGSVGElement | null>;
  clipToolActive: boolean;
  onClip: (poly: Poly) => void;
}) {
  const [pathPoints, setPathPoints] = useState<Poly | null>();
  const lineXRef = useRef<SVGLineElement>(null);
  const lineYRef = useRef<SVGLineElement>(null);
  const polyOverlayRef = useRef<SVGPathElement>(null);
  const polyAnchorRef = useRef<SVGCircleElement>(null);

  function calcPolyPath(extra: [number, number] | null = null): d3.Path {
    const poly = d3.path();

    if (!svgRef.current || !pathPoints) {
      return poly;
    }

    const { width: width, height: height } =
      svgRef.current.getBoundingClientRect();
    poly.moveTo(0, 0);
    poly.lineTo(width, 0);
    poly.lineTo(width, height);
    poly.lineTo(0, height);
    poly.closePath();

    if (pathPoints.points.length < 2) {
      return poly;
    }

    poly.moveTo(pathPoints.points[0].x, pathPoints.points[0].y);

    for (const point of pathPoints.points) {
      poly.lineTo(point.x, point.y);
    }

    if (extra) {
      poly.lineTo(extra[0], extra[1]);
    }

    poly.closePath();

    return poly;
  }

  useEffect(() => {
    if (
      !svgRef.current ||
      !clipToolActive ||
      !lineXRef.current ||
      !lineYRef.current ||
      !polyOverlayRef.current
    ) {
      return;
    }

    const svg = d3.select(svgRef.current);
    const lineX = d3.select(lineXRef.current);
    const lineY = d3.select(lineYRef.current);
    const polyOverlay = d3.select(polyOverlayRef.current);

    svg.on("mousemove.cliptool", (event) => {
      let [x, y] = d3.pointer(event, svgRef.current);
      if (pathPoints && polyAnchorRef.current?.matches(":hover")) {
        const start = pathPoints.points[0];
        [x, y] = [start.x, start.y];
      }

      lineX.attr("x1", 0).attr("x2", "100%").attr("y1", y).attr("y2", y);
      lineY.attr("y1", 0).attr("y2", "100%").attr("x1", x).attr("x2", x);

      const polyPath = calcPolyPath([x, y]);
      polyOverlay.attr("d", polyPath.toString());
    });

    svg.on("click.cliptool", (event) => {
      if (polyAnchorRef.current?.matches(":hover")) {
        return;
      }
      const [x, y] = d3.pointer(event, svgRef.current);
      setPathPoints((prev) => {
        const newPoints = prev ? [...prev.points, { x, y }] : [{ x, y }];

        return { points: newPoints, closed: false };
      });
    });

    return () => {
      svg.on("mousemove.cliptool", null);
      svg.on("click.cliptool", null);
    };
  }, [
    svgRef,
    clipToolActive,
    lineXRef,
    lineYRef,
    polyOverlayRef,
    pathPoints,
    polyAnchorRef,
  ]);

  return (
    <g>
      <path
        ref={polyOverlayRef}
        fillRule="evenodd"
        className="stroke stroke-black"
        fillOpacity={0.2}
      />
      <line ref={lineXRef} className="stroke-black stroke-1" />
      <line ref={lineYRef} className="stroke-black stroke-1" />
      {pathPoints?.points && (
        <circle
          ref={polyAnchorRef}
          r={8}
          cx={pathPoints.points[0].x}
          cy={pathPoints.points[0].y}
          className="cursor-pointer fill-gray-100 stroke-black stroke-2 hover:fill-white"
          onClick={() => {
            onClip({ points: pathPoints.points, closed: true });
          }}
          onPointerEnter={() => {
            if (svgRef.current) {
              // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any
              const ignore = svgRef.current as any;
              // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
              ignore.clickLock = true;
            }
          }}
          onPointerLeave={() => {
            if (svgRef.current) {
              // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any
              const ignore = svgRef.current as any;
              // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
              delete ignore.clickLock;
            }
          }}
        />
      )}
    </g>
  );
}

function CadSvg({
  mapDataManager,
  wallLayers,
  clipToolActive,
  onClipResult,
}: {
  mapDataManager: MapDataManager;
  wallLayers: string[];
  clipToolActive: boolean;
  onClipResult: (clipPoly: Poly) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const gZoomRef = useRef<SVGGElement>(null);
  const gXRef = useRef<SVGGElement>(null);
  const gYRef = useRef<SVGGElement>(null);

  function xAxis(
    xScale: d3.ScaleLinear<number, number>,
    width: number,
    height: number,
  ) {
    return modD3Axis
      .axisTop(xScale)
      .ticks(((width + 2) / (height + 2)) * 10)
      .tickSize(height)
      .tickPadding(8 - height);
  }

  function yAxis(yScale: d3.ScaleLinear<number, number>, width: number) {
    return modD3Axis
      .axisRight(yScale)
      .ticks(10)
      .tickSize(width)
      .tickPadding(8 - width);
  }

  useEffect(() => {
    if (
      !svgRef.current ||
      !gZoomRef.current ||
      !gXRef.current ||
      !gYRef.current
    ) {
      return;
    }

    const svg = d3.select(svgRef.current);
    const g = d3.select<SVGGElement, unknown>(gZoomRef.current);
    const gX = d3.select<SVGGElement, unknown>(gXRef.current);
    const gY = d3.select<SVGGElement, unknown>(gYRef.current);

    let { width, height } = svgRef.current.getBoundingClientRect();

    let xScale = d3.scaleLinear().domain([0, width]).range([0, width]);
    let yScale = d3.scaleLinear().domain([0, height]).range([0, height]);
    gX.attr("transform", `translate(0,${height.toString()})`).call(
      xAxis(xScale, width, height),
    );
    gY.call(yAxis(yScale, width));

    const zoomBehavior = d3
      .zoom()
      .on("zoom", (event: d3.D3ZoomEvent<SVGSVGElement, unknown>): void => {
        const t = event.transform;
        const newX = t.rescaleX(xScale);
        const newY = t.rescaleY(yScale);
        gX.call(xAxis(newX, width, height));
        gY.call(yAxis(newY, width));
        g.attr("transform", t.toString());
      });

    svg.call(zoomBehavior);

    const handleResize = () => {
      if (!svgRef.current || !gZoomRef.current) {
        return;
      }
      const { width: newW, height: newH } =
        svgRef.current.getBoundingClientRect();

      width = newW;
      height = newH;

      // Update ranges based on new size
      xScale = xScale.range([0, width]);
      yScale = yScale.range([0, height]);

      // Move axes
      gX.attr("transform", `translate(0,${height.toString()})`);

      // Reapply zoom transform so axes redraw correctly
      const t = d3.zoomTransform(gZoomRef.current);
      const newX = t.rescaleX(xScale);
      const newY = t.rescaleY(yScale);

      gX.call(xAxis(newX, width, height));
      gY.call(yAxis(newY, width));
    };

    window.addEventListener("resize", handleResize);

    return () => {
      svg.on(".zoom", null);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  return (
    <svg ref={svgRef} className="fixed h-screen w-screen">
      <style>
        {`
          .tick > line {
            color: rgba(0, 0, 0, 0.2);
            stroke-width: 1px;
            //stroke-dasharray: 10px 10;
            shape-rendering: optimizeSpeed;
          }
          .tick > text {
            font-size: 1.3em;
            color: #555;
          }
          #y-axes text {
            transform: translateY(-1em);
          }
      `}
      </style>
      <g id="x-axes" ref={gXRef} />
      <g id="y-axes" ref={gYRef} />
      <g ref={gZoomRef}>
        <g fill="transparent" stroke="black" strokeWidth="1px">
          {mapDataManager.renderWalls(wallLayers).map(([, polyline]) => {
            const path = d3.path();
            const start = polyline.points[0];
            path.moveTo(start.x, start.y);
            for (const point of polyline.points.slice(1)) {
              path.lineTo(point.x, point.y);
            }
            if (polyline.closed) {
              path.closePath();
            }
            return (
              <path
                key={polyline.id}
                d={path.toString()}
                vectorEffect="non-scaling-stroke"
                shapeRendering="crispEdges"
              />
            );
          })}
        </g>
      </g>
      {clipToolActive && (
        <ClipTool
          svgRef={svgRef}
          clipToolActive={clipToolActive}
          onClip={(clipPoly: Poly) => {
            if (!gZoomRef.current) {
              return;
            }
            const transform = d3.zoomTransform(gZoomRef.current);
            clipPoly.points = clipPoly.points.map((point) => {
              const [x, y] = transform.invert([point.x, point.y]);
              return { x: x, y: y };
            });
            onClipResult(clipPoly);
          }}
        />
      )}
    </svg>
  );
}

function readFileAsync(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const result = reader.result;
      if (result instanceof ArrayBuffer) {
        resolve(result);
      } else {
        reject(new Error("FileReader returned an unexpected result type."));
      }
    };

    reader.onerror = () => {
      reject(reader.error ?? new Error("Unknown FileReader error"));
    };

    reader.readAsArrayBuffer(file);
  });
}

async function fetchCadJSON(bytes: ArrayBuffer): Promise<unknown> {
  const response = await fetch("/api/dxf_convert", {
    method: "POST",
    body: bytes,
  });
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Could not fetch CAD json from server: ${errorText}`);
  }

  return await response.json();
}

export function App() {
  const [cadFile, setCadFile] = useState<File>();
  const [mapDataManager, setMapDataManager] = useState<MapDataManager>();
  const [wallLayers, setWallLayers] = useState<[string, boolean][]>([]);
  const wallLayersVisbile = useMemo<string[]>(() => {
    return wallLayers.filter(([, visible]) => visible).map(([layer]) => layer);
  }, [wallLayers]);
  const [clipToolActive, setClipToolActive] = useState<boolean>(false);

  useEffect(() => {
    if (!cadFile) {
      return;
    }

    let isCanceled = false;
    const loadCad = async () => {
      const dxfFileContent = await readFileAsync(cadFile);
      if (isCanceled) {
        return;
      }
      const cadJson = await fetchCadJSON(dxfFileContent);
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      if (isCanceled) {
        return;
      }
      const mapDataManager = MapDataManager.fromDxfApiJson(cadJson);
      setMapDataManager(mapDataManager);
      setWallLayers(
        mapDataManager
          .getAvailableWallLayers()
          .map((layer: string) => [layer, true]),
      );
    };

    void loadCad();

    return () => {
      isCanceled = true;
    };
  }, [cadFile]);

  return (
    <div>
      {mapDataManager && (
        <CadSvg
          mapDataManager={mapDataManager}
          wallLayers={wallLayersVisbile}
          clipToolActive={clipToolActive}
          onClipResult={(clipPoly: Poly) => {
            setClipToolActive(false);
            setMapDataManager(mapDataManager.applyClip(clipPoly));
          }}
        />
      )}
      <div className="pointer-events-none fixed grid h-dvh w-dvw">
        {!mapDataManager && (
          <OpenCad
            onFileSelected={(f: File) => {
              setCadFile(f);
            }}
          />
        )}
        {mapDataManager && (
          <LayerSelect
            wallLayers={wallLayers}
            onWallLayerChange={setWallLayers}
          />
        )}
        {mapDataManager && (
          <Tools
            onClip={() => {
              setClipToolActive(true);
            }}
          />
        )}
      </div>
    </div>
  );
}
