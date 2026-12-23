/**
 * Tools for drawing maps from scratch: select / move / numeric edit, draw
 * walls, place symbols, and a traceable background layer.
 *
 * Map units are metres. All tools render into the zoomed <g> of CadSvg and
 * report edits as MapOperations: `onDraft` for live previews while dragging,
 * `onCommit` for the final edit (goes into the undo history).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  ComponentType,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import * as d3 from "d3";
import { Point, PolyWithId } from "./geometry";
import {
  BackgroundLayer,
  backgroundTransform,
  MapDataManager,
  MapOperation,
  NATIVE_SYMBOL_TYPES,
  NativeSymbolLayer,
  SYMBOL_OFFSET_MM,
} from "./map-data";
import {
  AddSymbolOperation,
  AddWallOperation,
  DeleteSymbolInstanceOperation,
  DeleteWallOperation,
  InsertPointOperation,
  MoveVerticesOperation,
  ScaleMapOperation,
  SetBackgroundOperation,
  SetSymbolInstanceOperation,
  TranslateWallOperation,
  UpdateWallOperation,
  VertexRef,
} from "./edit-operations";
import { DeletePointOperation } from "./map-data";
import { BACKGROUND_ACCEPT, loadBackgroundFile } from "./background";

export type CompanionDescriptor = {
  Component: ComponentType<any>;
  props: any;
} | null;

export interface SnapSettings {
  /** Grid size in metres, 0 disables grid snapping. */
  grid: number;
  /** Snap to existing wall vertices and edges. */
  geometry: boolean;
}

export interface EditorContext {
  /** Map as displayed (including a running drag preview). */
  map: MapDataManager;
  visibleWallLayers: string[];
  visibleSymbolLayers: string[];
  svgRef: RefObject<SVGSVGElement | null>;
  zoomGroupRef: RefObject<SVGGElement | null>;
  /** Current zoom factor: screen pixels per map unit. */
  zoomK: number;
  snap: SnapSettings;
  onDraft: (op: MapOperation | null) => void;
  onCommit: (op: MapOperation) => void;
  /** Element the active tool renders its side panel into (via a portal). */
  companionHost: HTMLElement | null;
  onFitView: () => void;
}

/**
 * Renders a tool's side panel outside the SVG. A portal instead of lifting
 * the panel into editor state: that would re-render the tool on every update
 * and loop.
 */
export function CompanionPortal({
  host,
  companion,
}: {
  host: HTMLElement | null;
  companion: CompanionDescriptor;
}) {
  if (!host || !companion) {
    return null;
  }
  return createPortal(<companion.Component {...companion.props} />, host);
}

const DEFAULT_WALL_LAYER = "Walls";
/** Snap distance in screen pixels. */
const SNAP_PX = 10;
const COINCIDENT_EPS = 1e-6;

// Geometry helpers

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function projectOnSegment(
  p: Point,
  a: Point,
  b: Point,
): { point: Point; t: number; dist: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const point = { x: a.x + t * dx, y: a.y + t * dy };
  return { point, t, dist: dist(p, point) };
}

function normalizeDegrees(deg: number): number {
  const r = deg % 360;
  return r < 0 ? r + 360 : r;
}

function segmentEdges(segment: {
  points: Point[];
  closed: boolean;
}): [Point, Point][] {
  const edges: [Point, Point][] = [];
  for (let i = 0; i + 1 < segment.points.length; i++) {
    edges.push([segment.points[i], segment.points[i + 1]]);
  }
  if (segment.closed && segment.points.length > 2) {
    edges.push([segment.points[segment.points.length - 1], segment.points[0]]);
  }
  return edges;
}

function visibleSegments(
  map: MapDataManager,
  visibleWallLayers: string[],
): PolyWithId[] {
  return map
    .renderWalls()
    .filter((l) => visibleWallLayers.includes(l.layerName))
    .flatMap((l) => l.segments);
}

function findSegment(
  map: MapDataManager,
  segmentId: number,
): { segment: PolyWithId; layerName: string } | null {
  for (const layer of map.renderWalls()) {
    for (const segment of layer.segments) {
      if (segment.id === segmentId) {
        return { segment, layerName: layer.layerName };
      }
    }
  }
  return null;
}

/** All vertices sitting on the same spot (= connected wall ends). */
function coincidentVertices(segments: PolyWithId[], at: Point): VertexRef[] {
  const res: VertexRef[] = [];
  for (const segment of segments) {
    segment.points.forEach((p, pointIndex) => {
      if (dist(p, at) < COINCIDENT_EPS) {
        res.push({ segmentId: segment.id, pointIndex });
      }
    });
  }
  return res;
}

function pathFor(points: Point[], closed: boolean): string {
  const path = d3.path();
  if (points.length === 0) {
    return "";
  }
  path.moveTo(points[0].x, points[0].y);
  for (const p of points.slice(1)) {
    path.lineTo(p.x, p.y);
  }
  if (closed) {
    path.closePath();
  }
  return path.toString();
}

function toWorld(
  event: { clientX: number; clientY: number },
  g: SVGGElement | null,
): Point {
  const [x, y] = d3.pointer(event, g);
  return { x, y };
}

// Snapping

interface SnapTargets {
  vertices: Point[];
  edges: [Point, Point][];
}

type SnapKind = "vertex" | "edge" | "align" | "grid" | "none";

function snapTargetsFor(segments: PolyWithId[]): SnapTargets {
  return {
    vertices: segments.flatMap((s) => s.points),
    edges: segments.flatMap(segmentEdges),
  };
}

function snapToGrid(v: number, grid: number): number {
  // toFixed removes float noise like 1.2000000000000002
  return grid > 0 ? Number((Math.round(v / grid) * grid).toFixed(9)) : v;
}

