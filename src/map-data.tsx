import { Fragment, JSX } from "react";
import {
  centerlinesFromFaces,
  computeLineEndDiffs,
  findFacesFromPoly,
  in_poly,
  Line,
  nextWallId,
  Point,
  Poly,
  polyIntersect,
  PolyWithId,
  snapCenterline,
  snapLineEndsToEdges,
  snapPointToEdges,
} from "./geometry";
import * as d3 from "d3";
import * as symbols from "./symbols_react";

interface CadJsonBlock {
  rotation: number;
  matrix: number[]; // a 2D transformation as a row-major matrix in a linear array (tuple).
  location: [number, number, number];
}

interface CadJsonPolyline {
  vertices: [number, number, number][];
  closed: boolean;
}

interface CadJsonRenderingPartPoint {
  type: "point";
  geometry: [number, number];
}

interface CadJsonRenderingPartLines {
  type: "lines";
  geometry:
    | [number, number, number, number]
    | [number, number, number, number][];
}

type SvgPathCommandMoveTo = ["M", number, number];
type SvgPathCommandLineTo = ["L", number, number];
type SvgPathCommandQuadTo = ["Q", number, number, number, number];
type SvgPathCommandCubicTo = [
  "C",
  number,
  number,
  number,
  number,
  number,
  number,
];
type SvgPathCommandClose = "Z";

type SvgPathCommand =
  | SvgPathCommandMoveTo
  | SvgPathCommandLineTo
  | SvgPathCommandQuadTo
  | SvgPathCommandCubicTo
  | SvgPathCommandClose;

interface CadJsonRenderingPartPath {
  type: "path";
  geometry: SvgPathCommand[];
}

interface CadJsonRenderingPartFilledPaths {
  type: "filled-paths";
  geometry: SvgPathCommand[][];
}

interface CadJsonRenderingPartFilledPolygon {
  type: "filled-polygon";
  geometry: [number, number][];
}

type CadJsonRenderingPart =
  | CadJsonRenderingPartPoint
  | CadJsonRenderingPartLines
  | CadJsonRenderingPartPath
  | CadJsonRenderingPartFilledPaths
  | CadJsonRenderingPartFilledPolygon;

export interface CadJsonBlockDef {
  base_point: [number, number, number];
  rendering: CadJsonRenderingPart[];
}

export interface CadJson {
  blocks: Map<string, CadJsonBlock[]>;
  polylines: Map<string, CadJsonPolyline[]>;
  block_defs: Map<string, CadJsonBlockDef>;
}

export interface WallLayer {
  layerName: string;
  segments: PolyWithId[];
}

/**
 * Default scale: millimetres on the final tactile map per map unit (map units
 * are metres). Each map stores its own value in MapDataManager.mmPerUnit.
 */
export const DEFAULT_MM_PER_UNIT = 19.0;

export const WALL_THICKNESS_MM = 1.5;
/** Extra space around entry symbols in the final map, in mm. */
const ENTRY_MARGIN_MM = 6.0;

/** How far native symbols are pushed away from their anchor (the wall) in the final map. */
export const SYMBOL_OFFSET_MM = new Map<string, number>([
  ["WC", 3.0 + WALL_THICKNESS_MM / 2],
  ["Urinal", 3.0 + WALL_THICKNESS_MM / 2],
  ["Sink", -0.1],
  ["Entry", -2.5],
]);

/** Symbol layer names that NativeSymbolLayer can render. */
export const NATIVE_SYMBOL_TYPES = ["WC", "Urinal", "Sink", "Entry"] as const;

/**
 * Raster/vector image displayed behind the map while editing (never exported).
 * Position and size are in map units (metres).
 */
export interface BackgroundLayer {
  name: string;
  href: string; // data URL
  pixelWidth: number;
  pixelHeight: number;
  /** Paper width in metres, if known (PDF). Allows setting a drawing scale like 1:100. */
  paperWidthM?: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  opacity: number;
}

/** SVG transform that applies the rotation of the background. */
export function backgroundTransform(bg: BackgroundLayer): string {
  return `rotate(${(bg.rotation ?? 0).toString()} ${bg.x.toString()} ${bg.y.toString()})`;
}

export function backgroundCorners(bg: BackgroundLayer): Point[] {
  const origin = { x: bg.x, y: bg.y };
  return [
    origin,
    { x: bg.x + bg.width, y: bg.y },
    { x: bg.x + bg.width, y: bg.y + bg.height },
    { x: bg.x, y: bg.y + bg.height },
  ].map((corner) => rotatePointAround(corner, origin, bg.rotation ?? 0));
}

export function cloneWallLayers(walls: WallLayer[]): WallLayer[] {
  return walls.map((layer) => ({
    layerName: layer.layerName,
    segments: layer.segments.map((segment) => ({
      id: segment.id,
      closed: segment.closed,
      points: segment.points.map((p) => ({ x: p.x, y: p.y })),
    })),
  }));
}

function rotatePointAround(p: Point, center: Point, degrees: number): Point {
  const rad = (degrees * Math.PI) / 180;
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return {
    x: center.x + dx * Math.cos(rad) - dy * Math.sin(rad),
    y: center.y + dx * Math.sin(rad) + dy * Math.cos(rad),
  };
}

export abstract class SymbolLayer {
  private layerName: string;

  constructor(layerName: string) {
    this.layerName = layerName;
  }

  getLayerName(): string {
    return this.layerName;
  }

  abstract filter(predicate: (location: Point) => boolean): SymbolLayer | null;
  abstract renderSvgDefEntry(): [JSX.Element[], number, number];
  abstract renderSymbols(
    unitMmFactor: number,
    offsetMm?: number,
  ): JSX.Element[];
  abstract getPositions(): { pos: Point; rotation: number }[];
  abstract getSnapPoints(): Point[][];
  abstract getOriginBox(): Point[];
  abstract shiftPositions(shiftDeltas: Point[]): SymbolLayer;

  abstract transformPoints(transform: number[][]): SymbolLayer;

  /** Outline of every instance in map coordinates (for hit testing / selection). */
  abstract getFootprints(unitMmFactor: number, offsetMm?: number): Point[][];
  /** Returns a copy with instance `idx` moved to `pos` and rotated to `rotation` (degrees). */
  abstract setInstance(idx: number, pos: Point, rotation: number): SymbolLayer;
  /** Returns a copy without instance `idx`, or null if the layer would be empty. */
  abstract removeInstance(idx: number): SymbolLayer | null;
}

export class NativeSymbolLayer extends SymbolLayer {
  private locations: [Point, number][]; // x, y, rotation
  private svgSymbol: JSX.Element[];
  private snapBox: Point[];
  private unitWidth: number;
  private unitHeight: number;

  constructor(
    layerName: string,
    locations: [Point, number][],
    snapBox: Point[],
  ) {
    super(layerName);
    this.locations = locations;
    this.snapBox = snapBox;

    const nodeId = `symbol-cad-${layerName}`;
    switch (layerName) {
      case "WC":
        this.svgSymbol = [<symbols.Wc id={nodeId} key="wc" />];
        this.unitWidth = symbols.Wc.width;
        this.unitHeight = symbols.Wc.height;
        break;
      case "Urinal":
        this.svgSymbol = [<symbols.Urinal id={nodeId} key="urinal" />];
        this.unitWidth = symbols.Urinal.width;
        this.unitHeight = symbols.Urinal.height;
        break;
      case "Sink":
        this.svgSymbol = [
          <symbols.Sink id={nodeId} key="sink" />,
          <symbols.SinkStart id={`${nodeId}-start`} key="sink-start" />,
          <symbols.SinkBoth id={`${nodeId}-both`} key="sink-both" />,
          <symbols.SinkEnd id={`${nodeId}-end`} key="sink-end" />,
        ];
        this.unitWidth = symbols.Sink.width;
        this.unitHeight = symbols.Sink.height;
        break;
      case "Entry":
        this.svgSymbol = [<symbols.P0537X30 id={nodeId} key="entry" />];
        this.unitWidth = symbols.P0537X30.width;
        this.unitHeight = symbols.P0537X30.height;
        break;
      default:
        throw new Error(
          `Unsupported native symbol layer: ${this.getLayerName()}`,
        );
    }
  }

