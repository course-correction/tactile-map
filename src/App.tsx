import {
  ChangeEvent,
  cloneElement,
  ComponentType,
  ReactNode,
  RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as d3 from "d3";
import * as modD3Axis from "./mod-d3-axis";
import { Line, Point, PointSet, PointSetId, Poly } from "./geometry";
import {
  backgroundCorners,
  backgroundTransform,
  MapDataManager,
  MapOperation,
  MovePointOperation,
  NATIVE_SYMBOL_TYPES,
  NativeSymbolLayer,
  RemoveLayerOperation,
  SetEntryOperation,
  SYMBOL_OFFSET_MM,
  SymbolReplaceOperation,
} from "./map-data";
import {
  AddSymbolTool,
  BackgroundTool,
  CompanionDescriptor,
  CompanionPortal,
  DrawWallTool,
  EditorContext,
  Hint,
  NumberField,
  ScalePanel,
  SelectTool,
  SnapSettings,
} from "./editor-tools";
import { FinalSvg } from "./FinalSvg";
import { SetScaleOperation } from "./edit-operations";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

function OpenCad({
  onFileSelected,
  onNewEmpty,
}: {
  onFileSelected: (f: File) => void;
  onNewEmpty: () => void;
}) {
  function handleFileInputchange(event: ChangeEvent<HTMLInputElement>): void {
    if (event.target.files == null) {
      return;
    }
    const file = event.target.files[0];
    onFileSelected(file);
  }

  return (
    <div className="pointer-events-auto place-self-center space-y-6 border p-5">
      <div className="space-y-2">
        <p>Start from scratch</p>
        <Button onClick={onNewEmpty}>New empty map</Button>
        <p className="max-w-80 text-sm text-gray-600">
          A PDF, SVG, PNG or JPEG floor plan can be added as background to trace over.
        </p>
      </div>
      <div className="space-y-2">
        <p>Open a DXF file or a saved map (.json)</p>
        <input
          className="file: file:rounded file:border-2 file:border-black file:bg-blue-400 file:p-2 file:text-white hover:file:border-2 hover:file:border-black hover:file:bg-blue-300"
          type="file"
          accept="*"
          onChange={handleFileInputchange}
        />
      </div>
    </div>
  );
}

function Button({
  children,
  onClick,
  pressed = false,
  title,
  disabled = false,
}: {
  children: ReactNode;
  onClick: () => void;
  pressed?: boolean;
  title?: string;
  disabled?: boolean;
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
      title={title}
      disabled={disabled}
      className={`${className} ${bgClass} disabled:cursor-default disabled:opacity-40`}
    >
      {children}
    </button>
  );
}

function Tools({
  activeTool,
  onToggleTool,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onFitView,
  onSave,
  onPreview,
  showCadTools,
  onToggleCadTools,
}: {
  activeTool: SelectedTool;
  onToggleTool: (tool: SelectedTool) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onFitView: () => void;
  onSave: () => void;
  onPreview: () => void;
  showCadTools: boolean;
  onToggleCadTools: () => void;
}) {
  const toolButton = (tool: SelectedTool, label: string, title?: string) => (
    <Button
      onClick={() => {
        onToggleTool(tool);
      }}
      pressed={activeTool == tool}
      title={title}
    >
      {label}
    </Button>
  );

  return (
    <div className="group pointer-events-auto fixed -right-px -bottom-px -left-px space-y-2 border border-gray-500 bg-white/50 p-3 backdrop-blur-[1px] transition duration-350 ease-out hover:backdrop-blur-[3px]">
      <div className="relative left-[50%] flex w-fit translate-x-[-50%] flex-wrap justify-center gap-x-4 gap-y-1">
        <div className="space-x-px">
          {toolButton(SelectedTool.Select, "Select / Move", "V")}
          {toolButton(SelectedTool.DrawWall, "Draw Wall", "W")}
          {toolButton(SelectedTool.AddSymbol, "Add Symbol", "S")}
          {toolButton(SelectedTool.EntrySelect, "Add Entry", "E")}
          {toolButton(SelectedTool.Background, "Background", "B")}
        </div>
        <div className="space-x-px">
          <Button onClick={onUndo} disabled={!canUndo} title="Ctrl+Z">
            Undo
          </Button>
          <Button onClick={onRedo} disabled={!canRedo} title="Ctrl+Shift+Z">
            Redo
          </Button>
          <Button onClick={onFitView} title="F">
            Fit view
          </Button>
        </div>
        <div className="space-x-px">
          <Button onClick={onSave}>SaveJson</Button>
          <Button onClick={onPreview}>Preview</Button>
          <Button onClick={onToggleCadTools} pressed={showCadTools}>
            CAD import tools (buggy) {showCadTools ? "▾" : "▸"}
          </Button>
        </div>
      </div>
      {showCadTools && (
        <div className="relative left-[50%] w-fit translate-x-[-50%] space-x-px">
          {toolButton(SelectedTool.Clip, "Kladderadatsch")}
          {toolButton(SelectedTool.Centerline, "Surface to Centerline")}
          {toolButton(SelectedTool.Helperline, "Add Helperline")}
          {toolButton(SelectedTool.SnapEnds, "Snap ends")}
          {toolButton(SelectedTool.NodeMove, "Move Point")}
        </div>
      )}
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
  children,
}: {
  visibleWallLayers: string[];
  visibleSymbolLayers: string[];
  mapDataManager: MapDataManager;
  onVisibleWallLayersChange: (visibleWallLayers: string[]) => void;
  onVisibleSymbolLayersChange: (visibleSymbolLayers: string[]) => void;
  onDeleteInactiveLayers: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="pointer-events-auto fixed -top-px -left-px max-h-[calc(100dvh-9rem)] space-y-3 overflow-y-auto rounded-br-3xl border border-gray-500 bg-white/80 p-5 backdrop-blur-[3px] transition duration-350 ease-out hover:backdrop-blur-[5px]">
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
      {children}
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
  onMovePoint,
  showBackground,
  fitRequest,
  renderOverlay,
}: {
  mapDataManager: MapDataManager;
  visibleWallLayers: string[];
  visibleSymbolLayers: string[];
  setCompanion: (companion: CompanionDescriptor) => void;
  activeTool: SelectedTool;
  showBackground: boolean;
  /** Increment to fit the view to the content. */
  fitRequest: number;
  renderOverlay?: (args: {
    svgRef: RefObject<SVGSVGElement | null>;
    zoomGroupRef: RefObject<SVGGElement | null>;
    zoomK: number;
  }) => ReactNode;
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

  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown>>(null);
  const [zoomK, setZoomK] = useState(1);
  const mapRef = useRef(mapDataManager);
  mapRef.current = mapDataManager;

  const fitView = useCallback((animate: boolean) => {
    if (!svgRef.current || !zoomRef.current) {
      return;
    }
    const { width, height } = svgRef.current.getBoundingClientRect();
    const b = contentBounds(mapRef.current);
    const bw = Math.max(b.maxX - b.minX, 0.5);
    const bh = Math.max(b.maxY - b.minY, 0.5);
    const k = Math.min(width / bw, height / bh) * 0.75;
    const t = d3.zoomIdentity
      .translate(
        width / 2 - (k * (b.minX + b.maxX)) / 2,
        height / 2 - (k * (b.minY + b.maxY)) / 2,
      )
      .scale(k);
    const svg = d3.select(svgRef.current);
    if (animate) {
      svg.transition().duration(400).call(zoomRef.current.transform, t);
    } else {
      svg.call(zoomRef.current.transform, t);
    }
  }, []);

  // Zoom / pan + axes. Set up once; edits must not reset the view.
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

    const zoomBehavior = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.5, 50000])
      .filter((event: MouseEvent & { target: Element | null }) => {
        // Elements marked with data-drag handle their own pointer dragging.
        if (event.type !== "wheel" && event.target?.closest("[data-drag]")) {
          return false;
        }
        return (!event.ctrlKey || event.type === "wheel") && !event.button;
      })
      .on("zoom", (event: d3.D3ZoomEvent<SVGSVGElement, unknown>): void => {
        const transition = event.sourceEvent === null ? false : true;
        const t = event.transform;
        const newX = t.rescaleX(xScale);
        const newY = t.rescaleY(yScale);
        gX.call(xAxis(newX, width, height, transition));
        gY.call(yAxis(newY, width, transition));
        g.attr("transform", t.toString());
        setZoomK((prev) => (Math.abs(prev - t.k) / prev > 0.02 ? t.k : prev));
      });
    zoomRef.current = zoomBehavior;

    svg.call(zoomBehavior);
    svg.on("dblclick.zoom", null); // double click is used by the tools
    fitView(false);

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
      const t = d3.zoomTransform(svgRef.current);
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
  }, [fitView]);

  useEffect(() => {
    if (fitRequest > 0) {
      fitView(true);
    }
  }, [fitRequest, fitView]);

  const mmPerUnit = mapDataManager.mmPerUnit;
  const nativeSymbolDefs = useMemo(
    () =>
      NATIVE_SYMBOL_TYPES.flatMap((type) => {
        const [nodes, w, h] = new NativeSymbolLayer(
          type,
          [],
          [],
        ).renderSvgDefEntry();
        return nodes.map((node) =>
          // eslint-disable-next-line @eslint-react/no-clone-element
          cloneElement(node, {
            width: (w / mmPerUnit).toString(),
            height: (h / mmPerUnit).toString(),
          }),
        );
      }),
    [mmPerUnit],
  );

  const [symbolDefs, symbolInstances] = useMemo(() => {
    const symbols = mapDataManager.renderSymbols();

    // Native symbols share the defs in nativeSymbolDefs.
    const symbolDefsDom = symbols
      .filter((symbol) => !(symbol instanceof NativeSymbolLayer))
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
    const symbolInstancesDom = symbols.map((symbol, idx) => {
      const name = symbol.getLayerName();
      if (symbol instanceof NativeSymbolLayer) {
        return (
          <g
            // eslint-disable-next-line @eslint-react/no-array-index-key
            key={idx}
            opacity={visibleSymbolLayers.includes(name) ? 1 : 0.3}
          >
            {symbol.renderSymbols(mmPerUnit, SYMBOL_OFFSET_MM.get(name))}
          </g>
        );
      }
      return (
        // eslint-disable-next-line @eslint-react/no-array-index-key
        <g key={idx}>{symbol.renderSymbols(1)}</g>
      );
    });

    return [symbolDefsDom, symbolInstancesDom];
  }, [mapDataManager, visibleSymbolLayers]);

  const background = mapDataManager.background;

  return (
    <svg ref={svgRef} className="fixed h-screen w-screen select-none">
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
        {showBackground && background && (
          <image
            href={background.href}
            x={background.x}
            y={background.y}
            width={background.width}
            height={background.height}
            transform={backgroundTransform(background)}
            opacity={background.opacity}
            preserveAspectRatio="none"
            pointerEvents="none"
          />
        )}
        <defs>
          {nativeSymbolDefs}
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
        {activeTool == SelectedTool.NodeMove && (
          <NodeMoveTool
            mapDataManager={mapDataManager}
            selectedLayers={visibleWallLayers}
            onMove={onMovePoint}
            setCompanion={setCompanion}
          />
        )}
        {renderOverlay?.({ svgRef, zoomGroupRef: gZoomRef, zoomK })}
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

/**
 * Bounding box of the drawn map (walls and symbols). Falls back to the
 * background while nothing is drawn, then to a default 20 x 15 m area.
 */
function contentBounds(map: MapDataManager): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x: number, y: number) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const layer of map.renderWalls()) {
    for (const segment of layer.segments) {
      for (const p of segment.points) {
        add(p.x, p.y);
      }
    }
  }
  for (const layer of map.renderSymbols()) {
    const offsetMm = SYMBOL_OFFSET_MM.get(layer.getLayerName());
    for (const corner of layer.getFootprints(map.mmPerUnit, offsetMm).flat()) {
      add(corner.x, corner.y);
    }
  }
  if (!isFinite(minX) && map.background) {
    for (const corner of backgroundCorners(map.background)) {
      add(corner.x, corner.y);
    }
  }
  if (!isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 20, maxY: 15 };
  }
  return { minX, minY, maxX, maxY };
}