/** Moves a point lying on edge a-b to the nearest grid position along that edge. */
function gridAlongEdge(p: Point, a: Point, b: Point, grid: number): Point {
  if (grid <= 0) {
    return p;
  }
  const clamp = (v: number, lo: number, hi: number) =>
    Math.max(Math.min(lo, hi), Math.min(Math.max(lo, hi), v));
  if (Math.abs(a.y - b.y) < 1e-9) {
    return { x: clamp(snapToGrid(p.x, grid), a.x, b.x), y: a.y };
  }
  if (Math.abs(a.x - b.x) < 1e-9) {
    return { x: a.x, y: clamp(snapToGrid(p.y, grid), a.y, b.y) };
  }
  // sloped edge: snap the distance from a
  const len = dist(a, b);
  const t = clamp(snapToGrid(dist(a, p), grid), 0, len) / len;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/**
 * Snaps a point: vertices > edges > grid. With `orthoFrom` the result is
 * constrained to the horizontal / vertical through that point, and only the
 * free coordinate is aligned to vertices or the grid.
 */
function snapPoint(
  raw: Point,
  targets: SnapTargets,
  settings: SnapSettings,
  tolerance: number,
  orthoFrom: Point | null = null,
): { point: Point; kind: SnapKind } {
  if (orthoFrom) {
    const horizontal =
      Math.abs(raw.x - orthoFrom.x) >= Math.abs(raw.y - orthoFrom.y);
    const p = horizontal
      ? { x: raw.x, y: orthoFrom.y }
      : { x: orthoFrom.x, y: raw.y };
    const free = horizontal ? "x" : "y";
    if (settings.geometry) {
      let best: number | null = null;
      let bestD = tolerance;
      for (const v of targets.vertices) {
        const d = Math.abs(v[free] - p[free]);
        if (d < bestD) {
          bestD = d;
          best = v[free];
        }
      }
      if (best !== null) {
        p[free] = best;
        return { point: p, kind: "align" };
      }
    }
    if (settings.grid > 0) {
      p[free] = snapToGrid(p[free], settings.grid);
      return { point: p, kind: "grid" };
    }
    return { point: p, kind: "none" };
  }

  if (settings.geometry) {
    let bestVertex: Point | null = null;
    let bestD = tolerance;
    for (const v of targets.vertices) {
      const d = dist(v, raw);
      if (d < bestD) {
        bestD = d;
        bestVertex = v;
      }
    }
    if (bestVertex) {
      return { point: { ...bestVertex }, kind: "vertex" };
    }

    let bestEdge: Point | null = null;
    bestD = tolerance;
    for (const [a, b] of targets.edges) {
      const proj = projectOnSegment(raw, a, b);
      if (proj.dist < bestD) {
        bestD = proj.dist;
        bestEdge = gridAlongEdge(proj.point, a, b, settings.grid);
      }
    }
    if (bestEdge) {
      return { point: bestEdge, kind: "edge" };
    }
  }

  if (settings.grid > 0) {
    return {
      point: {
        x: snapToGrid(raw.x, settings.grid),
        y: snapToGrid(raw.y, settings.grid),
      },
      kind: "grid",
    };
  }
  return { point: raw, kind: "none" };
}

/**
 * Snaps a symbol anchor onto the nearest wall and turns the symbol so it
 * stands on the side of the wall the cursor is on.
 */
function snapSymbolToWall(
  anchor: Point,
  cursor: Point,
  edges: [Point, Point][],
  tolerance: number,
  currentRotation: number,
  grid: number,
): { pos: Point; rotation: number } | null {
  let best: { point: Point; a: Point; b: Point } | null = null;
  let bestD = tolerance;
  for (const [a, b] of edges) {
    const proj = projectOnSegment(anchor, a, b);
    if (proj.dist < bestD && dist(a, b) > 0) {
      bestD = proj.dist;
      best = { point: proj.point, a, b };
    }
  }
  if (!best) {
    return null;
  }
  const len = dist(best.a, best.b);
  const n = { x: -(best.b.y - best.a.y) / len, y: (best.b.x - best.a.x) / len };
  let side = Math.sign(
    (cursor.x - best.point.x) * n.x + (cursor.y - best.point.y) * n.y,
  );
  if (side === 0) {
    // keep the side the symbol currently faces
    const rad = (currentRotation * Math.PI) / 180;
    side = Math.sign(Math.sin(rad) * n.x - Math.cos(rad) * n.y) || 1;
  }
  const dir = { x: n.x * side, y: n.y * side };
  // A native symbol with rotation r extends from its anchor towards (sin r, -cos r).
  const rotation = normalizeDegrees(
    (Math.atan2(dir.x, -dir.y) * 180) / Math.PI,
  );
  return {
    pos: gridAlongEdge(best.point, best.a, best.b, grid),
    rotation: Math.round(rotation * 1000) / 1000,
  };
}

// Dragging

/**
 * Starts a drag on pointer down. `makeOp` is called with the current map
 * position on every move and returns the operation to preview. Returns
 * nothing to the caller: commit / cancel happen on pointer up.
 */
function beginDrag(
  e: ReactPointerEvent,
  ctx: EditorContext,
  makeOp: (current: Point, start: Point, ev: PointerEvent) => MapOperation,
) {
  if (e.button !== 0) {
    return;
  }
  e.stopPropagation();
  const g = ctx.zoomGroupRef.current;
  const start = toWorld(e, g);
  const startClient = { x: e.clientX, y: e.clientY };
  let moved = false;
  let lastOp: MapOperation | null = null;

  const move = (ev: PointerEvent) => {
    if (
      !moved &&
      Math.hypot(ev.clientX - startClient.x, ev.clientY - startClient.y) < 3
    ) {
      return;
    }
    moved = true;
    lastOp = makeOp(toWorld(ev, g), start, ev);
    ctx.onDraft(lastOp);
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    if (moved && lastOp) {
      ctx.onCommit(lastOp);
    } else {
      ctx.onDraft(null);
    }
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
      target.isContentEditable)
  );
}

// UI stuff

/** Accepts numbers with "," or "." and simple arithmetic like "3.2+0.15". */
function parseNumberInput(text: string): number | null {
  const t = text.trim().replace(/,/g, ".");
  if (t === "" || !/^[\d.+\-*/()\seE]*$/.test(t)) {
    return null;
  }
  try {
    // Input is restricted to digits and arithmetic operators above.
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const evaluate = new Function(
      `"use strict"; return (${t});`,
    ) as () => unknown;
    const v = evaluate();
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

function formatNumber(v: number, precision: number): string {
  return Number(v.toFixed(precision)).toString();
}

export function NumberField({
  label,
  value,
  onCommit,
  unit = "m",
  precision = 3,
  className = "w-24",
}: {
  label?: string;
  value: number;
  onCommit: (v: number) => void;
  unit?: string;
  precision?: number;
  className?: string;
}) {
  const [text, setText] = useState(() => formatNumber(value, precision));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) {
      // eslint-disable-next-line @eslint-react/hooks-extra/no-direct-set-state-in-use-effect
      setText(formatNumber(value, precision));
    }
  }, [value, precision]);

  function commit() {
    const v = parseNumberInput(text);
    if (v === null) {
      setText(formatNumber(value, precision));
      return;
    }
    setText(formatNumber(v, precision));
    if (Math.abs(v - value) > 10 ** -(precision + 2)) {
      onCommit(v);
    }
  }

  return (
    <label className="inline-flex items-center gap-1">
      {label && <span className="text-sm">{label}</span>}
      <input
        type="text"
        inputMode="decimal"
        value={text}
        className={`${className} border border-gray-500 bg-white px-1 py-0.5 text-right font-mono text-sm`}
        onFocus={(e) => {
          focused.current = true;
          e.target.select();
        }}
        onBlur={() => {
          focused.current = false;
          commit();
        }}
        onChange={(e) => {
          setText(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            commit();
          } else if (e.key === "Escape") {
            setText(formatNumber(value, precision));
            (e.target as HTMLInputElement).blur();
          }
          e.stopPropagation();
        }}
      />
      {unit && <span className="text-sm text-gray-600">{unit}</span>}
    </label>
  );
}

function SmallButton({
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
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`cursor-pointer px-2 py-1 text-sm outline outline-gray-500 hover:outline-2 hover:outline-black disabled:cursor-default disabled:opacity-40 ${
        pressed ? "bg-blue-300" : "bg-white"
      }`}
    >
      {children}
    </button>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="max-w-80 text-sm text-gray-700">{children}</p>;
}

// Select / move tool

type Selection =
  | { kind: "vertex"; segmentId: number; pointIndex: number }
  | { kind: "wall"; segmentId: number }
  | { kind: "symbol"; layerIndex: number; instanceIndex: number };

interface SymbolInstance {
  layerIndex: number;
  instanceIndex: number;
  layerName: string;
  native: boolean;
  pos: Point;
  rotation: number;
  footprint: Point[];
}

function symbolInstances(
  map: MapDataManager,
  visibleSymbolLayers: string[],
): SymbolInstance[] {
  return map.renderSymbols().flatMap((layer, layerIndex) => {
    const name = layer.getLayerName();
    if (!visibleSymbolLayers.includes(name)) {
      return [];
    }
    const native = layer instanceof NativeSymbolLayer;
    const footprints = native
      ? layer.getFootprints(map.mmPerUnit, SYMBOL_OFFSET_MM.get(name))
      : layer.getFootprints(1);
    return layer.getPositions().map(({ pos, rotation }, instanceIndex) => ({
      layerIndex,
      instanceIndex,
      layerName: name,
      native,
      pos,
      rotation,
      footprint: footprints[instanceIndex] ?? [],
    }));
  });
}

function VertexPanel({
  point,
  connectedCount,
  onSetPosition,
  onDelete,
}: {
  point: Point;
  connectedCount: number;
  onSetPosition: (p: Point) => void;
  onDelete: () => void;
}) {
  return (
    <div className="space-y-2">
      <h2 className="text-xl">Vertex</h2>
      <div className="flex gap-3">
        <NumberField
          label="X"
          value={point.x}
          onCommit={(x) => {
            onSetPosition({ x, y: point.y });
          }}
        />
        <NumberField
          label="Y"
          value={point.y}
          onCommit={(y) => {
            onSetPosition({ x: point.x, y });
          }}
        />
      </div>
      {connectedCount > 1 && (
        <Hint>
          Connected to {connectedCount - 1} other wall end(s), which move along.
          Alt-drag moves only this one.
        </Hint>
      )}
      <SmallButton onClick={onDelete} title="Delete / Backspace">
        Delete vertex
      </SmallButton>
    </div>
  );
}