  filter(predicate: (location: Point) => boolean): SymbolLayer | null {
    const filteredLocations = this.locations.filter(([center]) =>
      predicate(center),
    );

    if (filteredLocations.length == 0) {
      return null;
    }

    return new NativeSymbolLayer(
      this.getLayerName(),
      filteredLocations,
      this.snapBox,
    );
  }

  renderSvgDefEntry(): [JSX.Element[], number, number] {
    return [
      // eslint-disable-next-line @eslint-react/no-missing-key
      this.svgSymbol,
      this.unitWidth,
      this.unitHeight,
    ];
  }
  renderSymbols(unitMmFactor: number, offsetMm?: number): JSX.Element[] {
    enum Overlap {
      None,
      Start,
      Both,
      End,
    }

    const targetWidth = this.unitWidth / unitMmFactor;
    const targetHeight = this.unitHeight / unitMmFactor;

    // for each location compare poistion via unitWidth/height to others to see if overlapping
    // rotate bounding box based on rotation
    // set flag map if overlapping on start (pre rotate left) or end (pre rotate right)

    const boundingBoxesRotated: Poly[] = this.locations.map(
      ([posCenterTop, rotation]) => {
        // rotate unit box around center
        const center = {
          x: posCenterTop.x,
          y: posCenterTop.y + targetHeight / 2,
        };
        const invertedRotation = (rotation + 180) % 360;
        const box = [
          { x: -targetWidth / 2, y: -targetHeight / 4 },
          { x: targetWidth / 2, y: -targetHeight / 4 },
          { x: targetWidth / 2, y: targetHeight / 4 },
          { x: -targetWidth / 2, y: targetHeight / 4 },
        ];
        const rotated = box.map((corner) => {
          const angleRad = (invertedRotation * Math.PI) / 180;
          const rotatedX =
            corner.x * Math.cos(angleRad) - corner.y * Math.sin(angleRad);
          const rotatedY =
            corner.x * Math.sin(angleRad) + corner.y * Math.cos(angleRad);
          return { x: rotatedX + center.x, y: rotatedY + center.y };
        });
        return { points: rotated, closed: true };
      },
    );

    const overlaps: Overlap[] = boundingBoxesRotated.map(() => Overlap.None);
    if (this.svgSymbol.length > 1) {
      for (let idxA = 0; idxA < boundingBoxesRotated.length; idxA++) {
        const boxA = boundingBoxesRotated[idxA];
        for (let idxB = 0; idxB < boundingBoxesRotated.length; idxB++) {
          if (idxA === idxB) {
            continue;
          }
          const boxB = boundingBoxesRotated[idxB];
          // check if any corner of boxA is inside boxB
          const [posCenterTopA, rotationA] = this.locations[idxA];
          const angleRadA = (rotationA * Math.PI) / 180;
          const centerA = {
            x: posCenterTopA.x,
            y: posCenterTopA.y + targetHeight / 2,
          };
          boxB.points.forEach((corner) => {
            if (in_poly(corner, boxA)) {
              const localCornerA = {
                x: corner.x - centerA.x,
                y: corner.y - centerA.y,
              };

              const rotatedLocalXA =
                localCornerA.x * Math.cos(-angleRadA) -
                localCornerA.y * Math.sin(-angleRadA);
              if (rotatedLocalXA < 0) {
                // start
                if (overlaps[idxA] === Overlap.End) {
                  overlaps[idxA] = Overlap.Both;
                } else if (overlaps[idxA] === Overlap.None) {
                  overlaps[idxA] = Overlap.Start;
                }
              } else {
                // end
                if (overlaps[idxA] === Overlap.Start) {
                  overlaps[idxA] = Overlap.Both;
                } else if (overlaps[idxA] === Overlap.None) {
                  overlaps[idxA] = Overlap.End;
                }
              }
            }
          });
        }
      }
    }

    return this.locations.map((loc, idx) => {
      const [centerTop, rotation] = loc;
      const invertedRotation = (rotation + 180) % 360;

      const heightOffset = { x: -targetWidth / 2, y: 0 };
      if (offsetMm !== undefined) {
        const offsetUnits = offsetMm / unitMmFactor;
        heightOffset.y += offsetUnits;
      }

      const translated: Point = {
        x: centerTop.x + heightOffset.x,
        y: centerTop.y + heightOffset.y,
      };

      let hrefId = `#symbol-cad-${this.getLayerName()}`;
      switch (overlaps[idx]) {
        case Overlap.Start:
          hrefId += "-start";
          break;
        case Overlap.Both:
          hrefId += "-both";
          break;
        case Overlap.End:
          hrefId += "-end";
          break;
        case Overlap.None:
          // no change
          break;
      }

      const rotateTransform = `rotate(${invertedRotation.toString()}, ${centerTop.x.toString()}, ${centerTop.y.toString()})`;
      return (
        <use
          key={`symbol-native-instance-${this.getLayerName()}-${idx.toString()}-${centerTop.x.toString()}-${centerTop.y.toString()}`}
          href={hrefId}
          x={translated.x}
          y={translated.y}
          transform={rotateTransform}
        />
      );
    });
  }

  getPositions(): { pos: Point; rotation: number }[] {
    return this.locations.map(([pos, rotation]) => {
      return { pos, rotation };
    });
  }

  getSnapPoints(): Point[][] {
    return this.locations.map(([center]) => {
      const corners = this.snapBox.map((corner) => ({
        x: corner.x + center.x,
        y: corner.y + center.y,
      }));
      // return points between corners
      const snapPoints: Point[] = [];
      for (let i = 0; i < corners.length; i++) {
        const start = corners[i];
        const end = corners[(i + 1) % corners.length];
        snapPoints.push({ x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 });
      }
      return snapPoints;
    });
  }

  getOriginBox(): Point[] {
    return this.snapBox;
  }

  shiftPositions(shiftDeltas: Point[]): SymbolLayer {
    const shiftedLocations: [Point, number][] = this.locations.map(
      ([pos, rotation], idx) => {
        const delta = shiftDeltas[idx];
        return [{ x: pos.x + delta.x, y: pos.y + delta.y }, rotation];
      },
    );
    return new NativeSymbolLayer(
      this.getLayerName(),
      shiftedLocations,
      this.snapBox,
    );
  }

  transformPoints(transform: number[][]): SymbolLayer {
    const transformedLocations: [Point, number][] = this.locations.map(
      ([pos, rotation]) => {
        const newPoint = transformPoint(pos, transform);
        const previousRotationMatrix = [
          [
            Math.cos((rotation * Math.PI) / 180),
            -Math.sin((rotation * Math.PI) / 180),
            0,
          ],
          [
            Math.sin((rotation * Math.PI) / 180),
            Math.cos((rotation * Math.PI) / 180),
            0,
          ],
          [0, 0, 1],
        ];
        const combinedMatrix = [
          [
            transform[0][0] * previousRotationMatrix[0][0] +
              transform[0][1] * previousRotationMatrix[1][0],
            transform[0][0] * previousRotationMatrix[0][1] +
              transform[0][1] * previousRotationMatrix[1][1],
            transform[0][0] * previousRotationMatrix[0][2] +
              transform[0][1] * previousRotationMatrix[1][2] +
              transform[0][2],
          ],
          [
            transform[1][0] * previousRotationMatrix[0][0] +
              transform[1][1] * previousRotationMatrix[1][0],
            transform[1][0] * previousRotationMatrix[0][1] +
              transform[1][1] * previousRotationMatrix[1][1],
            transform[1][0] * previousRotationMatrix[0][2] +
              transform[1][1] * previousRotationMatrix[1][2] +
              transform[1][2],
          ],
          [0, 0, 1],
        ];
        const newRotation = getRotationDegrees(combinedMatrix);
        return [newPoint, newRotation];
      },
    );
    return new NativeSymbolLayer(
      this.getLayerName(),
      transformedLocations,
      this.snapBox,
    );
  }