enum SelectedTool {
  None,
  Select,
  DrawWall,
  AddSymbol,
  Background,
  Clip,
  Centerline,
  Helperline,
  SnapEnds,
  EntrySelect,
  NodeMove,
}

function LineEdit({
  mapDataManager,
  initialTool,
  onAddCenterline,
  onClipResult,
  onAddHelpline,
  onSnapEnds,
  onEditOperation,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onSave,
  onPreview,
}: {
  mapDataManager: MapDataManager;
  initialTool: SelectedTool;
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
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onSave: () => void;
  onPreview: () => void;
}) {
  const [activeTool, setActiveTool] = useState<SelectedTool>(initialTool);
  const [showCadTools, setShowCadTools] = useState(
    initialTool === SelectedTool.None,
  );
  // Track hidden (not visible) layers, so that newly created layers show up.
  const [hiddenWallLayers, setHiddenWallLayers] = useState<string[]>([]);
  const [hiddenSymbolLayers, setHiddenSymbolLayers] = useState<string[]>([]);
  const [snapSettings, setSnapSettings] = useState<SnapSettings>({
    grid: 0.05,
    geometry: true,
  });
  const [showBackground, setShowBackground] = useState(true);
  const [fitRequest, setFitRequest] = useState(0);

  // Operation previewed while dragging; committed on release.
  const [draft, setDraft] = useState<MapOperation | null>(null);
  const displayMap = useMemo(
    () => (draft ? mapDataManager.applyOperation(draft) : mapDataManager),
    [draft, mapDataManager],
  );

  const visibleWallLayers = useMemo(
    () =>
      mapDataManager
        .getAvailableWallLayers()
        .filter((l) => !hiddenWallLayers.includes(l)),
    [mapDataManager, hiddenWallLayers],
  );
  const visibleSymbolLayers = useMemo(
    () =>
      mapDataManager
        .getAvailableSymbolLayers()
        .filter((l) => !hiddenSymbolLayers.includes(l)),
    [mapDataManager, hiddenSymbolLayers],
  );
  function setVisibleWallLayers(visible: string[]) {
    setHiddenWallLayers(
      mapDataManager
        .getAvailableWallLayers()
        .filter((l) => !visible.includes(l)),
    );
  }
  function setVisibleSymbolLayers(visible: string[]) {
    setHiddenSymbolLayers(
      mapDataManager
        .getAvailableSymbolLayers()
        .filter((l) => !visible.includes(l)),
    );
  }

  const [companion, setCompanion] = useState<CompanionDescriptor>(null);
  // Panel host for the drawing tools (they render into it with a portal).
  const [companionHost, setCompanionHost] = useState<HTMLDivElement | null>(
    null,
  );

  function setActiveToolWrapper(sourceTool: SelectedTool) {
    setActiveTool((selected) => {
      if (selected === sourceTool) {
        return SelectedTool.None;
      }
      return sourceTool;
    });
  }

  const commitOperation = useCallback(
    (op: MapOperation) => {
      setDraft(null);
      onEditOperation(op);
    },
    [onEditOperation],
  );

  const fitView = useCallback(() => {
    setFitRequest((n) => n + 1);
  }, []);

  // Tool shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }
      const tool = {
        v: SelectedTool.Select,
        w: SelectedTool.DrawWall,
        s: SelectedTool.AddSymbol,
        e: SelectedTool.EntrySelect,
        b: SelectedTool.Background,
      }[e.key];
      if (tool !== undefined) {
        setActiveTool(tool);
      } else if (e.key === "f") {
        fitView();
      }
    };
    window.addEventListener("keydown", handler);
    return () => {
      window.removeEventListener("keydown", handler);
    };
  }, [fitView]);

  return (
    <div>
      <CadSvg
        mapDataManager={displayMap}
        visibleWallLayers={visibleWallLayers}
        visibleSymbolLayers={visibleSymbolLayers}
        activeTool={activeTool}
        setCompanion={setCompanion}
        showBackground={showBackground}
        fitRequest={fitRequest}
        renderOverlay={({ svgRef, zoomGroupRef, zoomK }) => {
          const ctx: EditorContext = {
            map: displayMap,
            visibleWallLayers,
            visibleSymbolLayers,
            svgRef,
            zoomGroupRef,
            zoomK,
            snap: snapSettings,
            onDraft: setDraft,
            onCommit: commitOperation,
            companionHost,
            onFitView: fitView,
          };
          switch (activeTool) {
            case SelectedTool.Select:
              return <SelectTool ctx={ctx} />;
            case SelectedTool.DrawWall:
              return <DrawWallTool ctx={ctx} />;
            case SelectedTool.AddSymbol:
              return <AddSymbolTool ctx={ctx} />;
            case SelectedTool.Background:
              return <BackgroundTool ctx={ctx} />;
            case SelectedTool.EntrySelect:
              // The tool itself is rendered by CadSvg, this is only its panel.
              return (
                <CompanionPortal
                  host={companionHost}
                  companion={{
                    Component: Hint,
                    props: {
                      children: (
                        <>
                          <b>Add Entry:</b> Select two wall vertices. Entry
                          symbol is placed in the middle. The map is reoriented,
                          so that the entry is on the bottom of the map.
                        </>
                      ),
                    },
                  }}
                />
              );
            default:
              return null;
          }
        }}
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
          fitView(); // reorienting can move the map out of view
          if (!visibleSymbolLayers.includes("Entry")) {
            setVisibleSymbolLayers([...visibleSymbolLayers, "Entry"]);
          }
          setActiveToolWrapper(SelectedTool.None);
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
        >
          {mapDataManager.background && (
            <label className="block">
              <input
                type="checkbox"
                checked={showBackground}
                onChange={(e) => {
                  setShowBackground(e.target.checked);
                }}
              />
              Background image
            </label>
          )}
          <h2 className="text-xl">Tactile map scale</h2>
          <ScalePanel
            map={displayMap}
            onSetScale={(mmPerUnit) => {
              commitOperation(new SetScaleOperation(mmPerUnit));
            }}
          />
          <h2 className="text-xl">Snapping</h2>
          <div className="space-y-1">
            <NumberField
              label="Grid"
              value={snapSettings.grid}
              className="w-16"
              onCommit={(grid) => {
                setSnapSettings({ ...snapSettings, grid: Math.max(0, grid) });
              }}
            />
            <label className="block">
              <input
                type="checkbox"
                checked={snapSettings.geometry}
                onChange={(e) => {
                  setSnapSettings({
                    ...snapSettings,
                    geometry: e.target.checked,
                  });
                }}
              />
              Snap to walls
            </label>
            <p className="max-w-52 text-xs text-gray-600">
              Grid 0 turns grid snapping off. Hold Alt while dragging or
              drawing to ignore walls.
            </p>
          </div>
        </LayerSelect>
        <Tools
          activeTool={activeTool}
          onToggleTool={setActiveToolWrapper}
          onUndo={onUndo}
          onRedo={onRedo}
          canUndo={canUndo}
          canRedo={canRedo}
          onFitView={fitView}
          onSave={onSave}
          onPreview={onPreview}
          showCadTools={showCadTools}
          onToggleCadTools={() => {
            setShowCadTools((v) => !v);
          }}
        />
        {companion && <ToolCompanion companion={companion} />}
        <div
          ref={setCompanionHost}
          className="pointer-events-auto fixed -top-px -right-px max-h-[calc(100dvh-9rem)] space-y-3 overflow-y-auto rounded-bl-3xl border border-gray-500 bg-white/80 p-5 backdrop-blur-[3px] empty:hidden"
        />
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

interface History {
  past: MapDataManager[];
  present: MapDataManager | undefined;
  future: MapDataManager[];
}

const MAX_HISTORY = 200;

export function App() {
  const [cadFile, setCadFile] = useState<File>();
  const [history, setHistory] = useState<History>({
    past: [],
    present: undefined,
    future: [],
  });
  const mapDataManager = history.present;
  const [initialTool, setInitialTool] = useState(SelectedTool.Select);
  const [previewMode, setPreviewMode] = useState<boolean>(false);

  /** Replace the map without undo history (loading a file / new map). */
  function loadMap(map: MapDataManager) {
    setHistory({ past: [], present: map, future: [] });
  }

  /** Apply an edit, recording the previous state for undo. */
  const commit = useCallback(
    (update: (map: MapDataManager) => MapDataManager) => {
      setHistory((h) =>
        h.present
          ? {
              past: [...h.past, h.present].slice(-MAX_HISTORY),
              present: update(h.present),
              future: [],
            }
          : h,
      );
    },
    [],
  );

  const undo = useCallback(() => {
    setHistory((h) =>
      h.past.length > 0 && h.present
        ? {
            past: h.past.slice(0, -1),
            present: h.past[h.past.length - 1],
            future: [h.present, ...h.future],
          }
        : h,
    );
  }, []);

  const redo = useCallback(() => {
    setHistory((h) =>
      h.future.length > 0 && h.present
        ? {
            past: [...h.past, h.present],
            present: h.future[0],
            future: h.future.slice(1),
          }
        : h,
    );
  }, []);

  const applyOperation = useCallback(
    (op: MapOperation) => {
      commit((m) => m.applyOperation(op));
    },
    [commit],
  );

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA"].includes(target.tagName)) {
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z") {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
          e.preventDefault();
          redo();
        }
        return;
      }
      e.preventDefault();
      if (e.shiftKey) {
        redo();
      } else {
        undo();
      }
    };
    window.addEventListener("keydown", handler);
    return () => {
      window.removeEventListener("keydown", handler);
    };
  }, [undo, redo]);

  useEffect(() => {
    if (!cadFile) {
      return;
    }

    let isCanceled = false;
    const loadCad = async () => {
      let mapDataManager: MapDataManager;
      const isDxf = cadFile.name.toLowerCase().endsWith(".dxf");
      if (isDxf) {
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
      setInitialTool(isDxf ? SelectedTool.None : SelectedTool.Select);
      loadMap(mapDataManager);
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
          initialTool={initialTool}
          onAddCenterline={(
            centerlines: { centerline: Line; sourceEdges: Line[] }[],
            face: Poly,
          ) => {
            commit((m) => m.addCenterline(centerlines, face));
          }}
          onClipResult={(clipPoly: Poly) => {
            commit((m) => m.applyClip(clipPoly));
          }}
          onAddHelpline={(helpline: [Point, Point]) => {
            commit((m) => m.addHelpline(helpline));
          }}
          onSnapEnds={(wallUpdate, symbolUpdate) => {
            commit((m) => m.applySnapUpdate(wallUpdate, symbolUpdate));
          }}
          onEditOperation={applyOperation}
          onUndo={undo}
          onRedo={redo}
          canUndo={history.past.length > 0}
          canRedo={history.future.length > 0}
          onSave={() => {
            const exportData = mapDataManager.saveToJson();
            saveFile(exportData, "map.json");
          }}
          onPreview={() => {
            commit((m) => m.applyOperation(new SymbolReplaceOperation()));
            setPreviewMode((prev) => !prev);
          }}
        />
      )}
      {mapDataManager && previewMode && (
        <div>
          <div className="space-x-px">
            <Button
              onClick={() => {
                setPreviewMode(false);
              }}
            >
              Back to editor
            </Button>
            <Button
              onClick={() => {
                saveSvg(mapDataManager, "map.svg");
              }}
            >
              Save SVG
            </Button>
          </div>
          <FinalSvg mapDataManager={mapDataManager} />
        </div>
      )}
      <div className="pointer-events-none fixed grid h-dvh w-dvw">
        {!mapDataManager && (
          <OpenCad
            onFileSelected={(f: File) => {
              setCadFile(f);
            }}
            onNewEmpty={() => {
              setInitialTool(SelectedTool.Select);
              loadMap(MapDataManager.empty());
            }}
          />
        )}
      </div>
    </div>
  );
}