function WallPanel({
  segment,
  layerName,
  layerNames,
  onUpdate,
  onMoveVertex,
  onDelete,
}: {
  segment: PolyWithId;
  layerName: string;
  layerNames: string[];
  onUpdate: (u: {
    points?: Point[];
    closed?: boolean;
    layerName?: string;
  }) => void;
  onMoveVertex: (pointIndex: number, p: Point) => void;
  onDelete: () => void;
}) {
  const [layerText, setLayerText] = useState(layerName);
  useEffect(() => {
    // eslint-disable-next-line @eslint-react/hooks-extra/no-direct-set-state-in-use-effect
    setLayerText(layerName);
  }, [layerName]);

  const n = segment.points.length;
  return (
    <div className="space-y-2">
      <h2 className="text-xl">Wall</h2>
      <label className="flex items-center gap-2 text-sm">
        Layer
        <input
          list="wall-layer-names"
          className="w-32 border border-gray-500 bg-white px-1 py-0.5 text-sm"
          value={layerText}
          onChange={(e) => {
            setLayerText(e.target.value);
          }}
          onBlur={() => {
            if (layerText.trim() && layerText !== layerName) {
              onUpdate({ layerName: layerText.trim() });
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              (e.target as HTMLInputElement).blur();
            }
            e.stopPropagation();
          }}
        />
        <datalist id="wall-layer-names">
          {layerNames.map((l) => (
            <option key={l} value={l} />
          ))}
        </datalist>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={segment.closed}
          onChange={(e) => {
            onUpdate({ closed: e.target.checked });
          }}
        />
        Closed (last vertex connects to first)
      </label>
      <div className="max-h-[50vh] overflow-y-auto pr-1">
        <table className="text-sm">
          <thead>
            <tr className="text-left text-gray-600">
              <th className="pr-1">#</th>
              <th>X</th>
              <th>Y</th>
              <th className="pl-1">Length to next</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {segment.points.map((p, idx) => {
              const next =
                idx + 1 < n
                  ? segment.points[idx + 1]
                  : segment.closed
                    ? segment.points[0]
                    : null;
              return (
                // eslint-disable-next-line @eslint-react/no-array-index-key
                <tr key={idx}>
                  <td className="pr-1 text-gray-600">{idx + 1}</td>
                  <td>
                    <NumberField
                      value={p.x}
                      unit=""
                      className="w-20"
                      onCommit={(x) => {
                        onMoveVertex(idx, { x, y: p.y });
                      }}
                    />
                  </td>
                  <td>
                    <NumberField
                      value={p.y}
                      unit=""
                      className="w-20"
                      onCommit={(y) => {
                        onMoveVertex(idx, { x: p.x, y });
                      }}
                    />
                  </td>
                  <td className="pl-1">
                    {next && (
                      <NumberField
                        value={dist(p, next)}
                        className="w-20"
                        onCommit={(len) => {
                          // keep direction, move the following vertex
                          const d = dist(p, next);
                          if (d === 0 || len <= 0) {
                            return;
                          }
                          const nextIdx = (idx + 1) % n;
                          onMoveVertex(nextIdx, {
                            x: p.x + ((next.x - p.x) / d) * len,
                            y: p.y + ((next.y - p.y) / d) * len,
                          });
                        }}
                      />
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      title="Remove vertex"
                      className="cursor-pointer px-1 text-gray-600 hover:text-red-600"
                      onClick={() => {
                        onUpdate({
                          points: segment.points.filter((_, i) => i !== idx),
                        });
                      }}
                      disabled={n <= 2}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Hint>
        Changing a length moves the following vertex. Double-click a wall to
        insert a vertex.
      </Hint>
      <SmallButton onClick={onDelete} title="Delete / Backspace">
        Delete wall
      </SmallButton>
    </div>
  );
}

function SymbolPanel({
  instance,
  onSet,
  onDelete,
}: {
  instance: SymbolInstance;
  onSet: (pos: Point, rotation: number) => void;
  onDelete: () => void;
}) {
  const { pos, rotation } = instance;
  return (
    <div className="space-y-2">
      <h2 className="text-xl">Symbol: {instance.layerName}</h2>
      <div className="flex gap-3">
        <NumberField
          label="X"
          value={pos.x}
          onCommit={(x) => {
            onSet({ x, y: pos.y }, rotation);
          }}
        />
        <NumberField
          label="Y"
          value={pos.y}
          onCommit={(y) => {
            onSet({ x: pos.x, y }, rotation);
          }}
        />
      </div>
      <div className="flex items-center gap-2">
        <NumberField
          label="Rotation"
          value={rotation}
          unit="°"
          precision={2}
          className="w-20"
          onCommit={(r) => {
            onSet(pos, normalizeDegrees(r));
          }}
        />
        <SmallButton
          title="Rotate -90°"
          onClick={() => {
            onSet(pos, normalizeDegrees(rotation - 90));
          }}
        >
          ⟲ 90°
        </SmallButton>
        <SmallButton
          title="Rotate +90° (R)"
          onClick={() => {
            onSet(pos, normalizeDegrees(rotation + 90));
          }}
        >
          ⟳ 90°
        </SmallButton>
      </div>
      {instance.native && (
        <Hint>
          The position is the anchor at the wall side of the symbol. Dragging
          snaps it onto walls and turns it away from the wall (hold Alt to
          avoid).
        </Hint>
      )}
      <SmallButton onClick={onDelete} title="Delete / Backspace">
        Delete symbol
      </SmallButton>
    </div>
  );
}

type Resolved =
  | {
      kind: "vertex";
      segmentId: number;
      pointIndex: number;
      segment: PolyWithId;
      layerName: string;
    }
  | { kind: "wall"; segmentId: number; segment: PolyWithId; layerName: string }
  | {
      kind: "symbol";
      layerIndex: number;
      instanceIndex: number;
      instance: SymbolInstance;
    };

export function SelectTool({ ctx }: { ctx: EditorContext }) {
  const { map, visibleWallLayers, visibleSymbolLayers, zoomK, snap } = ctx;
  const [selection, setSelection] = useState<Selection | null>(null);

  const segments = useMemo(
    () => visibleSegments(map, visibleWallLayers),
    [map, visibleWallLayers],
  );
  const instances = useMemo(
    () => symbolInstances(map, visibleSymbolLayers),
    [map, visibleSymbolLayers],
  );
  const tolerance = SNAP_PX / zoomK;

  // Resolve the selection against the current map; drop it if it vanished.
  const selected = useMemo((): Resolved | null => {
    if (!selection) {
      return null;
    }
    if (selection.kind === "symbol") {
      const inst = instances.find(
        (i) =>
          i.layerIndex === selection.layerIndex &&
          i.instanceIndex === selection.instanceIndex,
      );
      return inst ? { ...selection, instance: inst } : null;
    }
    const found = findSegment(map, selection.segmentId);
    if (!found) {
      return null;
    }
    if (selection.kind === "vertex") {
      return selection.pointIndex < found.segment.points.length
        ? { ...selection, ...found }
        : null;
    }
    return { ...selection, ...found };
  }, [selection, map, instances]);

  function deleteSelection() {
    if (!selected) {
      return;
    }
    const s = selected;
    if (s.kind === "vertex") {
      ctx.onCommit(new DeletePointOperation(s.segmentId, s.pointIndex));
    } else if (s.kind === "wall") {
      ctx.onCommit(new DeleteWallOperation(s.segmentId));
    } else {
      ctx.onCommit(
        new DeleteSymbolInstanceOperation(s.layerIndex, s.instanceIndex),
      );
    }
    setSelection(null);
  }

  function moveVertexWithConnected(
    segmentId: number,
    pointIndex: number,
    p: Point,
  ) {
    const found = findSegment(map, segmentId);
    if (!found) {
      return;
    }
    const targets = coincidentVertices(
      segments,
      found.segment.points[pointIndex],
    );
    if (
      !targets.some(
        (t) => t.segmentId === segmentId && t.pointIndex === pointIndex,
      )
    ) {
      targets.push({ segmentId, pointIndex });
    }
    ctx.onCommit(new MoveVerticesOperation(targets, p));
  }

  function nudge(dx: number, dy: number) {
    if (!selected) {
      return;
    }
    const s = selected;
    if (s.kind === "vertex") {
      const p = s.segment.points[s.pointIndex];
      moveVertexWithConnected(s.segmentId, s.pointIndex, {
        x: p.x + dx,
        y: p.y + dy,
      });
    } else if (s.kind === "wall") {
      ctx.onCommit(new TranslateWallOperation(s.segmentId, { x: dx, y: dy }));
    } else {
      const { pos, rotation } = s.instance;
      ctx.onCommit(
        new SetSymbolInstanceOperation(
          s.layerIndex,
          s.instanceIndex,
          { x: pos.x + dx, y: pos.y + dy },
          rotation,
        ),
      );
    }
  }

  // Keyboard: delete, escape, arrows, R
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (isTypingTarget(e.target)) {
      return;
    }
    const step = (snap.grid > 0 ? snap.grid : 0.01) * (e.shiftKey ? 10 : 1);
    switch (e.key) {
      case "Delete":
      case "Backspace":
        deleteSelection();
        break;
      case "Escape":
        setSelection(null);
        break;
      case "ArrowLeft":
        nudge(-step, 0);
        break;
      case "ArrowRight":
        nudge(step, 0);
        break;
      case "ArrowUp":
        nudge(0, -step);
        break;
      case "ArrowDown":
        nudge(0, step);
        break;
      case "r":
      case "R":
        if (selected?.kind === "symbol") {
          const { pos, rotation, layerIndex, instanceIndex } =
            selected.instance;
          ctx.onCommit(
            new SetSymbolInstanceOperation(
              layerIndex,
              instanceIndex,
              pos,
              normalizeDegrees(rotation + (e.shiftKey ? -90 : 90)),
            ),
          );
        }
        return;
      default:
        return;
    }
    e.preventDefault();
  };
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      keyHandlerRef.current(e);
    };
    window.addEventListener("keydown", handler);
    return () => {
      window.removeEventListener("keydown", handler);
    };
  }, []);

  // Clicking empty canvas clears the selection.
  useEffect(() => {
    const svgEl = ctx.svgRef.current;
    if (!svgEl) {
      return;
    }
    const svg = d3.select(svgEl);
    svg.on("click.selecttool", (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest("[data-drag]")) {
        setSelection(null);
      }
    });
    return () => {
      svg.on("click.selecttool", null);
    };
  }, [ctx.svgRef]);

  // Side panel
  let companion: CompanionDescriptor;
  {
    if (!selected) {
      companion = {
        Component: Hint,
        props: {
          children: (
            <>
              <b>Select / Move:</b> click a wall, vertex or symbol to edit its
              coordinates. Drag to move (Shift: only horizontal/vertical).
              Double-click a wall to add a vertex. Arrow keys nudge, Delete
              removes.
            </>
          ),
        },
      };
    } else if (selected.kind === "symbol") {
      const { layerIndex, instanceIndex } = selected;
      companion = {
        Component: SymbolPanel,
        props: {
          instance: selected.instance,
          onSet: (pos: Point, rotation: number) => {
            ctx.onCommit(
              new SetSymbolInstanceOperation(
                layerIndex,
                instanceIndex,
                pos,
                rotation,
              ),
            );
          },
          onDelete: deleteSelection,
        },
      };
    } else if (selected.kind === "vertex") {
      const { segmentId, pointIndex } = selected;
      const point = selected.segment.points[pointIndex];
      companion = {
        Component: VertexPanel,
        props: {
          point,
          connectedCount: coincidentVertices(segments, point).length,
          onSetPosition: (p: Point) => {
            moveVertexWithConnected(segmentId, pointIndex, p);
          },
          onDelete: deleteSelection,
        },
      };
    } else {
      const { segmentId } = selected;
      companion = {
        Component: WallPanel,
        props: {
          segment: selected.segment,
          layerName: selected.layerName,
          layerNames: map.getAvailableWallLayers(),
          onUpdate: (u: {
            points?: Point[];
            closed?: boolean;
            layerName?: string;
          }) => {
            ctx.onCommit(new UpdateWallOperation(segmentId, u));
          },
          onMoveVertex: (idx: number, p: Point) => {
            moveVertexWithConnected(segmentId, idx, p);
          },
          onDelete: deleteSelection,
        },
      };
    }
  }

  const r = 5 / zoomK;

  // Snapshot of snap targets taken at drag start (excluding dragged geometry).
  function startVertexDrag(
    e: ReactPointerEvent,
    segmentId: number,
    pointIndex: number,
    point: Point,
  ) {
    setSelection({ kind: "vertex", segmentId, pointIndex });
    const targets = e.altKey
      ? [{ segmentId, pointIndex }]
      : coincidentVertices(segments, point);
    const others = segments.map((s) => ({
      ...s,
      points: s.points.filter(
        (_, idx) =>
          !targets.some((t) => t.segmentId === s.id && t.pointIndex === idx),
      ),
    }));
    const snapTargets = {
      vertices: others.flatMap((s) => s.points),
      edges: segments
        .filter((s) => !targets.some((t) => t.segmentId === s.id))
        .flatMap(segmentEdges),
    };
    beginDrag(e, ctx, (current, start, ev) => {
      const raw = {
        x: point.x + current.x - start.x,
        y: point.y + current.y - start.y,
      };
      const snapped = snapPoint(
        raw,
        snapTargets,
        ev.altKey ? { ...snap, geometry: false } : snap,
        tolerance,
        ev.shiftKey ? point : null,
      );
      return new MoveVerticesOperation(targets, snapped.point);
    });
  }

  function startWallDrag(e: ReactPointerEvent, segmentId: number) {
    setSelection({ kind: "wall", segmentId });
    beginDrag(e, ctx, (current, start, ev) => {
      let dx = current.x - start.x;
      let dy = current.y - start.y;
      if (ev.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) {
          dy = 0;
        } else {
          dx = 0;
        }
      }
      return new TranslateWallOperation(segmentId, {
        x: snapToGrid(dx, snap.grid),
        y: snapToGrid(dy, snap.grid),
      });
    });
  }

  function startSymbolDrag(e: ReactPointerEvent, inst: SymbolInstance) {
    setSelection({
      kind: "symbol",
      layerIndex: inst.layerIndex,
      instanceIndex: inst.instanceIndex,
    });
    const edges = segments.flatMap(segmentEdges);
    beginDrag(e, ctx, (current, start, ev) => {
      let dx = current.x - start.x;
      let dy = current.y - start.y;
      if (ev.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) {
          dy = 0;
        } else {
          dx = 0;
        }
      }
      const anchor = { x: inst.pos.x + dx, y: inst.pos.y + dy };
      if (
        inst.native &&
        inst.layerName !== "Entry" &&
        snap.geometry &&
        !ev.altKey &&
        !ev.shiftKey
      ) {
        const wallSnap = snapSymbolToWall(
          anchor,
          current,
          edges,
          tolerance * 2,
          inst.rotation,
          snap.grid,
        );
        if (wallSnap) {
          return new SetSymbolInstanceOperation(
            inst.layerIndex,
            inst.instanceIndex,
            wallSnap.pos,
            wallSnap.rotation,
          );
        }
      }
      return new SetSymbolInstanceOperation(
        inst.layerIndex,
        inst.instanceIndex,
        {
          x: inst.pos.x + snapToGrid(dx, snap.grid),
          y: inst.pos.y + snapToGrid(dy, snap.grid),
        },
        inst.rotation,
      );
    });
  }

  const sel = selected;

  return (
    <g>
      <CompanionPortal host={ctx.companionHost} companion={companion} />
      {/* wall hit areas */}
      <g>
        {segments.map((segment) => (
          <path
            key={`hit-${segment.id.toString()}`}
            data-drag="wall"
            d={pathFor(segment.points, segment.closed)}
            fill="none"
            stroke="transparent"
            strokeWidth={12}
            vectorEffect="non-scaling-stroke"
            className="cursor-move hover:stroke-blue-300/50"
            onPointerDown={(e) => {
              startWallDrag(e, segment.id);
            }}
            onDoubleClick={(e) => {
              const p = toWorld(e, ctx.zoomGroupRef.current);
              const edges = segmentEdges(segment);
              let bestIdx = 0;
              let best = Infinity;
              let bestPoint = p;
              edges.forEach(([a, b], idx) => {
                const proj = projectOnSegment(p, a, b);
                if (proj.dist < best) {
                  best = proj.dist;
                  bestIdx = idx;
                  bestPoint = proj.point;
                }
              });
              ctx.onCommit(
                new InsertPointOperation(segment.id, bestIdx + 1, bestPoint),
              );
              setSelection({
                kind: "vertex",
                segmentId: segment.id,
                pointIndex: bestIdx + 1,
              });
            }}
          />
        ))}
      </g>
      {sel?.kind === "wall" && (
        <path
          d={pathFor(sel.segment.points, sel.segment.closed)}
          fill="none"
          className="pointer-events-none stroke-blue-500"
          strokeWidth={3}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {/* symbols */}
      <g>
        {instances.map((inst) => {
          const isSelected =
            sel?.kind === "symbol" &&
            sel.layerIndex === inst.layerIndex &&
            sel.instanceIndex === inst.instanceIndex;
          return (
            <g
              key={`sym-${inst.layerIndex.toString()}-${inst.instanceIndex.toString()}`}
            >
              <path
                data-drag="symbol"
                d={pathFor(inst.footprint, true)}
                fill="transparent"
                vectorEffect="non-scaling-stroke"
                strokeWidth={isSelected ? 2 : 1}
                className={`cursor-move ${
                  isSelected
                    ? "stroke-blue-500"
                    : "stroke-transparent hover:stroke-blue-300"
                }`}
                onPointerDown={(e) => {
                  startSymbolDrag(e, inst);
                }}
              />
              {isSelected && (
                <circle
                  cx={inst.pos.x}
                  cy={inst.pos.y}
                  r={r * 0.8}
                  className="pointer-events-none fill-blue-500"
                />
              )}
            </g>
          );
        })}
      </g>
      {/* vertex handles */}
      <g>
        {segments.flatMap((segment) =>
          segment.points.map((point, pointIndex) => {
            const isSelected =
              sel?.kind === "vertex" &&
              sel.segmentId === segment.id &&
              sel.pointIndex === pointIndex;
            const inSelectedWall =
              sel?.kind === "wall" && sel.segmentId === segment.id;
            return (
              <circle
                key={`v-${segment.id.toString()}-${pointIndex.toString()}`}
                data-drag="vertex"
                cx={point.x}
                cy={point.y}
                r={isSelected ? r * 1.3 : r}
                vectorEffect="non-scaling-stroke"
                className={`cursor-pointer stroke-black ${
                  isSelected
                    ? "fill-blue-500"
                    : inSelectedWall
                      ? "fill-blue-200 hover:fill-blue-400"
                      : "fill-white hover:fill-blue-300"
                }`}
                onPointerDown={(e) => {
                  startVertexDrag(e, segment.id, pointIndex, point);
                }}
              />
            );
          }),
        )}
      </g>
    </g>
  );
}

// Draw wall tool

function DrawWallCompanion({
  layer,
  layerNames,
  onSetLayer,
  pointCount,
  cursor,
  lastPoint,
  onAddPoint,
  onFinish,
  onUndoPoint,
  onCancel,
}: {
  layer: string;
  layerNames: string[];
  onSetLayer: (l: string) => void;
  pointCount: number;
  cursor: Point | null;
  lastPoint: Point | null;
  onAddPoint: (p: Point) => void;
  onFinish: (closed: boolean) => void;
  onUndoPoint: () => void;
  onCancel: () => void;
}) {
  const [relative, setRelative] = useState(false);
  const [x, setX] = useState(0);
  const [y, setY] = useState(0);
  const isRelative = relative && lastPoint !== null;
  const canRelative = lastPoint !== null;

  return (
    <div className="space-y-2">
      <h2 className="text-xl">Draw wall</h2>
      <label className="flex items-center gap-2 text-sm">
        Layer
        <input
          list="draw-wall-layer-names"
          className="w-32 border border-gray-500 bg-white px-1 py-0.5 text-sm"
          value={layer}
          onChange={(e) => {
            onSetLayer(e.target.value);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
          }}
        />
        <datalist id="draw-wall-layer-names">
          {layerNames.map((l) => (
            <option key={l} value={l} />
          ))}
        </datalist>
      </label>
      <Hint>
        Click to add points. Click the first point to close the shape,
        double-click or Enter to finish an open wall. Shift: horizontal /
        vertical. Backspace removes the last point, Esc cancels.
      </Hint>
      <div className="font-mono text-sm">
        {cursor
          ? `cursor ${cursor.x.toFixed(3)}, ${cursor.y.toFixed(3)}`
          : "cursor –"}
        {cursor && lastPoint && (
          <>
            <br />
            {`length ${dist(cursor, lastPoint).toFixed(3)} m, angle ${normalizeDegrees(
              (Math.atan2(-(cursor.y - lastPoint.y), cursor.x - lastPoint.x) *
                180) /
                Math.PI,
            ).toFixed(1)}°`}
          </>
        )}
      </div>
      <fieldset className="space-y-1 border border-gray-400 p-2">
        <legend className="px-1 text-sm">Add point by coordinates</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={isRelative}
            disabled={!canRelative}
            onChange={(e) => {
              setRelative(e.target.checked);
            }}
          />
          Relative to last point (dx, dy)
        </label>
        <div className="flex gap-2">
          <NumberField
            label={isRelative ? "dx" : "X"}
            value={x}
            onCommit={setX}
          />
          <NumberField
            label={isRelative ? "dy" : "Y"}
            value={y}
            onCommit={setY}
          />
        </div>
        <SmallButton
          onClick={() => {
            onAddPoint(
              isRelative
                ? { x: lastPoint.x + x, y: lastPoint.y + y }
                : { x, y },
            );
          }}
        >
          Add point
        </SmallButton>
      </fieldset>
      <div className="flex flex-wrap gap-1">
        <SmallButton
          disabled={pointCount < 2}
          onClick={() => {
            onFinish(false);
          }}
        >
          Finish (Enter)
        </SmallButton>
        <SmallButton
          disabled={pointCount < 3}
          onClick={() => {
            onFinish(true);
          }}
        >
          Close shape
        </SmallButton>
        <SmallButton disabled={pointCount < 1} onClick={onUndoPoint}>
          Remove last point
        </SmallButton>
        <SmallButton disabled={pointCount < 1} onClick={onCancel}>
          Cancel
        </SmallButton>
      </div>
    </div>
  );
}

export function DrawWallTool({ ctx }: { ctx: EditorContext }) {
  const { map, visibleWallLayers, zoomK, snap, svgRef, zoomGroupRef } = ctx;
  const [points, setPoints] = useState<Point[]>([]);
  const [cursor, setCursor] = useState<{ point: Point; kind: SnapKind } | null>(
    null,
  );
  const [layer, setLayer] = useState(DEFAULT_WALL_LAYER);
  const tolerance = SNAP_PX / zoomK;

  const targets = useMemo(() => {
    const base = snapTargetsFor(visibleSegments(map, visibleWallLayers));
    return {
      vertices: [...base.vertices, ...points],
      edges: [...base.edges, ...segmentEdges({ points, closed: false })],
    };
  }, [map, visibleWallLayers, points]);

  function snapAt(event: MouseEvent | PointerEvent) {
    const raw = toWorld(event, zoomGroupRef.current);
    const last = points.length > 0 ? points[points.length - 1] : null;
    return snapPoint(
      raw,
      targets,
      event.altKey ? { ...snap, geometry: false } : snap,
      tolerance,
      event.shiftKey ? last : null,
    );
  }

  function finish(closed: boolean) {
    const cleaned = points.filter(
      (p, idx) => idx === 0 || dist(p, points[idx - 1]) > COINCIDENT_EPS,
    );
    if (cleaned.length >= (closed ? 3 : 2)) {
      ctx.onCommit(
        new AddWallOperation(
          layer.trim() || DEFAULT_WALL_LAYER,
          cleaned,
          closed,
        ),
      );
    }
    setPoints([]);
  }

  function addPoint(p: Point) {
    if (points.length >= 3 && dist(p, points[0]) < COINCIDENT_EPS) {
      finish(true);
      return;
    }
    setPoints([...points, p]);
  }

  // canvas events
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) {
      return;
    }
    const svg = d3.select(svgEl);
    svg.on("pointermove.drawwall", (event: PointerEvent) => {
      setCursor(snapAt(event));
    });
    svg.on("pointerleave.drawwall", () => {
      setCursor(null);
    });
    svg.on("click.drawwall", (event: MouseEvent) => {
      if (event.detail >= 2) {
        finish(false); // double click
        return;
      }
      const { point } = snapAt(event);
      if (points.length >= 3 && dist(point, points[0]) < tolerance) {
        finish(true);
        return;
      }
      if (
        points.length >= 2 &&
        dist(point, points[points.length - 1]) < COINCIDENT_EPS
      ) {
        finish(false);
        return;
      }
      setPoints([...points, point]);
    });
    return () => {
      svg.on("pointermove.drawwall", null);
      svg.on("pointerleave.drawwall", null);
      svg.on("click.drawwall", null);
    };
  });

  // keyboard
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) {
        return;
      }
      if (e.key === "Enter") {
        finish(false);
      } else if (e.key === "Escape") {
        setPoints([]);
      } else if (e.key === "Backspace" || e.key === "Delete") {
        setPoints(points.slice(0, -1));
      } else {
        return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", handler);
    return () => {
      window.removeEventListener("keydown", handler);
    };
  });

  const companion: CompanionDescriptor = {
    Component: DrawWallCompanion,
    props: {
      layer,
      layerNames: map.getAvailableWallLayers(),
      onSetLayer: setLayer,
      pointCount: points.length,
      cursor: cursor?.point ?? null,
      lastPoint: points.length > 0 ? points[points.length - 1] : null,
      onAddPoint: addPoint,
      onFinish: finish,
      onUndoPoint: () => {
        setPoints(points.slice(0, -1));
      },
      onCancel: () => {
        setPoints([]);
      },
    },
  };

  const r = 4 / zoomK;
  const last = points.length > 0 ? points[points.length - 1] : null;
  const closing =
    cursor && points.length >= 3 && dist(cursor.point, points[0]) < tolerance;

  return (
    <g className="pointer-events-none">
      <CompanionPortal host={ctx.companionHost} companion={companion} />
      <path
        d={pathFor(points, false)}
        fill="none"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
        className="stroke-blue-600"
      />
      {last && cursor && (
        <line
          x1={last.x}
          y1={last.y}
          x2={closing ? points[0].x : cursor.point.x}
          y2={closing ? points[0].y : cursor.point.y}
          strokeWidth={2}
          strokeDasharray="6 4"
          vectorEffect="non-scaling-stroke"
          className="stroke-blue-600"
        />
      )}
      {points.map((p, idx) => (
        <circle
          // eslint-disable-next-line @eslint-react/no-array-index-key
          key={idx}
          cx={p.x}
          cy={p.y}
          r={idx === 0 && closing ? r * 1.8 : r}
          vectorEffect="non-scaling-stroke"
          className="fill-white stroke-blue-600"
        />
      ))}
      {cursor && (
        <SnapIndicator point={cursor.point} kind={cursor.kind} k={zoomK} />
      )}
      {cursor && last && (
        <text
          x={cursor.point.x + 10 / zoomK}
          y={cursor.point.y - 10 / zoomK}
          fontSize={13 / zoomK}
          className="fill-blue-800"
        >
          {`${dist(cursor.point, last).toFixed(2)} m`}
        </text>
      )}
    </g>
  );
}