  addInstance(pos: Point, rotation: number): NativeSymbolLayer {
    return new NativeSymbolLayer(
      this.getLayerName(),
      [...this.locations, [pos, rotation]],
      this.snapBox,
    );
  }

  setInstance(idx: number, pos: Point, rotation: number): SymbolLayer {
    return new NativeSymbolLayer(
      this.getLayerName(),
      this.locations.map((loc, i) => (i === idx ? [pos, rotation] : loc)),
      this.snapBox,
    );
  }

  removeInstance(idx: number): SymbolLayer | null {
    const locations = this.locations.filter((_, i) => i !== idx);
    if (locations.length === 0) {
      return null;
    }
    return new NativeSymbolLayer(this.getLayerName(), locations, this.snapBox);
  }

  getFootprints(unitMmFactor: number, offsetMm = 0): Point[][] {
    return NativeSymbolLayer.footprintFor(
      this.getLayerName(),
      unitMmFactor,
      offsetMm,
      this.locations,
    );
  }

  /** Outline of a native symbol of the given type at the given anchor positions. */
  static footprintFor(
    layerName: string,
    unitMmFactor: number,
    offsetMm: number,
    locations: [Point, number][],
  ): Point[][] {
    const [w, h] = NativeSymbolLayer.unitSize(layerName);
    const width = w / unitMmFactor;
    const height = h / unitMmFactor;
    const off = offsetMm / unitMmFactor;
    return locations.map(([pos, rotation]) => {
      const corners = [
        { x: pos.x - width / 2, y: pos.y + off },
        { x: pos.x + width / 2, y: pos.y + off },
        { x: pos.x + width / 2, y: pos.y + off + height },
        { x: pos.x - width / 2, y: pos.y + off + height },
      ];
      return corners.map((c) => rotatePointAround(c, pos, rotation + 180));
    });
  }

  /** Size of the native symbol in mm on the final map. */
  static unitSize(layerName: string): [number, number] {
    switch (layerName) {
      case "WC":
        return [symbols.Wc.width, symbols.Wc.height];
      case "Urinal":
        return [symbols.Urinal.width, symbols.Urinal.height];
      case "Sink":
        return [symbols.Sink.width, symbols.Sink.height];
      case "Entry":
        return [symbols.P0537X30.width, symbols.P0537X30.height];
      default:
        throw new Error(`Unsupported native symbol layer: ${layerName}`);
    }
  }
}

export function transformPoint(p: Point, matrix: number[][]): Point {
  const vec = [p.x, p.y, 1];
  const newX =
    matrix[0][0] * vec[0] + matrix[0][1] * vec[1] + matrix[0][2] * vec[2];
  const newY =
    matrix[1][0] * vec[0] + matrix[1][1] * vec[1] + matrix[1][2] * vec[2];
  const w =
    matrix[2][0] * vec[0] + matrix[2][1] * vec[1] + matrix[2][2] * vec[2];
  return { x: newX / w, y: newY / w };
}

export function getRotationDegrees(matrix: number[][]): number {
  const a = matrix[0][0];
  const b = matrix[1][0];
  const c = matrix[0][1];
  const d = matrix[1][1];

  // Compute scales
  let scaleX = Math.sqrt(a * a + b * b);

  // Detect reflection (flip)
  const det = a * d - b * c;
  if (det < 0) {
    // Flip along X axis
    scaleX = -scaleX;
  }

  // Normalize rotation components
  const r_a = a / scaleX;
  const r_b = b / scaleX;

  // Compute rotation in radians
  const angleRad = Math.atan2(r_b, r_a);

  // Convert to degrees
  let angleDeg = angleRad * (180 / Math.PI);

  // Normalize to [0,360)
  if (angleDeg < 0) angleDeg += 360;

  return angleDeg;
}
export class CadSymbolLayer extends SymbolLayer {
  private cadBlockDef: CadJsonBlockDef;
  private locations: [Point, number, number[][]][]; // x, y, rotation, matrix
  private box: Point[];

  constructor(
    layerName: string,
    cadBlockDef: CadJsonBlockDef,
    locations: [Point, number, number[][]][],
    box: Point[],
  ) {
    super(layerName);
    this.cadBlockDef = cadBlockDef;
    this.locations = locations;
    this.box = box;
  }

  static fromApi(
    layerName: string,
    cadBlockDef: CadJsonBlockDef,
    locations: [number, number, number][],
    locationsMatrix: number[][][],
  ): CadSymbolLayer {
    const [, minX, maxX, minY, maxY] = CadSymbolLayer.renderGeometry(
      cadBlockDef.rendering,
    );
    const center: Point = {
      x: (minX + maxX) / 2,
      y: (minY + maxY) / 2,
    };
    const box = [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ];
    console.log("CAD symbol block box", layerName, box);

    if (!isFinite(center.x) || !isFinite(center.y)) {
      console.warn(
        "Non-finite center for CAD symbol block",
        layerName,
        cadBlockDef,
        minX,
        maxX,
        minY,
        maxY,
      );
    }

    const locationsCombined: [Point, number, number[][]][] = locations.map(
      (loc, idx) => {
        const rotation = getRotationDegrees(locationsMatrix[idx]);

        return [
          transformPoint(center, locationsMatrix[idx]),
          rotation,
          locationsMatrix[idx],
        ];
      },
    );

    return new CadSymbolLayer(layerName, cadBlockDef, locationsCombined, box);
  }

  filter(predicate: (location: Point) => boolean): CadSymbolLayer | null {
    const filteredLocations = this.locations.filter(([center, ,]) =>
      predicate(center),
    );

    if (filteredLocations.length == 0) {
      return null;
    }

    return new CadSymbolLayer(
      this.getLayerName(),
      this.cadBlockDef,
      filteredLocations,
      this.box,
    );
  }

  /**
   * Entry to be inserted into the SVG defs section.
   * Referenced by actual instances via <use> elements.
   */
  renderSvgDefEntry(): [JSX.Element[], number, number] {
    const [parts] = CadSymbolLayer.renderGeometry(this.cadBlockDef.rendering);
    const partsDom = parts.map((elem, idx) => (
      // eslint-disable-next-line @eslint-react/no-array-index-key
      <Fragment key={idx}>{elem}</Fragment>
    ));

    // eslint-disable-next-line @eslint-react/no-missing-key
    return [[<g>{partsDom}</g>], 0, 0];
  }

  /**
   * Render <use> elements for all instances of this symbol.
   */
  renderSymbols(unitMmFactor: number): JSX.Element[] {
    return this.locations.map((loc, idx) => {
      const [center, , matrix] = loc;

      const svgMatrix = `matrix(${matrix[0][0].toString()} ${matrix[1][0].toString()} ${matrix[0][1].toString()} ${matrix[1][1].toString()} ${matrix[0][2].toString()} ${matrix[1][2].toString()})`;

      return (
        <use
          key={`symbol-instance-${this.getLayerName()}-${idx.toString()}-${center.x.toString()}-${center.y.toString()}`}
          href={`#symbol-cad-${this.getLayerName()}`}
          transform={svgMatrix}
        />
      );
    });
  }

