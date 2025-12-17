import {
  ChangeEvent,
  ComponentType,
  ReactNode,
  RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as d3 from "d3";
import * as modD3Axis from "./mod-d3-axis";
import { Line, Point, PointSet, PointSetId, Poly } from "./geometry";
import {
  DeletePointOperation,
  MapDataManager,
  MapOperation,
  MovePointOperation,
  RemoveLayerOperation,
  SetEntryOperation,
  SymbolReplaceOperation,
} from "./map-data";
import { FinalSvg } from "./FinalSvg";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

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
      <p>Select XDF or native file</p>
      <input
        className="file: file:rounded file:border-2 file:border-black file:bg-blue-400 file:p-2 file:text-white hover:file:border-2 hover:file:border-black hover:file:bg-blue-300"
        type="file"
        accept="*"
        onChange={handleFileInputchange}
      />
    </div>
  );
}

function Button({
  children,
  onClick,
  pressed = false,
}: {
  children: ReactNode;
  onClick: () => void;
  pressed?: boolean;
}) {
  const className =
    "cursor-pointer p-2 text-lg text-black outline outline-offset-0 outline-gray-500 transition  group-hover:outline-black hover:outline-2 hover:-outline-offset-1 hover:outline-black";
  const bgClass = pressed
    ? "bg-blue-300/80 group-hover:bg-blue-300"
    : "bg-white/80 group-hover:bg-white";

  return (
    <button
      onClick={() => {
        onClick();
      }}
      type="button"
      className={`${className} ${bgClass}`}
    >
      {children}
    </button>
  );
}

function Tools({
  activeTool,
  onClip,
  onSurfaceCenterline,
  onHelperline,
  onSnapEnds,
  onEntrySelect,
  onDeletePoint,
  onMovePoint,
  onSave,
  onPreview,
}: {
  activeTool: SelectedTool;
  onClip: () => void;
  onSurfaceCenterline: () => void;
  onHelperline: () => void;
  onSnapEnds: () => void;
  onEntrySelect: () => void;
  onDeletePoint: () => void;
  onMovePoint: () => void;
  onSave: () => void;
  onPreview: () => void;
}) {
  return (
    <div className="group pointer-events-auto fixed -right-px -bottom-px -left-px border border-gray-500 bg-white/50 p-5 backdrop-blur-[1px] transition duration-350 ease-out hover:backdrop-blur-[3px]">
      <div className="relative left-[50%] w-fit translate-x-[-50%] space-x-px">
        <Button onClick={onClip} pressed={activeTool == SelectedTool.Clip}>
          Kladderadatsch
        </Button>
        <Button
          onClick={onSurfaceCenterline}
          pressed={activeTool == SelectedTool.Centerline}
        >
          Surface to Centerline
        </Button>
        <Button
          onClick={onHelperline}
          pressed={activeTool == SelectedTool.Helperline}
        >
          Add Helperline
        </Button>
        <Button
          onClick={onSnapEnds}
          pressed={activeTool == SelectedTool.SnapEnds}
        >
          Snap ends
        </Button>
        <Button
          onClick={onEntrySelect}
          pressed={activeTool == SelectedTool.EntrySelect}
        >
          Select Entry
        </Button>
        <Button
          onClick={onDeletePoint}
          pressed={activeTool == SelectedTool.DeletePoint}
        >
          Remove Point
        </Button>
        <Button
          onClick={onMovePoint}
          pressed={activeTool == SelectedTool.NodeMove}
        >
          Move Point
        </Button>
        <Button onClick={onSave}>SaveJson</Button>
        <Button onClick={onPreview}>Preview</Button>
      </div>
    </div>
  );
}

function ToolCompanion({
  companion,
}: {
  companion: {
    Component: ComponentType;
    props;
  };
}) {
  return (
    <div className="group pointer-events-auto fixed -top-px -right-px space-y-3 rounded-bl-3xl border border-gray-500 bg-white/80 p-5 backdrop-blur-[3px] transition duration-350 ease-out hover:backdrop-blur-[5px]">
      <companion.Component {...companion.props} />
    </div>
  );
}

function LayerSelect({
  visibleWallLayers,
  visibleSymbolLayers,
  mapDataManager,
  onVisibleWallLayersChange,
  onVisibleSymbolLayersChange,
  onDeleteInactiveLayers,
}: {
  visibleWallLayers: string[];
  visibleSymbolLayers: string[];
  mapDataManager: MapDataManager;
  onVisibleWallLayersChange: (visibleWallLayers: string[]) => void;
  onVisibleSymbolLayersChange: (visibleSymbolLayers: string[]) => void;
  onDeleteInactiveLayers: () => void;
}) {
  return (
    <div className="pointer-events-auto fixed -top-px -left-px space-y-3 rounded-br-3xl border border-gray-500 bg-white/80 p-5 backdrop-blur-[3px] transition duration-350 ease-out hover:backdrop-blur-[5px]">
      <h2 className="text-xl">Wall layers</h2>
      <fieldset>
        {mapDataManager.getAvailableWallLayers().map((layer) => {
          const isActive = visibleWallLayers.includes(layer);
          return (
            <label key={layer + (isActive ? "1" : "0")} className="block">
              <input
                type="checkbox"
                value={layer}
                checked={isActive}
                onChange={(e) => {
                  let newVisibleWallLayers = Array.from(visibleWallLayers);
                  if (
                    e.target.checked &&
                    !newVisibleWallLayers.includes(e.target.value)
                  ) {
                    newVisibleWallLayers.push(e.target.value); // This should be a set
                  } else if (!e.target.checked) {
                    newVisibleWallLayers = newVisibleWallLayers.filter(
                      (v) => v != e.target.value,
                    );
                  }
                  onVisibleWallLayersChange(newVisibleWallLayers);
                }}
              />
              {layer}
            </label>
          );
        })}
      </fieldset>
      <h2 className="text-xl">Symbol layers</h2>
      <fieldset>
        {mapDataManager.getAvailableSymbolLayers().map((layer) => {
          const isActive = visibleSymbolLayers.includes(layer);
          return (
            <label key={layer + (isActive ? "1" : "0")} className="block">
              <input
                type="checkbox"
                value={layer}
                checked={isActive}
                onChange={(e) => {
                  let newVisibleSymbolLayers = Array.from(visibleSymbolLayers);
                  if (
                    e.target.checked &&
                    !newVisibleSymbolLayers.includes(e.target.value)
                  ) {
                    newVisibleSymbolLayers.push(e.target.value); // This should be a set
                  } else if (!e.target.checked) {
                    newVisibleSymbolLayers = newVisibleSymbolLayers.filter(
                      (v) => v != e.target.value,
                    );
                  }
                  onVisibleSymbolLayersChange(newVisibleSymbolLayers);
                }}
              />
              {layer}
            </label>
          );
        })}
      </fieldset>
      <Button
        onClick={() => {
          onDeleteInactiveLayers();
        }}
      >
        Delete Inactive
      </Button>
    </div>
  );
}