function SnapIndicator({
  point,
  kind,
  k,
}: {
  point: Point;
  kind: SnapKind;
  k: number;
}) {
  const s = 6 / k;
  switch (kind) {
    case "vertex":
      return (
        <rect
          x={point.x - s}
          y={point.y - s}
          width={2 * s}
          height={2 * s}
          fill="none"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
          className="stroke-orange-500"
        />
      );
    case "edge":
      return (
        <path
          d={`M${(point.x - s).toString()},${point.y.toString()} L${point.x.toString()},${(point.y - s).toString()} L${(point.x + s).toString()},${point.y.toString()} L${point.x.toString()},${(point.y + s).toString()} Z`}
          fill="none"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
          className="stroke-orange-500"
        />
      );
    default:
      return (
        <g
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
          className="stroke-blue-600"
        >
          <line
            x1={point.x - s}
            x2={point.x + s}
            y1={point.y}
            y2={point.y}
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={point.x}
            x2={point.x}
            y1={point.y - s}
            y2={point.y + s}
            vectorEffect="non-scaling-stroke"
          />
        </g>
      );
  }
}

// Add symbol tool

const SYMBOL_LABELS: Record<string, string> = {
  WC: "Toilet",
  Urinal: "Urinal",
  Sink: "Sink",
  Entry: "Secondary Entry",
};