  getPositions(): { pos: Point; rotation: number }[] {
    return this.locations.map(([pos, rotation]) => {
      return { pos, rotation };
    });
  }

  getSnapPoints(): Point[][] {
    return this.locations.map(([, , matrix]) => {
      const corners = this.box.map((corner) => transformPoint(corner, matrix));
      // return points between corners
      const snapPoints: Point[] = [];
      for (let i = 0; i < corners.length; i++) {
        const start = corners[i];
        const end = corners[(i + 1) % corners.length];
        snapPoints.push({ x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 });
      }
      return snapPoints;
    });
  }

  getOriginBox(): Point[] {
    return this.box;
  }

  shiftPositions(shiftDeltas: Point[]): SymbolLayer {
    const shiftedLocations: [Point, number, number[][]][] = this.locations.map(
      ([pos, rotation, matrix], idx) => {
        const delta = shiftDeltas[idx];
        const updatedMatrix = [
          [matrix[0][0], matrix[0][1], matrix[0][2] + delta.x],
          [matrix[1][0], matrix[1][1], matrix[1][2] + delta.y],
          [matrix[2][0], matrix[2][1], matrix[2][2]],
        ];
        return [
          { x: pos.x + delta.x, y: pos.y + delta.y },
          rotation,
          updatedMatrix,
        ];
      },
    );
    return new CadSymbolLayer(
      this.getLayerName(),
      this.cadBlockDef,
      shiftedLocations,
      this.box,
    );
  }