function ClipTool({
  svgRef,
  onClip,
}: {
  svgRef: RefObject<SVGSVGElement | null>;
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
      let [x, y] = d3.pointer(event, lineXRef.current);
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
      const [x, y] = d3.pointer(event, lineXRef.current);
      setPathPoints((prev) => {
        const newPoints = prev ? [...prev.points, { x, y }] : [{ x, y }];

        return { points: newPoints, closed: false };
      });
    });

    return () => {
      svg.on("mousemove.cliptool", null);
      svg.on("click.cliptool", null);
    };
  }, [svgRef, lineXRef, lineYRef, polyOverlayRef, pathPoints, polyAnchorRef]);

  return (
    <g className="**:[vector-effect:non-scaling-stroke]">
      <path
        ref={polyOverlayRef}
        fillRule="evenodd"
        className="stroke stroke-black"
        fillOpacity={0.2}
      />
      <line ref={lineXRef} className="stroke-black stroke-1" />
      <line ref={lineYRef} className="stroke-black stroke-1" />
      {pathPoints?.points && (
        <path
          strokeLinecap="round"
          fill="none"
          d={`M ${pathPoints.points[0].x.toString()} ${pathPoints.points[0].y.toString()} L ${pathPoints.points[0].x.toString()} ${pathPoints.points[0].y.toString()}`}
          className="cursor-pointer stroke-black stroke-10"
          ref={polyAnchorRef}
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

function CenterlineTool({
  selectedLayers,
  mapDataManager,
  onAddCenterline,
}: {
  selectedLayers: string[];
  mapDataManager: MapDataManager;
  onAddCenterline: (
    centerlines: { centerline: Line; sourceEdges: Line[] }[],
    face: Poly,
  ) => void;
}) {
  const centerlinesWithFaces = useMemo(() => {
    return mapDataManager.renderPlanarFaces(selectedLayers);
  }, [selectedLayers, mapDataManager]);

  const facesDom = centerlinesWithFaces.map(([centerlines, face], idx) => {
    const path = d3.path();
    const start = face.points[0];
    path.moveTo(start.x, start.y);
    for (const point of face.points.slice(1)) {
      path.lineTo(point.x, point.y);
    }
    if (face.closed) {
      path.closePath();
    }
    return (
      <path
        // eslint-disable-next-line @eslint-react/no-array-index-key
        key={idx}
        d={path.toString()}
        vectorEffect="non-scaling-stroke"
        className="stroke cursor-pointer fill-white/50 stroke-black transition hover:fill-blue-300"
        onClick={() => {
          onAddCenterline(centerlines, face);
        }}
      />
    );
  });
  /*
  const centerlinesDom = centerlinesWithFaces.map(([lines, face], idx) => {
    const facePolies = lines.map((poly, jdx) => {
      const path = d3.path();
      const start = poly.points[0];
      path.moveTo(start.x, start.y);
      for (const point of poly.points.slice(1)) {
        path.lineTo(point.x, point.y);
      }
      if (poly.closed) {
        path.closePath();
      }
      return (
        <path
          // eslint-disable-next-line @eslint-react/no-array-index-key
          key={jdx}
          d={path.toString()}
          className="cursor-pointer stroke-black stroke-2"
          vectorEffect="non-scaling-stroke"
        />
      );
    });
    return (
      // eslint-disable-next-line @eslint-react/no-array-index-key
      <g key={idx} className="hover:fill-red-500">
        {facePolies}
      </g>
    );
  });
  */
  return (
    <g>
      <g>{facesDom}</g>
      {
        //<g>{centerlinesDom}</g>
      }
    </g>
  );
}

function HelperlineTool({
  svgRef,
  mapDataManager,
  selectedLayers,
  onAdd,
}: {
  svgRef: RefObject<SVGSVGElement | null>;
  mapDataManager: MapDataManager;
  selectedLayers: string[];
  onAdd: (line: [Point, Point]) => void;
}) {
  const [firstPoint, setFirstPoint] = useState<Point | null>();
  const lineRef = useRef<SVGLineElement>(null);
  const selectables = useMemo(() => {
    const res = new PointSet(
      mapDataManager
        .renderWalls()
        .filter((wallLayer) => selectedLayers.includes(wallLayer.layerName))
        .flatMap((wallLayer) => wallLayer.segments)
        .flatMap((segments) => segments.points),
    );

    if (firstPoint) {
      res.delete(firstPoint);
    }

    return res;
  }, [mapDataManager, selectedLayers, firstPoint]);

  useEffect(() => {
    if (!svgRef.current || !lineRef.current || !firstPoint) {
      return;
    }

    const svg = d3.select(svgRef.current);
    const line = d3.select(lineRef.current);

    line
      .attr("x1", firstPoint.x)
      .attr("y1", firstPoint.y)
      .attr("x2", firstPoint.x)
      .attr("y2", firstPoint.y);

    svg.on("mousemove.helperlinetool", (event: PointerEvent) => {
      // TODO: Add snap to pointer
      const [x, y] = d3.pointer(event, lineRef.current);
      line.attr("x2", x).attr("y2", y);
    });

    return () => {
      svg.on("mousemove.helperlinetool", null);
    };
  }, [svgRef, firstPoint, lineRef]);

  const selectablesDom = Array.from(selectables.values()).map((p) => {
    return (
      <circle
        key={`${p.x.toString()}|${p.y.toString()}`}
        r={0.1} // TODO: Connect to zoom translation
        cx={p.x}
        cy={p.y}
        className="stroke cursor-pointer fill-white stroke-black hover:fill-black"
        vectorEffect="non-scaling-stroke"
        // TODO: check if parent should handle with on listener
        onClick={() => {
          if (!firstPoint) {
            setFirstPoint(p);
          } else {
            const line = d3.select(lineRef.current);

            line
              .attr("x1", firstPoint.x)
              .attr("y1", firstPoint.y)
              .attr("x2", firstPoint.x)
              .attr("y2", firstPoint.y);
            const res: [Point, Point] = [firstPoint, p];
            setFirstPoint(null);
            onAdd(res);
          }
        }}
      />
    );
  });

  return (
    <g>
      <line
        ref={lineRef}
        vectorEffect="non-scaling-stroke"
        className="stroke-black stroke-1"
      />
      <g>{selectablesDom}</g>
    </g>
  );
}

function SnapEndsToolCompanion({
  distance,
  onSetDistance,
  onDoSnap,
}: {
  distance: number;
  onSetDistance: (d: number) => void;
  onDoSnap: () => void;
}) {
  const [inputValue, setInputValue] = useState<string>(distance.toString());

  useEffect(() => {
    // eslint-disable-next-line @eslint-react/hooks-extra/no-direct-set-state-in-use-effect
    setInputValue(distance.toString());
  }, [distance]);

  return (
    <div>
      <label className="mr-2">
        Snap distance:
        <input
          type="number"
          value={inputValue}
          className="ml-2 w-20 border border-black p-1"
          onChange={(e) => {
            const v = parseFloat(e.target.value);
            setInputValue(e.target.value);
            if (!isNaN(v) && v >= 0) {
              onSetDistance(v);
            }
          }}
        />
      </label>
      <Button
        onClick={() => {
          onDoSnap();
        }}
      >
        Apply Snap
      </Button>
    </div>
  );
}

function SnapEndsTool({
  mapDataManager,
  selectedLayers,
  selectedSymbolLayers,
  onSnapEnds,
  setCompanion,
}: {
  mapDataManager: MapDataManager;
  selectedLayers: string[];
  selectedSymbolLayers: string[];
  onSnapEnds: (
    wallUpdate: { wallId: number; newPoints: Point[] }[],
    symbolUpdate: { layer: string; positionDeltas: Point[] }[],
  ) => void;
  setCompanion: (companion: CompanionDescriptor) => void;
}) {
  const [distance, setDistance] = useState<number>(0.025);

  const { subtracted, added, update } = useMemo(() => {
    return mapDataManager.getWallSnapSuggestions(selectedLayers, distance);
  }, [mapDataManager, distance]);

  const { lines: symbolLines, update: symbolUpdate } = useMemo(() => {
    return mapDataManager.getSymbolSnapSuggestions(
      selectedLayers,
      selectedSymbolLayers,
      distance,
    );
  }, [mapDataManager, distance]);

  useEffect(() => {
    setCompanion({
      Component: SnapEndsToolCompanion,
      props: {
        distance: distance,
        onSetDistance: (d: number) => {
          setDistance(d);
        },
        onDoSnap: () => {
          onSnapEnds(update, symbolUpdate);
        },
      },
    });

    return () => {
      setCompanion(null);
    };
  }, [mapDataManager, update, symbolUpdate]);

  const subtractedDom = subtracted.map(({ p1, p2 }, idx) => {
    const path = d3.path();
    path.moveTo(p1.x, p1.y);
    path.lineTo(p2.x, p2.y);
    return (
      <path
        // eslint-disable-next-line @eslint-react/no-array-index-key
        key={idx}
        d={path.toString()}
        vectorEffect="non-scaling-stroke"
        className="stroke cursor-pointer stroke-red-500 stroke-2"
      />
    );
  });

  const addedDom = added.map(({ p1, p2 }, idx) => {
    const path = d3.path();
    path.moveTo(p1.x, p1.y);
    path.lineTo(p2.x, p2.y);
    return (
      <path
        // eslint-disable-next-line @eslint-react/no-array-index-key
        key={idx}
        d={path.toString()}
        vectorEffect="non-scaling-stroke"
        className="stroke cursor-pointer stroke-green-500 stroke-2"
      />
    );
  });

  const symbolAddedDom = symbolLines.map(({ p1, p2 }, idx) => {
    const path = d3.path();
    path.moveTo(p1.x, p1.y);
    path.lineTo(p2.x, p2.y);
    return (
      <path
        // eslint-disable-next-line @eslint-react/no-array-index-key
        key={idx}
        d={path.toString()}
        vectorEffect="non-scaling-stroke"
        className="stroke cursor-pointer stroke-green-700 stroke-2"
      />
    );
  });

  const lineEndPoints = useMemo(() => {
    return mapDataManager
      .renderWalls()
      .filter((wallLayer) => selectedLayers.includes(wallLayer.layerName))
      .flatMap((wallLayer) => wallLayer.segments)
      .filter((poly) => {
        return !poly.closed && poly.points.length >= 2;
      })
      .flatMap((poly) => {
        return [poly.points[0], poly.points[poly.points.length - 1]];
      });
  }, [mapDataManager, selectedLayers]);

  const symbolLineEndPoints = useMemo(() => {
    return mapDataManager
      .renderSymbols()
      .filter((symbolLayer) =>
        selectedSymbolLayers.includes(symbolLayer.getLayerName()),
      )
      .flatMap((symbolLayer) => symbolLayer.getSnapPoints())
      .flat();
  }, [mapDataManager, selectedSymbolLayers]);

  const lineEndPointsDom = lineEndPoints.map((point, idx) => {
    return (
      <circle
        // eslint-disable-next-line @eslint-react/no-array-index-key
        key={idx}
        r={distance}
        cx={point.x}
        cy={point.y}
        className="fill-transparent stroke-black stroke-1"
        vectorEffect="non-scaling-stroke"
      />
    );
  });

  const symbolLineEndPointsDom = symbolLineEndPoints.map((point, idx) => {
    return (
      <circle
        // eslint-disable-next-line @eslint-react/no-array-index-key
        key={idx}
        r={distance}
        cx={point.x}
        cy={point.y}
        className="fill-transparent stroke-black stroke-1"
        vectorEffect="non-scaling-stroke"
      />
    );
  });

  return (
    <g>
      <g>{subtractedDom}</g>
      <g>{addedDom}</g>
      <g>{lineEndPointsDom}</g>
      <g>{symbolAddedDom}</g>
      <g>{symbolLineEndPointsDom}</g>
    </g>
  );
}

function EntrySelectTool({
  svgRef,
  mapDataManager,
  selectedLayers,
  onSelect,
}: {
  svgRef: RefObject<SVGSVGElement | null>;
  mapDataManager: MapDataManager;
  selectedLayers: string[];
  onSelect: (line: [Point, Point]) => void;
}) {
  const [firstPoint, setFirstPoint] = useState<Point | null>();
  const lineRef = useRef<SVGLineElement>(null);
  const selectables = useMemo(() => {
    const res = new PointSet(
      mapDataManager
        .renderWalls()
        .filter((wallLayer) => selectedLayers.includes(wallLayer.layerName))
        .flatMap((wallLayer) => wallLayer.segments)
        .flatMap((segments) => segments.points),
    );

    if (firstPoint) {
      res.delete(firstPoint);
    }

    return res;
  }, [mapDataManager, selectedLayers, firstPoint]);

  useEffect(() => {
    if (!svgRef.current || !lineRef.current || !firstPoint) {
      return;
    }

    const svg = d3.select(svgRef.current);
    const line = d3.select(lineRef.current);

    line.attr("x1", firstPoint.x).attr("y1", firstPoint.y);

    svg.on("mousemove.entryselecttool", (event: PointerEvent) => {
      // TODO: Add snap to pointer
      const [x, y] = d3.pointer(event, lineRef.current);
      line.attr("x2", x).attr("y2", y);
    });

    return () => {
      svg.on("mousemove.entryselecttool", null);
    };
  }, [svgRef, firstPoint, lineRef]);

  const selectablesDom = Array.from(selectables.values()).map((p) => {
    return (
      <circle
        key={`${p.x.toString()}|${p.y.toString()}`}
        r={0.1} // TODO: Connect to zoom translation
        cx={p.x}
        cy={p.y}
        className="stroke cursor-pointer fill-white stroke-black hover:fill-black"
        vectorEffect="non-scaling-stroke"
        // TODO: check if parent should handle with on listener
        onClick={() => {
          if (!firstPoint) {
            setFirstPoint(p);
          } else {
            const res: [Point, Point] = [firstPoint, p];
            onSelect(res);
          }
        }}
      />
    );
  });

  return (
    <g>
      <line
        ref={lineRef}
        vectorEffect="non-scaling-stroke"
        className="stroke-black stroke-1"
      />
      <g>{selectablesDom}</g>
    </g>
  );
}

function RemovePointTool({
  mapDataManager,
  selectedLayers,
  onDelete,
}: {
  mapDataManager: MapDataManager;
  selectedLayers: string[];
  onDelete: (op: DeletePointOperation) => void;
}) {
  const selectables = useMemo(() => {
    const res = mapDataManager
      .renderWalls()
      .filter((wallLayer) => selectedLayers.includes(wallLayer.layerName))
      .flatMap((wallLayer) => wallLayer.segments)
      .flatMap((segment) =>
        segment.points.map((p, idx) => {
          return { point: p, segmentId: segment.id, pointIndex: idx };
        }),
      );

    return res;
  }, [mapDataManager, selectedLayers]);

  const selectablesDom = Array.from(selectables.values()).map((p) => {
    return (
      <circle
        key={`${p.segmentId.toString()}|${p.pointIndex.toString()}`}
        r={0.1} // TODO: Connect to zoom translation
        cx={p.point.x}
        cy={p.point.y}
        className="stroke cursor-pointer fill-white stroke-black hover:fill-red-500"
        vectorEffect="non-scaling-stroke"
        // TODO: check if parent should handle with on listener
        onClick={() => {
          onDelete(new DeletePointOperation(p.segmentId, p.pointIndex));
        }}
      />
    );
  });

  return <g>{selectablesDom}</g>;
}

enum NodeMoveDirection {
  Both,
  Horizontal,
  Vertical,
}

function NodeMoveToolCompanion({
  direction,
  onSetDirection,
}: {
  direction: NodeMoveDirection;
  onSetDirection: (d: NodeMoveDirection) => void;
}) {
  return (
    <div>
      <h2 className="text-xl">Move Direction</h2>
      <Button
        onClick={() => {
          onSetDirection(NodeMoveDirection.Both);
        }}
        pressed={direction == NodeMoveDirection.Both}
      >
        Both
      </Button>
      <Button
        onClick={() => {
          onSetDirection(NodeMoveDirection.Horizontal);
        }}
        pressed={direction == NodeMoveDirection.Horizontal}
      >
        Horizontal
      </Button>
      <Button
        onClick={() => {
          onSetDirection(NodeMoveDirection.Vertical);
        }}
        pressed={direction == NodeMoveDirection.Vertical}
      >
        Vertical
      </Button>
    </div>
  );
}

function NodeMoveTool({
  mapDataManager,
  selectedLayers,
  onMove,
  setCompanion,
}: {
  mapDataManager: MapDataManager;
  selectedLayers: string[];
  onMove: (op: MovePointOperation) => void;
  setCompanion: (companion: CompanionDescriptor) => void;
}) {
  const [direction, setDirection] = useState<NodeMoveDirection>(
    NodeMoveDirection.Both,
  );

  useEffect(() => {
    setCompanion({
      Component: NodeMoveToolCompanion,
      props: {
        direction: direction,
        onSetDirection: (d: NodeMoveDirection) => {
          setDirection(d);
        },
      },
    });

    return () => {
      setCompanion(null);
    };
  }, [direction]);

  function targetPosition(
    direction: NodeMoveDirection,
    sourcePoint: Point,
    referencePoint: Point,
  ): Point {
    switch (direction) {
      case NodeMoveDirection.Both:
        return referencePoint;
      case NodeMoveDirection.Horizontal:
        return { x: referencePoint.x, y: sourcePoint.y };
      case NodeMoveDirection.Vertical:
        return { x: sourcePoint.x, y: referencePoint.y };
      default:
        return referencePoint;
    }
  }

  const [firstPoint, setFirstPoint] = useState<{
    point: Point;
    segmentId: number;
    pointIndex: number;
  } | null>();

  const [referencePoint, setReferencePoint] = useState<Point | null>();
  const targetPoint = useMemo(() => {
    if (!firstPoint || !referencePoint || direction == NodeMoveDirection.Both) {
      return null;
    }

    return targetPosition(direction, firstPoint.point, referencePoint);
  }, [firstPoint, referencePoint, direction]);

  const selectables = useMemo(() => {
    const res = new PointSetId(
      mapDataManager
        .renderWalls()
        .filter((wallLayer) => selectedLayers.includes(wallLayer.layerName))
        .flatMap((wallLayer) => wallLayer.segments)
        .flatMap((segment) =>
          segment.points.map((point, idx) => {
            return { point, segmentId: segment.id, pointIndex: idx };
          }),
        ),
    );

    if (firstPoint) {
      res.delete(firstPoint.point);
    }

    return res;
  }, [mapDataManager, selectedLayers, firstPoint]);

  const [coordFlags, selectablesDom] = useMemo(() => {
    const coordFlags = Array.from(selectables.values()).map(
      ({ point, segmentId, pointIndex }) => {
        return (
          <text
            key={`coord|${segmentId.toString()}|${pointIndex.toString()}`}
            x={point.x + 0.1}
            y={point.y - 0.1}
            fontSize={0.1}
            className="fill-black"
            vectorEffect="non-scaling-stroke"
          >
            {`${point.x.toFixed(2)}, ${point.y.toFixed(2)}`}
          </text>
        );
      },
    );

    const selectablesDom = Array.from(selectables.values()).map(
      ({ point, segmentId, pointIndex }) => {
        return (
          <circle
            key={`move|${segmentId.toString()}|${pointIndex.toString()}`}
            r={0.1} // TODO: Connect to zoom translation
            cx={point.x}
            cy={point.y}
            className="stroke cursor-pointer fill-white stroke-black hover:fill-black"
            vectorEffect="non-scaling-stroke"
            // TODO: check if parent should handle with on listener
            onClick={() => {
              setReferencePoint(null);
              if (!firstPoint) {
                setFirstPoint({ point, segmentId, pointIndex });
              } else {
                const target = targetPosition(
                  direction,
                  firstPoint.point,
                  point,
                );
                setFirstPoint(null);
                onMove(
                  new MovePointOperation(
                    firstPoint.segmentId,
                    firstPoint.pointIndex,
                    target,
                  ),
                );
              }
            }}
            onPointerEnter={() => {
              if (!firstPoint) {
                return;
              }
              setReferencePoint(point);
            }}
            onPointerLeave={() => {
              if (!firstPoint) {
                return;
              }
              setReferencePoint(null);
            }}
          />
        );
      },
    );

    return [coordFlags, selectablesDom];
  }, [selectables]);

  return (
    <g>
      <g>{coordFlags}</g>
      <g>{selectablesDom}</g>
      {firstPoint && (
        <circle
          r={0.1} // TODO: Connect to zoom translation
          cx={firstPoint.point.x}
          cy={firstPoint.point.y}
          className="stroke cursor-pointer fill-black stroke-black"
          vectorEffect="non-scaling-stroke"
          onClick={() => {
            setFirstPoint(null);
          }}
        />
      )}
      {targetPoint && (
        <g>
          {firstPoint && (
            <line
              x1={firstPoint.point.x}
              y1={firstPoint.point.y}
              x2={targetPoint.x}
              y2={targetPoint.y}
              className="stroke-black stroke-2"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {referencePoint && (
            <line
              x1={referencePoint.x}
              y1={referencePoint.y}
              x2={targetPoint.x}
              y2={targetPoint.y}
              className="stroke-black stroke-2"
              vectorEffect="non-scaling-stroke"
            />
          )}
          <circle
            r={0.1} // TODO: Connect to zoom translation
            cx={targetPoint.x}
            cy={targetPoint.y}
            className="stroke fill-blue-300 stroke-black"
            vectorEffect="non-scaling-stroke"
          />
        </g>
      )}
    </g>
  );
}

function CadSvg({
  mapDataManager,
  visibleWallLayers,
  visibleSymbolLayers,
  setCompanion,
  activeTool,
  onClipResult,
  onAddHelpline,
  onAddCenterline,
  onSnapEnds,
  onSelectEntry,
  onDeletePoint,
  onMovePoint,
}: {
  mapDataManager: MapDataManager;
  visibleWallLayers: string[];
  visibleSymbolLayers: string[];
  setCompanion: (companion: CompanionDescriptor) => void;
  activeTool: SelectedTool;
  onClipResult: (clipPoly: Poly) => void;
  onAddHelpline: (helpline: [Point, Point]) => void;
  onAddCenterline: (
    centerlines: { centerline: Line; sourceEdges: Line[] }[],
    face: Poly,
  ) => void;
  onSnapEnds: (
    wallUpdate: { wallId: number; newPoints: Point[] }[],
    symbolUpdate: { layer: string; positionDeltas: Point[] }[],
  ) => void;
  onSelectEntry: (line: [Point, Point]) => void;
  onDeletePoint: (op: DeletePointOperation) => void;
  onMovePoint: (op: MovePointOperation) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const gZoomRef = useRef<SVGGElement>(null);
  const gXRef = useRef<SVGGElement>(null);
  const gYRef = useRef<SVGGElement>(null);

  function xAxis(
    xScale: d3.ScaleLinear<number, number>,
    width: number,
    height: number,
    transition = true,
  ) {
    return (
      modD3Axis
        .axisBottom(xScale)
        //.tickFormat(() => "")
        .ticks(((width + 2) / (height + 2)) * 10)
        .tickSize(height)
        .tickPadding(8 - height)
        .transition(transition)
    );
  }

  function yAxis(
    yScale: d3.ScaleLinear<number, number>,
    width: number,
    transition = true,
  ) {
    return (
      modD3Axis
        .axisRight(yScale)
        //.tickFormat(() => "")
        .ticks(10)
        .tickSize(width)
        .tickPadding(8 - width)
        .transition(transition)
    );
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
    gX.attr("transform", `translate(0,0)`).call(xAxis(xScale, width, height));
    gY.call(yAxis(yScale, width));

    const contentBBox = gZoomRef.current.getBBox();
    const translateExtent: [[number, number], [number, number]] = [
      [
        contentBBox.x - contentBBox.width / 7,
        contentBBox.y - contentBBox.height / 7,
      ],
      [
        contentBBox.x + contentBBox.width + contentBBox.width / 7,
        contentBBox.y + contentBBox.height + contentBBox.height / 7,
      ],
    ];
    const initialScale =
      Math.min(width / contentBBox.width, height / contentBBox.height) * 0.75;

    const zoomBehavior = d3
      .zoom()
      .translateExtent(translateExtent)
      .on("zoom", (event: d3.D3ZoomEvent<SVGSVGElement, unknown>): void => {
        const transition = event.sourceEvent === null ? false : true;
        const t = event.transform;
        const newX = t.rescaleX(xScale);
        const newY = t.rescaleY(yScale);
        gX.call(xAxis(newX, width, height, transition));
        gY.call(yAxis(newY, width, transition));
        g.attr("transform", t.toString());
      });

    zoomBehavior.scaleTo(svg.transition(), initialScale);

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
      gX.attr("transform", `translate(0,0)`);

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
  }, [mapDataManager]);

  const [symbolDefs, symbolInstances] = useMemo(() => {
    const symbols = mapDataManager.renderSymbols();

    const symbolDefsDom = symbols
      .map((symbol) => {
        return {
          layer: symbol.getLayerName(),
          nodes: symbol.renderSvgDefEntry(),
        };
      })
      .flatMap(({ layer, nodes }) => {
        return nodes[0].map((node) => {
          return { layer: layer, node: node };
        });
      });
    const symbolInstancesDom = symbols.flatMap((symbol) => {
      return symbol.renderSymbols(1);
    });

    return [symbolDefsDom, symbolInstancesDom];
  }, [mapDataManager]);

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
        <defs>
          {symbolDefs
            .filter(({ layer }) => visibleSymbolLayers.includes(layer))
            .map(({ layer, node }) => {
              return (
                <g
                  className="fill-transparent stroke-black stroke-1 **:[vector-effect:non-scaling-stroke]"
                  id={`symbol-cad-${layer}`}
                  key={layer}
                >
                  {node}
                </g>
              );
            })}
          {symbolDefs
            .filter(({ layer }) => !visibleSymbolLayers.includes(layer))
            .map(({ layer, node }) => {
              return (
                <g
                  className="fill-transparent stroke-black stroke-1 [stroke-dasharray:0,3] [stroke-linecap:round] **:[vector-effect:non-scaling-stroke]"
                  id={`symbol-cad-${layer}`}
                  key={layer}
                >
                  {node}
                </g>
              );
            })}
        </defs>
        <g fill="transparent" stroke="black" strokeWidth="1px">
          {mapDataManager.renderWalls().flatMap(({ layerName, segments }) => {
            return segments.map((polyline) => {
              const path = d3.path();
              const start = polyline.points[0];
              path.moveTo(start.x, start.y);
              for (const point of polyline.points.slice(1)) {
                path.lineTo(point.x, point.y);
              }
              if (polyline.closed) {
                path.closePath();
              }

              const stroke = visibleWallLayers.includes(layerName)
                ? "stroke-black"
                : "stroke-2 [stroke-dasharray:0,5] [stroke-linecap:round]";

              return (
                <path
                  key={polyline.id}
                  d={path.toString()}
                  vectorEffect="non-scaling-stroke"
                  shapeRendering="crispEdges"
                  className={stroke}
                />
              );
            });
          })}
        </g>
        <g>{symbolInstances}</g>
        {activeTool == SelectedTool.Centerline && (
          <CenterlineTool
            mapDataManager={mapDataManager}
            selectedLayers={visibleWallLayers}
            onAddCenterline={(centerlines, face) => {
              onAddCenterline(centerlines, face);
            }}
          />
        )}
        {activeTool == SelectedTool.Helperline && (
          <HelperlineTool
            svgRef={svgRef}
            mapDataManager={mapDataManager}
            selectedLayers={visibleWallLayers}
            onAdd={(line: [Point, Point]) => {
              onAddHelpline(line);
            }}
          />
        )}
        {activeTool == SelectedTool.SnapEnds && (
          <SnapEndsTool
            mapDataManager={mapDataManager}
            selectedLayers={visibleWallLayers}
            selectedSymbolLayers={visibleSymbolLayers}
            onSnapEnds={onSnapEnds}
            setCompanion={setCompanion}
          />
        )}
        {activeTool == SelectedTool.Clip && (
          <ClipTool
            svgRef={svgRef}
            onClip={(clipPoly: Poly) => {
              onClipResult(clipPoly);
            }}
          />
        )}
        {activeTool == SelectedTool.EntrySelect && (
          <EntrySelectTool
            svgRef={svgRef}
            mapDataManager={mapDataManager}
            selectedLayers={visibleWallLayers}
            onSelect={(line: [Point, Point]) => {
              onSelectEntry(line);
            }}
          />
        )}
        {activeTool == SelectedTool.DeletePoint && (
          <RemovePointTool
            mapDataManager={mapDataManager}
            selectedLayers={visibleWallLayers}
            onDelete={onDeletePoint}
          />
        )}
        {activeTool == SelectedTool.NodeMove && (
          <NodeMoveTool
            mapDataManager={mapDataManager}
            selectedLayers={visibleWallLayers}
            onMove={onMovePoint}
            setCompanion={setCompanion}
          />
        )}
      </g>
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

type CompanionDescriptor = {
  Component: ComponentType;
  props;
} | null;

enum SelectedTool {
  None,
  Clip,
  Centerline,
  Helperline,
  SnapEnds,
  EntrySelect,
  DeletePoint,
  NodeMove,
}

function LineEdit({
  mapDataManager,
  onAddCenterline,
  onClipResult,
  onAddHelpline,
  onSnapEnds,
  onEditOperation,
  onSave,
  onPreview,
}: {
  mapDataManager: MapDataManager;
  onAddCenterline: (
    centerlines: { centerline: Line; sourceEdges: Line[] }[],
    face: Poly,
  ) => void;
  onClipResult: (clipPoly: Poly) => void;
  onAddHelpline: (helpline: [Point, Point]) => void;
  onSnapEnds: (
    wallUpdate: { wallId: number; newPoints: Point[] }[],
    symbolUpdate: { layer: string; positionDeltas: Point[] }[],
  ) => void;
  onEditOperation: (op: MapOperation) => void;
  onSave: () => void;
  onPreview: () => void;
}) {
  const [activeTool, setActiveTool] = useState<SelectedTool>(SelectedTool.None);
  const [visibleWallLayers, setVisibleWallLayers] = useState<string[]>(
    mapDataManager.getAvailableWallLayers(),
  );
  const [visibleSymbolLayers, setVisibleSymbolLayers] = useState<string[]>(
    mapDataManager.getAvailableSymbolLayers(),
  );

  const [companion, setCompanion] = useState<CompanionDescriptor>(null);

  function setActiveToolWrapper(sourceTool: SelectedTool) {
    setActiveTool((selected) => {
      if (selected === sourceTool) {
        return SelectedTool.None;
      }
      return sourceTool;
    });
  }

  return (
    <div>
      <CadSvg
        mapDataManager={mapDataManager}
        visibleWallLayers={visibleWallLayers}
        visibleSymbolLayers={visibleSymbolLayers}
        activeTool={activeTool}
        setCompanion={setCompanion}
        onAddCenterline={(
          centerlines: { centerline: Line; sourceEdges: Line[] }[],
          face: Poly,
        ) => {
          onAddCenterline(centerlines, face);
        }}
        onClipResult={(clipPoly: Poly) => {
          onClipResult(clipPoly);
          setActiveToolWrapper(SelectedTool.None);
        }}
        onAddHelpline={(helpline: [Point, Point]) => {
          onAddHelpline(helpline);
          if (!visibleWallLayers.includes("Helplines")) {
            setVisibleWallLayers([...visibleWallLayers, "Helplines"]);
          }
        }}
        onSnapEnds={(wallUpdate, symbolUpdate) => {
          onSnapEnds(wallUpdate, symbolUpdate);
          setActiveToolWrapper(SelectedTool.None);
        }}
        onSelectEntry={(line: [Point, Point]) => {
          const op = new SetEntryOperation(line);
          onEditOperation(op);
          if (!visibleSymbolLayers.includes("Entry")) {
            setVisibleSymbolLayers([...visibleSymbolLayers, "Entry"]);
          }
          setActiveToolWrapper(SelectedTool.None);
        }}
        onDeletePoint={(op: DeletePointOperation) => {
          onEditOperation(op);
        }}
        onMovePoint={(op: MovePointOperation) => {
          onEditOperation(op);
        }}
      />
      <div className="pointer-events-none fixed grid h-dvh w-dvw">
        <LayerSelect
          visibleWallLayers={visibleWallLayers}
          visibleSymbolLayers={visibleSymbolLayers}
          mapDataManager={mapDataManager}
          onVisibleWallLayersChange={setVisibleWallLayers}
          onVisibleSymbolLayersChange={setVisibleSymbolLayers}
          onDeleteInactiveLayers={() => {
            const wallLayerNames = mapDataManager
              .getAvailableWallLayers()
              .filter((layer) => !visibleWallLayers.includes(layer));
            const symbolLayerNames = mapDataManager
              .getAvailableSymbolLayers()
              .filter((layer) => !visibleSymbolLayers.includes(layer));
            const op = new RemoveLayerOperation(
              wallLayerNames,
              symbolLayerNames,
            );
            onEditOperation(op);
          }}
        />
        <Tools
          onClip={() => {
            setActiveToolWrapper(SelectedTool.Clip);
          }}
          onSurfaceCenterline={() => {
            setActiveToolWrapper(SelectedTool.Centerline);
          }}
          onHelperline={() => {
            setActiveToolWrapper(SelectedTool.Helperline);
          }}
          onSnapEnds={() => {
            setActiveToolWrapper(SelectedTool.SnapEnds);
          }}
          onEntrySelect={() => {
            setActiveToolWrapper(SelectedTool.EntrySelect);
          }}
          onDeletePoint={() => {
            setActiveToolWrapper(SelectedTool.DeletePoint);
          }}
          onMovePoint={() => {
            setActiveToolWrapper(SelectedTool.NodeMove);
          }}
          activeTool={activeTool}
          onSave={onSave}
          onPreview={onPreview}
        />
        {companion && <ToolCompanion companion={companion} />}
      </div>
    </div>
  );
}

function saveFile(text: string, filename: string) {
  const blob = new Blob([text]);
  const file = new File([blob], filename, {
    type: "application/json",
  });
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function saveSvg(map: MapDataManager, filename: string) {
  const div = document.createElement("div");
  const root = createRoot(div);
  // eslint-disable-next-line @eslint-react/dom/no-flush-sync
  flushSync(() => {
    root.render(<FinalSvg mapDataManager={map} />);
  });
  console.log(div.innerHTML);
  const blob = new Blob([div.innerHTML]);
  const file = new File([blob], filename, {
    type: "image/svg+xml",
  });
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function App() {
  const [cadFile, setCadFile] = useState<File>();
  const [mapDataManager, setMapDataManager] = useState<MapDataManager>();
  const [previewMode, setPreviewMode] = useState<boolean>(false);

  useEffect(() => {
    if (!cadFile) {
      return;
    }

    let isCanceled = false;
    const loadCad = async () => {
      let mapDataManager: MapDataManager;
      if (cadFile.name.toLowerCase().endsWith(".dxf")) {
        const dxfFileContent = await readFileAsync(cadFile);
        if (isCanceled) {
          return;
        }
        const cadJson = await fetchCadJSON(dxfFileContent);
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        if (isCanceled) {
          return;
        }
        mapDataManager = MapDataManager.fromDxfApiJson(cadJson);
      } else {
        mapDataManager = MapDataManager.loadFromJson(await cadFile.text());
      }
      setMapDataManager(mapDataManager);
    };

    void loadCad();

    return () => {
      isCanceled = true;
    };
  }, [cadFile]);

  return (
    <div>
      {mapDataManager && !previewMode && (
        <LineEdit
          mapDataManager={mapDataManager}
          onAddCenterline={(
            centerlines: { centerline: Line; sourceEdges: Line[] }[],
            face: Poly,
          ) => {
            setMapDataManager(mapDataManager.addCenterline(centerlines, face));
          }}
          onClipResult={(clipPoly: Poly) => {
            setMapDataManager(mapDataManager.applyClip(clipPoly));
          }}
          onAddHelpline={(helpline: [Point, Point]) => {
            setMapDataManager(mapDataManager.addHelpline(helpline));
          }}
          onSnapEnds={(wallUpdate, symbolUpdate) => {
            setMapDataManager(
              mapDataManager.applySnapUpdate(wallUpdate, symbolUpdate),
            );
          }}
          onEditOperation={(op) => {
            setMapDataManager(mapDataManager.applyOperation(op));
          }}
          onSave={() => {
            const exportData = mapDataManager.saveToJson();
            saveFile(exportData, "map.json");
          }}
          onPreview={() => {
            setMapDataManager(
              mapDataManager.applyOperation(new SymbolReplaceOperation()),
            );
            setPreviewMode((prev) => !prev);
          }}
        />
      )}
      {mapDataManager && previewMode && (
        <div>
          <Button
            onClick={() => {
              saveSvg(mapDataManager, "map.svg");
            }}
          >
            Save SVG
          </Button>
          <FinalSvg mapDataManager={mapDataManager} />
        </div>
      )}
      <div className="pointer-events-none fixed grid h-dvh w-dvw">
        {!mapDataManager && (
          <OpenCad
            onFileSelected={(f: File) => {
              setCadFile(f);
            }}
          />
        )}
      </div>
    </div>
  );
}