function AddSymbolCompanion({
  type,
  rotation,
  onSetType,
  onSetRotation,
}: {
  type: string;
  rotation: number;
  onSetType: (t: string) => void;
  onSetRotation: (r: number) => void;
}) {
  return (
    <div className="space-y-2">
      <h2 className="text-xl">Add symbol</h2>
      <div className="flex gap-1">
        {NATIVE_SYMBOL_TYPES.map((t, idx) => (
          <SmallButton
            key={t}
            pressed={type === t}
            title={`Key ${(idx + 1).toString()}`}
            onClick={() => {
              onSetType(t);
            }}
          >
            {SYMBOL_LABELS[t]}
          </SmallButton>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <NumberField
          label="Rotation"
          value={rotation}
          unit="°"
          precision={2}
          className="w-20"
          onCommit={(r) => {
            onSetRotation(normalizeDegrees(r));
          }}
        />
        <SmallButton
          title="Shift+R"
          onClick={() => {
            onSetRotation(normalizeDegrees(rotation - 90));
          }}
        >
          ⟲ 90°
        </SmallButton>
        <SmallButton
          title="R"
          onClick={() => {
            onSetRotation(normalizeDegrees(rotation + 90));
          }}
        >
          ⟳ 90°
        </SmallButton>
      </div>
      <Hint>
        Click to place. Near a wall the symbol snaps onto it and faces away from
        it (hold Alt to place freely with the rotation above). Fine-tune
        coordinates afterwards with Select.
      </Hint>
    </div>
  );
}

export function AddSymbolTool({ ctx }: { ctx: EditorContext }) {
  const { map, visibleWallLayers, zoomK, snap, svgRef, zoomGroupRef } = ctx;
  const [type, setType] = useState<string>("WC");
  const [rotation, setRotation] = useState(0);
  const [ghost, setGhost] = useState<{ pos: Point; rotation: number } | null>(
    null,
  );
  const tolerance = SNAP_PX / zoomK;
  const edges = useMemo(
    () => visibleSegments(map, visibleWallLayers).flatMap(segmentEdges),
    [map, visibleWallLayers],
  );

  function placementAt(event: MouseEvent | PointerEvent) {
    const raw = toWorld(event, zoomGroupRef.current);
    if (type !== "Entry" && snap.geometry && !event.altKey) {
      const wallSnap = snapSymbolToWall(
        raw,
        raw,
        edges,
        tolerance * 2,
        rotation,
        snap.grid,
      );
      if (wallSnap) {
        return wallSnap;
      }
    }
    return {
      pos: { x: snapToGrid(raw.x, snap.grid), y: snapToGrid(raw.y, snap.grid) },
      rotation,
    };
  }

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) {
      return;
    }
    const svg = d3.select(svgEl);
    svg.on("pointermove.addsymbol", (event: PointerEvent) => {
      setGhost(placementAt(event));
    });
    svg.on("pointerleave.addsymbol", () => {
      setGhost(null);
    });
    svg.on("click.addsymbol", (event: MouseEvent) => {
      const p = placementAt(event);
      ctx.onCommit(new AddSymbolOperation(type, p.pos, p.rotation));
    });
    return () => {
      svg.on("pointermove.addsymbol", null);
      svg.on("pointerleave.addsymbol", null);
      svg.on("click.addsymbol", null);
    };
  });

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) {
        return;
      }
      if (e.key === "r" || e.key === "R") {
        setRotation((r) => normalizeDegrees(r + (e.shiftKey ? -90 : 90)));
      } else if (["1", "2", "3", "4"].includes(e.key)) {
        setType(NATIVE_SYMBOL_TYPES[Number(e.key) - 1]);
      }
    };
    window.addEventListener("keydown", handler);
    return () => {
      window.removeEventListener("keydown", handler);
    };
  }, []);

  const companion: CompanionDescriptor = {
    Component: AddSymbolCompanion,
    props: {
      type,
      rotation,
      onSetType: setType,
      onSetRotation: setRotation,
    },
  };

  if (!ghost) {
    return <CompanionPortal host={ctx.companionHost} companion={companion} />;
  }
  const layer = new NativeSymbolLayer(type, [[ghost.pos, ghost.rotation]], []);
  return (
    <g className="pointer-events-none" opacity={0.5}>
      <CompanionPortal host={ctx.companionHost} companion={companion} />
      {layer.renderSymbols(map.mmPerUnit, SYMBOL_OFFSET_MM.get(type))}
      <circle
        cx={ghost.pos.x}
        cy={ghost.pos.y}
        r={3 / zoomK}
        className="fill-blue-600"
      />
    </g>
  );
}