  transformPoints(transform: number[][]): SymbolLayer {
    function multiplyMatrices(a: number[][], b: number[][]): number[][] {
      const result: number[][] = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ];
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          for (let k = 0; k < 3; k++) {
            result[i][j] += a[i][k] * b[k][j];
          }
        }
      }
      return result;
    }

    const transformedLocations: [Point, number, number[][]][] =
      this.locations.map(([pos, , matrix]) => {
        const combinedMatrix = multiplyMatrices(transform, matrix);
        const newPos = transformPoint(pos, transform);
        const newRotation = getRotationDegrees(combinedMatrix);
        return [newPos, newRotation, combinedMatrix];
      });
    return new CadSymbolLayer(
      this.getLayerName(),
      this.cadBlockDef,
      transformedLocations,
      this.box,
    );
  }

  setInstance(idx: number, pos: Point, rotation: number): SymbolLayer {
    const locations = this.locations.map((loc, i): [Point, number, number[][]] => {
      if (i !== idx) {
        return loc;
      }
      const [oldPos, oldRotation, matrix] = loc;
      const rad = ((rotation - oldRotation) * Math.PI) / 180;
      const toOrigin = [
        [1, 0, -oldPos.x],
        [0, 1, -oldPos.y],
        [0, 0, 1],
      ];
      const rotate = [
        [Math.cos(rad), -Math.sin(rad), 0],
        [Math.sin(rad), Math.cos(rad), 0],
        [0, 0, 1],
      ];
      const toTarget = [
        [1, 0, pos.x],
        [0, 1, pos.y],
        [0, 0, 1],
      ];
      const newMatrix = matrixMultiply(
        toTarget,
        matrixMultiply(rotate, matrixMultiply(toOrigin, matrix)),
      );
      return [pos, getRotationDegrees(newMatrix), newMatrix];
    });
    return new CadSymbolLayer(
      this.getLayerName(),
      this.cadBlockDef,
      locations,
      this.box,
    );
  }

  removeInstance(idx: number): SymbolLayer | null {
    const locations = this.locations.filter((_, i) => i !== idx);
    if (locations.length === 0) {
      return null;
    }
    return new CadSymbolLayer(
      this.getLayerName(),
      this.cadBlockDef,
      locations,
      this.box,
    );
  }

  getFootprints(): Point[][] {
    return this.locations.map(([, , matrix]) =>
      this.box.map((corner) => transformPoint(corner, matrix)),
    );
  }

  private static renderCadPoint(
    part: CadJsonRenderingPartPoint,
  ): [JSX.Element, number, number, number, number] {
    return [
      // eslint-disable-next-line @eslint-react/no-missing-key
      <circle cx={part.geometry[0]} cy={part.geometry[1]} />,
      part.geometry[0],
      part.geometry[0],
      part.geometry[1],
      part.geometry[1],
    ];
  }

  private static renderCadLines(
    part: CadJsonRenderingPartLines,
  ): [JSX.Element, number, number, number, number] {
    const linesArray = Array.isArray(part.geometry[0])
      ? (part.geometry as [number, number, number, number][])
      : [part.geometry as [number, number, number, number]];

    let minX = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let minY = Infinity;
    for (const line of linesArray) {
      minX = Math.min(minX, line[0], line[2]);
      maxX = Math.max(maxX, line[0], line[2]);
      minY = Math.min(minY, line[1], line[3]);
      maxY = Math.max(maxY, line[1], line[3]);
    }

    return [
      // eslint-disable-next-line @eslint-react/no-missing-key
      <g>
        {linesArray.map((line, idx) => (
          <line
            // eslint-disable-next-line @eslint-react/no-array-index-key
            key={idx}
            x1={line[0]}
            y1={line[1]}
            x2={line[2]}
            y2={line[3]}
          />
        ))}
      </g>,
      minX,
      maxX,
      minY,
      maxY,
    ];
  }

  private static renderCadPath(
    part: CadJsonRenderingPartPath,
  ): [JSX.Element, number, number, number, number] {
    const pathData = part.geometry
      .map((cmd) => {
        if (typeof cmd === "string") {
          return cmd + " ";
        } else {
          return cmd.join(" ") + " ";
        }
      })
      .join("");

    let minX = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let minY = Infinity;
    for (const cmd of part.geometry) {
      for (let i = 1; i < cmd.length; i += 2) {
        const x = cmd[i] as number;
        const y = cmd[i + 1] as number;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }

    // eslint-disable-next-line @eslint-react/no-missing-key
    return [<path d={pathData} />, minX, maxX, minY, maxY];
  }

  private static renderFilledPaths(
    part: CadJsonRenderingPartFilledPaths,
  ): [JSX.Element, number, number, number, number] {
    let minX = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let minY = Infinity;
    for (const pathCommands of part.geometry) {
      for (const cmd of pathCommands) {
        for (let i = 1; i < cmd.length; i += 2) {
          const x = cmd[i] as number;
          const y = cmd[i + 1] as number;
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      }
    }

    return [
      // eslint-disable-next-line @eslint-react/no-missing-key
      <g>
        {part.geometry.map((pathCommands, idx) => {
          const pathData = pathCommands
            .map((cmd) => {
              if (typeof cmd === "string") {
                return cmd + " ";
              } else {
                return cmd.join(" ") + " ";
              }
            })
            .join("");
          // eslint-disable-next-line @eslint-react/no-array-index-key
          return <path key={idx} d={pathData} />;
        })}
      </g>,
      minX,
      maxX,
      minY,
      maxY,
    ];
  }

  private static renderFilledPolygon(
    part: CadJsonRenderingPartFilledPolygon,
  ): [JSX.Element, number, number, number, number] {
    let minX = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let minY = Infinity;
    for (const point of part.geometry) {
      const x = point[0];
      const y = point[1];
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }

    const pathData = d3.path();
    part.geometry.forEach((point, idx) => {
      if (idx === 0) {
        pathData.moveTo(point[0], point[1]);
      } else {
        pathData.lineTo(point[0], point[1]);
      }
    });
    pathData.closePath();

    return [
      // eslint-disable-next-line @eslint-react/no-missing-key
      <path d={pathData.toString()} />,
      minX,
      maxX,
      minY,
      maxY,
    ];
  }

  private static renderGeometry(
    parts: CadJsonRenderingPart[],
  ): [JSX.Element[], number, number, number, number] {
    let [totalMinX, totalMaxX, totalMinY, totalMaxY] = [
      Infinity,
      -Infinity,
      Infinity,
      -Infinity,
    ];
    const elements: JSX.Element[] = [];
    for (const part of parts) {
      let elem: JSX.Element,
        minX: number,
        maxX: number,
        minY: number,
        maxY: number;
      switch (part.type) {
        case "point":
          [elem, minX, maxX, minY, maxY] = CadSymbolLayer.renderCadPoint(part);
          break;
        case "lines":
          [elem, minX, maxX, minY, maxY] = CadSymbolLayer.renderCadLines(part);
          break;
        case "path":
          [elem, minX, maxX, minY, maxY] = CadSymbolLayer.renderCadPath(part);
          break;
        case "filled-paths":
          [elem, minX, maxX, minY, maxY] =
            CadSymbolLayer.renderFilledPaths(part);
          break;
        case "filled-polygon":
          [elem, minX, maxX, minY, maxY] =
            CadSymbolLayer.renderFilledPolygon(part);
          break;
        default:
          throw new Error("Unsupported CAD rendering part type", part);
      }

      elements.push(elem);
      totalMinX = Math.min(totalMinX, minX);
      totalMaxX = Math.max(totalMaxX, maxX);
      totalMinY = Math.min(totalMinY, minY);
      totalMaxY = Math.max(totalMaxY, maxY);
    }

    return [elements, totalMinX, totalMaxX, totalMinY, totalMaxY];
  }
}

export interface MapOperationResult {
  sourceWalls: WallLayer[];
  symbolsCad: SymbolLayer[];
  /** Omit (undefined) to keep the current background. */
  background?: BackgroundLayer | null;
  /** Omit (undefined) to keep the current scale. */
  mmPerUnit?: number;
}

export abstract class MapOperation {
  abstract do(
    sourceWalls: WallLayer[],
    symbolsCad: SymbolLayer[],
    background: BackgroundLayer | null,
  ): MapOperationResult;
  undo() {
    // Maybe we can just store the diff from the do operation and apply it here
    // TODO: Check where shallow copies need to be replaced
    throw new Error("Method not implemented.");
  }
  redo() {
    // Only if we use the diff solution...
    throw new Error("Method not implemented.");
  }
}

export class ClipOperation extends MapOperation {
  private clipPoly: Poly;

  constructor(clipPoly: Poly) {
    super();
    this.clipPoly = clipPoly;
  }

  do(
    sourceWalls: WallLayer[],
    symbolsCad: SymbolLayer[],
  ): { sourceWalls: WallLayer[]; symbolsCad: SymbolLayer[] } {
    const newSourceWalls = sourceWalls
      .map((wall) => {
        return {
          layerName: wall.layerName,
          segments: polyIntersect(this.clipPoly, wall.segments).map(
            (segment) => {
              return {
                points: segment.points,
                closed: segment.closed,
                id: nextWallId(),
              };
            },
          ),
        };
      })
      .filter((wall) => wall.segments.length > 0);

    const newSymbolsCad = symbolsCad
      .map((symbolLayer) =>
        symbolLayer.filter((location) => in_poly(location, this.clipPoly)),
      )
      .filter((layer) => layer != null);

    return { sourceWalls: newSourceWalls, symbolsCad: newSymbolsCad };
  }
}

export class AddHelplineOperation extends MapOperation {
  private helpline: [Point, Point];

  constructor(helpline: [Point, Point]) {
    super();
    this.helpline = helpline;
  }

  do(
    sourceWalls: WallLayer[],
    symbolsCad: SymbolLayer[],
  ): { sourceWalls: WallLayer[]; symbolsCad: SymbolLayer[] } {
    let targetLayer = sourceWalls.find((wall) => wall.layerName == "Helplines");
    if (targetLayer == undefined) {
      targetLayer = { layerName: "Helplines", segments: [] };
      sourceWalls.push(targetLayer);
    }

    targetLayer.segments.push({
      id: nextWallId(),
      closed: false,
      points: this.helpline,
    });

    return { sourceWalls, symbolsCad };
  }
}

export class AddCenterlineOperation extends MapOperation {
  private centerline: { centerline: Line; sourceEdges: Line[] }[];
  private face: Poly;

  constructor(
    centerline: { centerline: Line; sourceEdges: Line[] }[],
    face: Poly,
  ) {
    super();
    this.centerline = centerline;
    this.face = face;
  }

  do(
    sourceWalls: WallLayer[],
    symbolsCad: SymbolLayer[],
  ): { sourceWalls: WallLayer[]; symbolsCad: SymbolLayer[] } {
    for (const layer of sourceWalls) {
      layer.segments = layer.segments.map((segment) => {
        return {
          id: nextWallId(),
          closed: segment.closed,
          points: segment.points.map((point) => {
            return snapCenterline(point, this.centerline, this.face);
          }),
        };
      });
    }
    const snappedSymbolsCad = symbolsCad.map((symbolLayer) => {
      const snapPoints = symbolLayer.getSnapPoints();
      // test all 4 snap points per instance for this symbol layer and shift symbol if one activates
      const shiftDeltas: Point[] = snapPoints.map((points) => {
        return points
          .map((point) => {
            const snappedPoint = snapCenterline(
              point,
              this.centerline,
              this.face,
            );
            return {
              x: snappedPoint.x - point.x,
              y: snappedPoint.y - point.y,
            };
          })
          .reduce(
            (acc, delta) => {
              if (
                Math.abs(delta.x) > Math.abs(acc.x) ||
                Math.abs(delta.y) > Math.abs(acc.y)
              ) {
                return delta;
              } else {
                return acc;
              }
            },
            { x: 0, y: 0 },
          );
      });
      return symbolLayer.shiftPositions(shiftDeltas);
    });
    return { sourceWalls, symbolsCad: snappedSymbolsCad };
  }
}

export class SnapEndsOperation extends MapOperation {
  private wallUpdate: { wallId: number; newPoints: Point[] }[];
  private symbolUpdate: { layer: string; positionDeltas: Point[] }[];

  constructor(
    wallUpdate: { wallId: number; newPoints: Point[] }[],
    symbolUpdate: { layer: string; positionDeltas: Point[] }[],
  ) {
    super();
    this.wallUpdate = wallUpdate;
    this.symbolUpdate = symbolUpdate;
  }

  do(
    sourceWalls: WallLayer[],
    symbolsCad: SymbolLayer[],
  ): { sourceWalls: WallLayer[]; symbolsCad: SymbolLayer[] } {
    for (const layer of sourceWalls) {
      layer.segments = layer.segments.map((segment) => {
        const updateForSegment = this.wallUpdate.find(
          (u) => u.wallId === segment.id,
        );
        if (updateForSegment) {
          return {
            id: nextWallId(),
            closed: segment.closed,
            points: updateForSegment.newPoints,
          };
        } else {
          return segment;
        }
      });
    }

    const updatedSymols = symbolsCad.map((symbolLayer) => {
      const updateForLayer = this.symbolUpdate.find(
        (u) => u.layer === symbolLayer.getLayerName(),
      );
      if (updateForLayer) {
        return symbolLayer.shiftPositions(updateForLayer.positionDeltas);
      } else {
        return symbolLayer;
      }
    });

    return { sourceWalls, symbolsCad: updatedSymols };
  }
}

export class SymbolReplaceOperation extends MapOperation {
  do(
    sourceWalls: WallLayer[],
    symbolsCad: SymbolLayer[],
  ): { sourceWalls: WallLayer[]; symbolsCad: SymbolLayer[] } {
    const nativeReplacementMap = new Map<string, string>([
      ["WC1_45_65", "WC"],
      ["URI_35-5_40", "Urinal"],
      ["WB1_50_45", "Sink"],
    ]);
    const convertedNativeSymbolLayers = symbolsCad
      .filter((symbolLayer) =>
        nativeReplacementMap.has(symbolLayer.getLayerName()),
      )
      .map((symbolLayer) => {
        let newLayerName = "";
        switch (symbolLayer.getLayerName()) {
          case "WC1_45_65":
            newLayerName = "WC";
            break;
          case "URI_35-5_40":
            newLayerName = "Urinal";
            break;
          case "WB1_50_45":
            newLayerName = "Sink";
            break;
          default:
            throw new Error(
              `Unsupported CAD symbol layer name: ${symbolLayer.getLayerName()}`,
            );
        }

        const [min, max] = symbolLayer.getOriginBox().reduce<[number, number]>(
          (acc, point) => {
            if (point.y < acc[0]) {
              acc[0] = point.y;
            }
            if (point.y > acc[1]) {
              acc[1] = point.y;
            }
            return acc;
          },
          [Infinity, -Infinity],
        );

        const heightOffset = (max - min) / 2;

        return new NativeSymbolLayer(
          newLayerName,
          symbolLayer.getPositions().map(({ pos, rotation }) => {
            // adjust from center, center to center bottom by adding rotation-aware offset
            const offsetX =
              heightOffset * Math.sin((rotation * Math.PI) / 180) || 0;
            const offsetY =
              heightOffset * Math.cos((rotation * Math.PI) / 180) || 0;

            return [{ x: pos.x - offsetX, y: pos.y + offsetY }, rotation];
          }),
          symbolLayer.getOriginBox(),
        );
      });
    const nativeSymbolLayers = [
      ...convertedNativeSymbolLayers,
      ...symbolsCad,
    ].filter((layer) =>
      ["WC", "Entry", "Sink", "Urinal"].includes(layer.getLayerName()),
    );

    return { sourceWalls, symbolsCad: nativeSymbolLayers };
  }
}

class CadToSvgCoordinatesOperation extends MapOperation {
  do(
    sourceWalls: WallLayer[],
    symbolsCad: SymbolLayer[],
  ): { sourceWalls: WallLayer[]; symbolsCad: SymbolLayer[] } {
    const maxY = sourceWalls.reduce((acc, wallLayer) => {
      for (const segment of wallLayer.segments) {
        for (const point of segment.points) {
          acc = Math.max(acc, point.y);
        }
      }
      return acc;
    }, -Infinity);

    const cadSymbolLayers = symbolsCad as CadSymbolLayer[];

    const wallsYFlipped = sourceWalls.map((wallLayer) => {
      return {
        layerName: wallLayer.layerName,
        segments: wallLayer.segments.map((segment) => {
          return {
            id: segment.id,
            closed: segment.closed,
            points: segment.points.map((point) => {
              return { x: point.x, y: maxY - point.y };
            }),
          };
        }),
      };
    });

    const symbolsCadFlipped: SymbolLayer[] = cadSymbolLayers.map(
      (symbolLayer) => {
        return symbolLayer.transformPoints([
          [1, 0, 0],
          [0, -1, maxY],
          [0, 0, 1],
        ]);
      },
    );
    return { sourceWalls: wallsYFlipped, symbolsCad: symbolsCadFlipped };
  }
}

export class RemoveLayerOperation extends MapOperation {
  private wallLayerNames: string[];
  private symbolLayerNames: string[];

  constructor(wallLayerNames: string[], symbolLayerNames: string[]) {
    super();
    this.wallLayerNames = wallLayerNames;
    this.symbolLayerNames = symbolLayerNames;
  }

  do(
    sourceWalls: WallLayer[],
    symbolsCad: SymbolLayer[],
  ): { sourceWalls: WallLayer[]; symbolsCad: SymbolLayer[] } {
    const newSourceWalls = sourceWalls.filter(
      (wall) => !this.wallLayerNames.includes(wall.layerName),
    );
    const newSymbolsCad = symbolsCad.filter(
      (symbolLayer) =>
        !this.symbolLayerNames.includes(symbolLayer.getLayerName()),
    );
    return { sourceWalls: newSourceWalls, symbolsCad: newSymbolsCad };
  }
}

export class DeletePointOperation extends MapOperation {
  private polyId: number;
  private pointId: number;
  constructor(polyId: number, pointIndex: number) {
    super();
    this.polyId = polyId;
    this.pointId = pointIndex;
  }

  do(
    sourceWalls: WallLayer[],
    symbolsCad: SymbolLayer[],
  ): { sourceWalls: WallLayer[]; symbolsCad: SymbolLayer[] } {
    const newSourceWalls = sourceWalls.map((wallLayer) => {
      return {
        layerName: wallLayer.layerName,
        segments: wallLayer.segments
          .map((segment) => {
            if (segment.id === this.polyId) {
              const newPoints = segment.points.filter(
                (_, idx) => idx !== this.pointId,
              );
              if (newPoints.length < 2) {
                return null;
              }

              return {
                id: nextWallId(),
                closed: segment.closed,
                points: newPoints,
              };
            } else {
              return segment;
            }
          })
          .filter((segment) => segment != null),
      };
    });

    return { sourceWalls: newSourceWalls, symbolsCad };
  }
}

export class MovePointOperation extends MapOperation {
  private polyId: number;
  private pointIndex: number;
  private newPosition: Point;
  constructor(polyId: number, pointIndex: number, newPosition: Point) {
    super();
    this.polyId = polyId;
    this.pointIndex = pointIndex;
    this.newPosition = newPosition;
  }

  do(
    sourceWalls: WallLayer[],
    symbolsCad: SymbolLayer[],
  ): { sourceWalls: WallLayer[]; symbolsCad: SymbolLayer[] } {
    const newSourceWalls = sourceWalls.map((wallLayer) => {
      return {
        layerName: wallLayer.layerName,
        segments: wallLayer.segments.map((segment) => {
          if (segment.id === this.polyId) {
            const newPoints = segment.points.map((point, idx) => {
              if (idx === this.pointIndex) {
                return this.newPosition;
              } else {
                return point;
              }
            });

            return {
              id: segment.id,
              closed: segment.closed,
              points: newPoints,
            };
          } else {
            return segment;
          }
        }),
      };
    });

    return { sourceWalls: newSourceWalls, symbolsCad };
  }
}

export function matrixMultiply(a: number[][], b: number[][]): number[][] {
  const result: number[][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      for (let k = 0; k < 3; k++) {
        result[i][j] += a[i][k] * b[k][j];
      }
    }
  }
  return result;
}