function BackgroundCompanion({
  background,
  loading,
  error,
  pdfPage,
  pageCount,
  calibrating,
  calibrationDistance,
  onSetPdfPage,
  onReloadPage,
  onFile,
  onUpdate,
  onRemove,
  onStartCalibration,
  onApplyCalibration,
  onCancelCalibration,
}: {
  background: BackgroundLayer | null;
  loading: boolean;
  error: string | null;
  pdfPage: number;
  pageCount: number | null;
  calibrating: boolean;
  calibrationDistance: number | null;
  onSetPdfPage: (p: number) => void;
  onReloadPage: (() => void) | null;
  onFile: (f: File) => void;
  onUpdate: (bg: BackgroundLayer) => void;
  onRemove: () => void;
  onStartCalibration: () => void;
  onApplyCalibration: (realDistance: number) => void;
  onCancelCalibration: () => void;
}) {
  const [realDistance, setRealDistance] = useState(1);
  const bg = background;
  const aspect = bg ? bg.pixelHeight / bg.pixelWidth : 1;

  return (
    <div className="max-w-96 space-y-2">
      <h2 className="text-xl">Background</h2>
      <label className="block text-sm">
        {bg ? "Replace with" : "Load"} PDF, SVG, PNG or JPEG
        <input
          type="file"
          accept={BACKGROUND_ACCEPT}
          className="block text-sm file:mr-2 file:cursor-pointer file:border file:border-gray-500 file:bg-white file:px-2 file:py-1"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              onFile(f);
            }
            e.target.value = "";
          }}
        />
      </label>
      <div className="flex items-center gap-2">
        <NumberField
          label="PDF page"
          value={pdfPage}
          unit={pageCount ? `of ${pageCount.toString()}` : ""}
          precision={0}
          className="w-12"
          onCommit={(p) => {
            onSetPdfPage(Math.max(1, Math.round(p)));
          }}
        />
        {onReloadPage && (
          <SmallButton onClick={onReloadPage}>Load page</SmallButton>
        )}
      </div>
      {loading && <p className="text-sm">Loading…</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {bg && !calibrating && (
        <>
          <p className="truncate text-sm text-gray-700" title={bg.name}>
            {bg.name}
          </p>
          <label className="flex items-center gap-2 text-sm">
            Opacity
            <input
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              value={bg.opacity}
              onChange={(e) => {
                onUpdate({ ...bg, opacity: Number(e.target.value) });
              }}
            />
          </label>
          <div className="flex gap-2">
            <NumberField
              label="X"
              value={bg.x}
              onCommit={(x) => {
                onUpdate({ ...bg, x });
              }}
            />
            <NumberField
              label="Y"
              value={bg.y}
              onCommit={(y) => {
                onUpdate({ ...bg, y });
              }}
            />
          </div>
          <div className="flex gap-2">
            <NumberField
              label="W"
              value={bg.width}
              onCommit={(width) => {
                if (width > 0) {
                  onUpdate({ ...bg, width, height: width * aspect });
                }
              }}
            />
            <NumberField
              label="H"
              value={bg.height}
              onCommit={(height) => {
                if (height > 0) {
                  onUpdate({ ...bg, height, width: height / aspect });
                }
              }}
            />
          </div>
          {bg.paperWidthM && (
            <NumberField
              label="Drawing scale 1 :"
              value={bg.width / bg.paperWidthM}
              unit=""
              precision={1}
              className="w-20"
              onCommit={(s) => {
                if (s > 0 && bg.paperWidthM) {
                  const width = bg.paperWidthM * s;
                  onUpdate({ ...bg, width, height: width * aspect });
                }
              }}
            />
          )}
          <Hint>
            While this tool is active, drag the image to move it. Use
            calibration to scale it by a known distance (e.g. a door width or
            dimension line).
          </Hint>
          <div className="flex flex-wrap gap-1">
            <SmallButton onClick={onStartCalibration}>
              Calibrate scale…
            </SmallButton>
            <SmallButton onClick={onRemove}>Remove background</SmallButton>
          </div>
        </>
      )}
      {bg && calibrating && (
        <div className="space-y-2">
          <Hint>
            Click two points on the background whose real distance you know.
            Walls and symbols already drawn are scaled along with the
            background, so they stay in place on it.
          </Hint>
          {calibrationDistance !== null && (
            <>
              <p className="font-mono text-sm">
                Currently {calibrationDistance.toFixed(3)} m
              </p>
              <NumberField
                label="Real distance"
                value={realDistance}
                onCommit={setRealDistance}
              />
            </>
          )}
          <div className="flex gap-1">
            <SmallButton
              disabled={calibrationDistance === null || realDistance <= 0}
              onClick={() => {
                onApplyCalibration(realDistance);
              }}
            >
              Apply
            </SmallButton>
            <SmallButton onClick={onCancelCalibration}>Cancel</SmallButton>
          </div>
        </div>
      )}
    </div>
  );
}