export class SetEntryOperation extends MapOperation {
  private entryLine: [Point, Point];

  constructor(entryLine: [Point, Point]) {
    super();
    this.entryLine = entryLine;
  }

  do(
    sourceWalls: WallLayer[],
    symbolsCad: SymbolLayer[],
    background: BackgroundLayer | null,
  ): MapOperationResult {
    // transform all points, so that entry line is at bottom
    const entryStart = this.entryLine[0];
    const entryEnd = this.entryLine[1];
    const angle = Math.atan2(
      entryEnd.y - entryStart.y,
      entryEnd.x - entryStart.x,
    );
    const cosAngle = Math.cos(-angle);
    const sinAngle = Math.sin(-angle);

    const transformationOrigin = {
      x: (entryStart.x + entryEnd.x) / 2,
      y: (entryStart.y + entryEnd.y) / 2,
    };
    const translateToOriginMatrix = [
      [1, 0, -transformationOrigin.x],
      [0, 1, -transformationOrigin.y],
      [0, 0, 1],
    ];
    let rotationMatrix = [
      [cosAngle, -sinAngle, 0],
      [sinAngle, cosAngle, 0],
      [0, 0, 1],
    ];
    // Combine translation to origin, rotation, and translation back
    let transofrmationMatrix = matrixMultiply(
      rotationMatrix,
      translateToOriginMatrix,
    );

    // transform all and then check if most are above or if we need to rotate 180
    let aboveCount = 0;
    let belowCount = 0;
    for (const wallLayer of sourceWalls) {
      for (const segment of wallLayer.segments) {
        for (const point of segment.points) {
          const transformed = transformPoint(point, transofrmationMatrix);
          if (Math.abs(transformed.y) < 1e-6) {
            continue; // on the entry line itself, says nothing about the side
          }
          if (transformed.y < 0) {
            aboveCount += 1;
          } else {
            belowCount += 1;
          }
        }
      }
    }

    const rotate180 = belowCount > aboveCount;
    if (rotate180) {
      // update transformation matrix to include 180 rotation
      rotationMatrix = [
        [-cosAngle, sinAngle, 0],
        [-sinAngle, -cosAngle, 0],
        [0, 0, 1],
      ];
      transofrmationMatrix = matrixMultiply(
        rotationMatrix,
        translateToOriginMatrix,
      );
    }

    // get shift
    let leftMost = Infinity;
    let bottomMost = Infinity;
    for (const wallLayer of sourceWalls) {
      for (const segment of wallLayer.segments) {
        for (const point of segment.points) {
          const transformed = transformPoint(point, transofrmationMatrix);
          leftMost = Math.min(leftMost, transformed.x);
          bottomMost = Math.min(bottomMost, transformed.y);
        }
      }
    }
    const shiftMatrix = [
      [1, 0, -leftMost],
      [0, 1, -bottomMost],
      [0, 0, 1],
    ];
    transofrmationMatrix = matrixMultiply(shiftMatrix, transofrmationMatrix);

    const newSourceWalls = sourceWalls.map((wallLayer) => {
      return {
        layerName: wallLayer.layerName,
        segments: wallLayer.segments.map((segment) => {
          return {
            id: segment.id,
            closed: segment.closed,
            points: segment.points.map((point) => {
              return transformPoint(point, transofrmationMatrix);
            }),
          };
        }),
      };
    });

    const entryCenterTransformed = transformPoint(
      {
        x: (this.entryLine[0].x + this.entryLine[1].x) / 2,
        y: (this.entryLine[0].y + this.entryLine[1].y) / 2,
      },
      transofrmationMatrix,
    );

    const transformedSymbolsCad = symbolsCad.map((symbolLayer) => {
      return symbolLayer.transformPoints(transofrmationMatrix);
    });

    // add entry symbol at transformed position
    const existingEntrySymbolLayer = transformedSymbolsCad.find(
      (layer) => layer.getLayerName() === "Entry",
    );
    const existingEntriesPositions: [Point, number][] = existingEntrySymbolLayer
      ? existingEntrySymbolLayer.getPositions().map(({ pos, rotation }) => {
          return [pos, rotation];
        })
      : [];
    const entrySymbolLayer = new NativeSymbolLayer(
      "Entry",
      [[entryCenterTransformed, 180], ...existingEntriesPositions],
      [],
    );

    const newSymbolsCad = transformedSymbolsCad.filter(
      (layer) => layer.getLayerName() !== "Entry",
    );

    newSymbolsCad.push(entrySymbolLayer);

    const newBackground = background && {
      ...background,
      ...transformPoint(background, transofrmationMatrix),
      rotation:
        ((background.rotation ?? 0) +
          getRotationDegrees(transofrmationMatrix)) %
        360,
    };

    return {
      sourceWalls: newSourceWalls,
      symbolsCad: newSymbolsCad,
      background: newBackground,
    };
  }
}

/**
 * Holds map data and provides methods for non destructive modification.
 */
export class MapDataManager {
  sourceWalls: WallLayer[];
  symbols: SymbolLayer[];
  background: BackgroundLayer | null;
  /** Scale of the final tactile map: millimetres per map unit (metre). */
  mmPerUnit: number;

  constructor(
    sourceWalls: WallLayer[],
    symbolsCad: SymbolLayer[],
    background: BackgroundLayer | null = null,
    mmPerUnit: number = DEFAULT_MM_PER_UNIT,
  ) {
    this.sourceWalls = sourceWalls;
    this.symbols = symbolsCad;
    this.background = background;
    this.mmPerUnit = mmPerUnit;
  }

  /**
   * Area and physical size of the final tactile map (as exported by FinalSvg).
   * Null when there are no walls yet.
   */
  finalLayout(): {
    viewBox: [number, number, number, number];
    widthMm: number;
    heightMm: number;
    wallThicknessUnits: number;
  } | null {
    const unitMm = this.mmPerUnit;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const wallLayer of this.sourceWalls) {
      for (const segment of wallLayer.segments) {
        for (const point of segment.points) {
          minX = Math.min(minX, point.x);
          minY = Math.min(minY, point.y);
          maxX = Math.max(maxX, point.x);
          maxY = Math.max(maxY, point.y);
        }
      }
    }
    const entryMargin = ENTRY_MARGIN_MM / unitMm;
    for (const symbolLayer of this.symbols.filter(
      (layer) => layer.getLayerName() == "Entry",
    )) {
      for (const { pos: point } of symbolLayer.getPositions()) {
        minX = Math.min(minX, point.x - entryMargin);
        minY = Math.min(minY, point.y - entryMargin);
        maxX = Math.max(maxX, point.x + entryMargin);
        maxY = Math.max(maxY, point.y + entryMargin);
      }
    }
    if (!isFinite(minX)) {
      return null;
    }