function mapContentBounds(
  map: MapDataManager,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const layer of map.renderWalls()) {
    for (const s of layer.segments) {
      for (const p of s.points) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
    }
  }
  if (!isFinite(minX) || maxX - minX <= 0) {
    return null;
  }
  return { minX, minY, maxX, maxY };
}

export function BackgroundTool({ ctx }: { ctx: EditorContext }) {
  const { map, zoomK, svgRef, zoomGroupRef } = ctx;
  const bg = map.background;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfPage, setPdfPage] = useState(1);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [lastFile, setLastFile] = useState<File | null>(null);
  const [calibrating, setCalibrating] = useState(false);
  const [calibPoints, setCalibPoints] = useState<Point[]>([]);
  const [calibCursor, setCalibCursor] = useState<Point | null>(null);

  async function load(file: File, page: number) {
    setLoading(true);
    setError(null);
    try {
      const loaded = await loadBackgroundFile(file, page);
      setLastFile(file);
      setPageCount(loaded.pageCount ?? null);
      const aspect = loaded.pixelHeight / loaded.pixelWidth;

      let x = 0;
      let y = 0;
      let width = loaded.paperWidthM ? loaded.paperWidthM * 100 : 20; // assume 1:100
      if (bg) {
        // replacing: keep position, scale and rotation
        ({ x, y, width } = bg);
      } else {
        const bounds = mapContentBounds(map);
        if (bounds) {
          x = bounds.minX;
          y = bounds.minY;
          width = bounds.maxX - bounds.minX;
        }
      }
      ctx.onCommit(
        new SetBackgroundOperation({
          name: loaded.name,
          href: loaded.href,
          pixelWidth: loaded.pixelWidth,
          pixelHeight: loaded.pixelHeight,
          paperWidthM: loaded.paperWidthM,
          x,
          y,
          width,
          height: width * aspect,
          rotation: bg?.rotation ?? 0,
          opacity: bg?.opacity ?? 0.5,
        }),
      );
      if (!bg) {
        // let the new image render before fitting the view to it
        setTimeout(ctx.onFitView, 50);
      }
    } catch (e) {
      console.error(e);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  // Calibration clicks
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || !calibrating) {
      return;
    }
    const svg = d3.select(svgEl);
    svg.on("click.bgcalib", (event: MouseEvent) => {
      const p = toWorld(event, zoomGroupRef.current);
      setCalibPoints((prev) => (prev.length >= 2 ? [p] : [...prev, p]));
    });
    svg.on("pointermove.bgcalib", (event: PointerEvent) => {
      setCalibCursor(toWorld(event, zoomGroupRef.current));
    });
    return () => {
      svg.on("click.bgcalib", null);
      svg.on("pointermove.bgcalib", null);
    };
  }, [calibrating, svgRef, zoomGroupRef]);

  const calibrationDistance =
    calibPoints.length === 2 ? dist(calibPoints[0], calibPoints[1]) : null;

  const companion: CompanionDescriptor = {
    Component: BackgroundCompanion,
    props: {
      background: bg,
      loading,
      error,
      pdfPage,
      pageCount,
      calibrating,
      calibrationDistance,
      onSetPdfPage: setPdfPage,
      onReloadPage: lastFile?.name.toLowerCase().endsWith(".pdf")
        ? () => {
            void load(lastFile, pdfPage);
          }
        : null,
      onFile: (f: File) => {
        void load(f, pdfPage);
      },
      onUpdate: (newBg: BackgroundLayer) => {
        ctx.onCommit(new SetBackgroundOperation(newBg));
      },
      onRemove: () => {
        ctx.onCommit(new SetBackgroundOperation(null));
      },
      onStartCalibration: () => {
        setCalibPoints([]);
        setCalibrating(true);
      },
      onApplyCalibration: (real: number) => {
        if (!bg || calibrationDistance === null || calibrationDistance === 0) {
          return;
        }
        const f = real / calibrationDistance;
        const origin = calibPoints[0];
        // scale drawn walls and symbols too, so they stay on the background
        ctx.onCommit(new ScaleMapOperation(origin, f));
        setCalibrating(false);
        setCalibPoints([]);
      },
      onCancelCalibration: () => {
        setCalibrating(false);
        setCalibPoints([]);
      },
    },
  };

  const r = 4 / zoomK;
  return (
    <g>
      <CompanionPortal host={ctx.companionHost} companion={companion} />
      {bg && !calibrating && (
        <rect
          data-drag="background"
          x={bg.x}
          y={bg.y}
          width={bg.width}
          height={bg.height}
          transform={backgroundTransform(bg)}
          fill="transparent"
          strokeWidth={2}
          strokeDasharray="8 4"
          vectorEffect="non-scaling-stroke"
          className="cursor-move stroke-blue-500"
          onPointerDown={(e) => {
            beginDrag(e, ctx, (current, start) => {
              return new SetBackgroundOperation({
                ...bg,
                x: bg.x + current.x - start.x,
                y: bg.y + current.y - start.y,
              });
            });
          }}
        />
      )}
      {calibrating && (
        <g className="pointer-events-none">
          {calibPoints.length === 1 && calibCursor && (
            <line
              x1={calibPoints[0].x}
              y1={calibPoints[0].y}
              x2={calibCursor.x}
              y2={calibCursor.y}
              strokeWidth={2}
              strokeDasharray="6 4"
              vectorEffect="non-scaling-stroke"
              className="stroke-red-600"
            />
          )}
          {calibPoints.length === 2 && (
            <line
              x1={calibPoints[0].x}
              y1={calibPoints[0].y}
              x2={calibPoints[1].x}
              y2={calibPoints[1].y}
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
              className="stroke-red-600"
            />
          )}
          {calibPoints.map((p, idx) => (
            <circle
              // eslint-disable-next-line @eslint-react/no-array-index-key
              key={idx}
              cx={p.x}
              cy={p.y}
              r={r}
              vectorEffect="non-scaling-stroke"
              className="fill-white stroke-red-600"
            />
          ))}
        </g>
      )}
    </g>
  );
}

// Tactile map scale

/**
 * Finds the scale at which the final map gets `targetMm` wide (or high).
 * Wall thickness and entry margins are fixed in mm, so the size is not
 * proportional to the scale: iterate.
 */
function scaleForSize(
  map: MapDataManager,
  targetMm: number,
  dimension: "widthMm" | "heightMm",
): number | null {
  let s = map.mmPerUnit;
  for (let i = 0; i < 8; i++) {
    const layout = new MapDataManager(
      map.sourceWalls,
      map.symbols,
      null,
      s,
    ).finalLayout();
    if (!layout || layout[dimension] <= 0) {
      return null;
    }
    s *= targetMm / layout[dimension];
  }
  return s > 0 && Number.isFinite(s) ? s : null;
}

export function ScalePanel({
  map,
  onSetScale,
}: {
  map: MapDataManager;
  onSetScale: (mmPerUnit: number) => void;
}) {
  const layout = map.finalLayout();
  const set = (v: number | null) => {
    if (v !== null && v > 0 && Number.isFinite(v)) {
      onSetScale(v);
    }
  };
  return (
    <div className="space-y-1">
      <div>
        <NumberField
          label="1 m ="
          value={map.mmPerUnit}
          unit="mm"
          precision={3}
          className="w-16"
          onCommit={set}
        />
      </div>
      <div>
        <NumberField
          label="Scale 1 :"
          value={1000 / map.mmPerUnit}
          unit=""
          precision={1}
          className="w-16"
          onCommit={(n) => {
            set(1000 / n);
          }}
        />
      </div>
      {layout ? (
        <div className="space-y-1">
          <p className="text-sm">Final map size:</p>
          <div className="flex items-center gap-1">
            <NumberField
              value={layout.widthMm}
              unit="×"
              precision={1}
              className="w-16"
              onCommit={(w) => {
                set(scaleForSize(map, w, "widthMm"));
              }}
            />
            <NumberField
              value={layout.heightMm}
              unit="mm"
              precision={1}
              className="w-16"
              onCommit={(h) => {
                set(scaleForSize(map, h, "heightMm"));
              }}
            />
          </div>
        </div>
      ) : (
        <p className="text-xs text-gray-600">
          Size shows once there are walls.
        </p>
      )}
      <p className="max-w-52 text-xs text-gray-600">
        Type a width or height to fit the map to a plate. Symbols and wall
        thickness keep their physical size.
      </p>
    </div>
  );
}