    // add wall thickness to viewbox
    const wallThicknessUnits = WALL_THICKNESS_MM / unitMm;
    const extra = wallThicknessUnits / 2;
    const viewBox: [number, number, number, number] = [
      minX - extra,
      minY - extra,
      maxX - minX + extra * 2,
      maxY - minY + extra * 2,
    ];
    return {
      viewBox,
      widthMm: viewBox[2] * unitMm,
      heightMm: viewBox[3] * unitMm,
      wallThicknessUnits,
    };
  }

  static empty(): MapDataManager {
    return new MapDataManager([], []);
  }

  saveToJson(): string {
    return JSON.stringify(this, null, 2);
  }

  static loadFromJson(jsonString: string): MapDataManager {
    const instance = new MapDataManager([], []);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const parsed = JSON.parse(jsonString, (key, value) => {
      if (key === "sourceWalls") {
        const res = value as WallLayer[];
        // reset ids
        for (const layer of res) {
          for (const segment of layer.segments) {
            segment.id = nextWallId();
          }
        }
        return res;
      } else if (key === "symbols") {
        // check if cadBlockDef exists to determine type
        const symbolsArray = value as unknown[];
        const res: SymbolLayer[] = symbolsArray.map((symbolObj) => {
          const symbolTyped = symbolObj as {
            layerName: string;
            cadBlockDef?: CadJsonBlockDef;
            locations?: [Point, number, number[][]][];
            box?: Point[];
          };
          if (
            symbolTyped.cadBlockDef &&
            symbolTyped.locations &&
            symbolTyped.box
          ) {
            return new CadSymbolLayer(
              symbolTyped.layerName,
              symbolTyped.cadBlockDef,
              symbolTyped.locations,
              symbolTyped.box,
            );
          } else {
            // Assume native symbol layer
            const nativeSymbolTyped = symbolObj as {
              layerName: string;
              locations: [Point, number][];
              snapBox: Point[];
            };
            return new NativeSymbolLayer(
              nativeSymbolTyped.layerName,
              nativeSymbolTyped.locations,
              nativeSymbolTyped.snapBox,
            );
          }
        });
        return res;
      }
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      return value;
    });
    Object.assign(instance, parsed);
    return instance;
  }

  static fromDxfApiJson(json: unknown) {
    const typedJson = json as CadJson;
    const layers = Object.entries(typedJson.polylines) as [
      string,
      CadJsonPolyline[],
    ][];

    const sourceWalls: WallLayer[] = layers.map(([layer, polylines]) => {
      return {
        layerName: layer,
        segments: polylines.map((poly) => {
          return {
            id: nextWallId(),
            points: poly.vertices.map((v) => {
              return { x: v[0], y: v[1] };
            }),
            closed: poly.closed,
          };
        }),
      };
    });

    const symbolsCad: CadSymbolLayer[] = [];

    const blocks = new Map<string, CadJsonBlock[]>(
      Object.entries(typedJson.blocks),
    );
    const blockDefs = new Map<string, CadJsonBlockDef>(
      Object.entries(typedJson.block_defs),
    );

    for (const [blockName, blockInstances] of blocks.entries()) {
      const blockDef = blockDefs.get(blockName);
      if (!blockDef) {
        console.error(`No block definition found for block ${blockName}`);
        continue;
      }
      const locations: [number, number, number][] = blockInstances.map(
        (block) => {
          return [block.location[0], block.location[1], block.rotation];
        },
      );
      const locationsMatrix: number[][][] = blockInstances.map((block) => {
        // Convert 2d matrix from linear array to 2d array
        const m = block.matrix;
        return [
          [m[0], m[3], m[6]],
          [m[1], m[4], m[7]],
          [m[2], m[5], m[8]],
        ];
      });
      const symbolLayer = CadSymbolLayer.fromApi(
        blockName,
        blockDef,
        locations,
        locationsMatrix,
      );
      symbolsCad.push(symbolLayer);
    }

    const mapDataManager = new MapDataManager(sourceWalls, symbolsCad);
    const cadToSvgOp = new CadToSvgCoordinatesOperation();
    return mapDataManager.applyOperation(cadToSvgOp);
  }

  renderWalls(): WallLayer[] {
    return this.sourceWalls;
  }

  renderPlanarFaces(
    selectedLayers: string[],
  ): [{ centerline: Line; sourceEdges: Line[] }[], Poly][] {
    const polySearch = Array.from(
      this.sourceWalls
        .filter((wallLayer) => selectedLayers.includes(wallLayer.layerName))
        .flatMap((wallLayer) => wallLayer.segments),
    );
    const faces = findFacesFromPoly(polySearch);
    const centerlines = centerlinesFromFaces(faces);
    // zip
    const result: [{ centerline: Line; sourceEdges: Line[] }[], Poly][] =
      faces.map((face, idx) => {
        return [centerlines[idx], face];
      });
    return result;
  }

  renderSymbols(): SymbolLayer[] {
    return this.symbols;
  }

  getWallSnapSuggestions(
    selectedLayers: string[],
    distance: number,
  ): {
    subtracted: Line[];
    added: Line[];
    update: { wallId: number; newPoints: Point[] }[];
  } {
    const toConsider = this.sourceWalls
      .filter((wallLayer) => selectedLayers.includes(wallLayer.layerName))
      .flatMap((wallLayer) => wallLayer.segments);

    const snapped: (Poly | null)[] = snapLineEndsToEdges(toConsider, distance);
    const [subtracted, added]: [Line[], Line[]] = computeLineEndDiffs(
      toConsider,
      snapped,
    );
    // zip the updates and filter out nulls
    const update: { wallId: number; newPoints: Point[] }[] = snapped
      .map((poly, idx) => {
        if (poly == null) {
          return null;
        } else {
          return {
            wallId: toConsider[idx].id,
            newPoints: poly.points,
          };
        }
      })
      .filter((update) => update !== null);

    return {
      subtracted: subtracted,
      added: added,
      update: update,
    };
  }

  getSymbolSnapSuggestions(
    selectedWallLayers: string[],
    selectedSymbolLayers: string[],
    distance: number,
  ): {
    lines: Line[];
    update: { layer: string; positionDeltas: Point[] }[];
  } {
    const symbolsToConsider = this.symbols.filter((symbolLayer) =>
      selectedSymbolLayers.includes(symbolLayer.getLayerName()),
    );
    const wallsToConsider = this.sourceWalls
      .filter((wallLayer) => selectedWallLayers.includes(wallLayer.layerName))
      .flatMap((wallLayer) => wallLayer.segments);

    const deltas: [string, ([Point, Point] | null)[]][] = symbolsToConsider.map(
      (symbolLayer) => {
        return [
          symbolLayer.getLayerName(),
          symbolLayer.getSnapPoints().map((snapPoints) => {
            return snapPoints
              .map((point) => {
                const snappedPoint: Point | null = snapPointToEdges(
                  point,
                  wallsToConsider,
                  distance,
                );
                if (snappedPoint) {
                  return [point, snappedPoint] as [Point, Point];
                } else {
                  return null;
                }
              })
              .reduce((acc, delta) => {
                if (delta != null) {
                  return delta;
                } else {
                  return acc;
                }
              }, null);
          }),
        ];
      },
    );

    const lines: Line[] = deltas.flatMap(([, deltasPerInstance]) => {
      return deltasPerInstance
        .filter((delta) => delta != null)
        .map((delta: [Point, Point]) => {
          return {
            p1: delta[0],
            p2: delta[1],
          } as Line;
        });
    });

    const updateDeltas: { layer: string; positionDeltas: Point[] }[] =
      deltas.map(([layerName, deltasPerInstance]) => {
        const positionDeltas: Point[] = deltasPerInstance.map((delta) => {
          if (delta != null) {
            return {
              x: delta[1].x - delta[0].x,
              y: delta[1].y - delta[0].y,
            };
          } else {
            return { x: 0, y: 0 };
          }
        });
        return { layer: layerName, positionDeltas: positionDeltas };
      });

    return {
      lines: lines,
      update: updateDeltas,
    };
  }

  getAvailableWallLayers(): string[] {
    return this.sourceWalls.map((wallLayer) => wallLayer.layerName);
  }

  getAvailableSymbolLayers(): string[] {
    return this.symbols.map((symbolLayer) => symbolLayer.getLayerName());
  }

  applyOperation(mapOperation: MapOperation): MapDataManager {
    // Some operations mutate the walls they get. Hand them a copy, so that
    // previous MapDataManager instances (undo history) stay untouched.
    const res = mapOperation.do(
      cloneWallLayers(this.sourceWalls),
      [...this.symbols],
      this.background,
    );
    return new MapDataManager(
      res.sourceWalls,
      res.symbolsCad,
      res.background === undefined ? this.background : res.background,
      res.mmPerUnit ?? this.mmPerUnit,
    );
  }

  applyClip(clipPoly: Poly): MapDataManager {
    const op = new ClipOperation(clipPoly);
    return this.applyOperation(op);
  }

  addHelpline(helpline: [Point, Point]): MapDataManager {
    const op = new AddHelplineOperation(helpline);
    return this.applyOperation(op);
  }

  addCenterline(
    centerlines: { centerline: Line; sourceEdges: Line[] }[],
    face: Poly,
  ): MapDataManager {
    const op = new AddCenterlineOperation(centerlines, face);
    return this.applyOperation(op);
  }

  applySnapUpdate(
    wallUpdate: {
      wallId: number;
      newPoints: Point[];
    }[],
    symbolUpdate: { layer: string; positionDeltas: Point[] }[],
  ): MapDataManager {
    const op = new SnapEndsOperation(wallUpdate, symbolUpdate);
    return this.applyOperation(op);
  }
}
