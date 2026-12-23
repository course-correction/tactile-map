/**
 * Operations for creating / editing maps by hand (as opposed to the CAD
 * cleanup operations in map-data.tsx). All of them are pure: they never
 * mutate their inputs and keep wall ids stable where possible, so that
 * selections and React keys survive an edit.
 */
import { nextWallId, Point } from "./geometry";
import {
  BackgroundLayer,
  MapOperation,
  MapOperationResult,
  NativeSymbolLayer,
  SymbolLayer,
  transformPoint,
  WallLayer,
} from "./map-data";

export interface VertexRef {
  segmentId: number;
  pointIndex: number;
}

function mapSegments(
  walls: WallLayer[],
  fn: (
    segment: WallLayer["segments"][number],
  ) => WallLayer["segments"][number] | null,
): WallLayer[] {
  return walls.map((layer) => ({
    layerName: layer.layerName,
    segments: layer.segments.map(fn).filter((segment) => segment !== null),
  }));
}

export class AddWallOperation extends MapOperation {
  constructor(
    private layerName: string,
    private points: Point[],
    private closed: boolean,
  ) {
    super();
  }

  do(walls: WallLayer[], symbols: SymbolLayer[]): MapOperationResult {
    const segment = {
      id: nextWallId(),
      closed: this.closed,
      points: this.points.map((p) => ({ x: p.x, y: p.y })),
    };
    const exists = walls.some((l) => l.layerName === this.layerName);
    const newWalls = exists
      ? walls.map((layer) =>
          layer.layerName === this.layerName
            ? { ...layer, segments: [...layer.segments, segment] }
            : layer,
        )
      : [...walls, { layerName: this.layerName, segments: [segment] }];
    return { sourceWalls: newWalls, symbolsCad: symbols };
  }
}

/** Moves several vertices (e.g. coincident ends of connected walls) to one position. */
export class MoveVerticesOperation extends MapOperation {
  constructor(
    private targets: VertexRef[],
    private newPosition: Point,
  ) {
    super();
  }

  do(walls: WallLayer[], symbols: SymbolLayer[]): MapOperationResult {
    return {
      sourceWalls: mapSegments(walls, (segment) => {
        const indices = this.targets
          .filter((t) => t.segmentId === segment.id)
          .map((t) => t.pointIndex);
        if (indices.length === 0) {
          return segment;
        }
        return {
          ...segment,
          points: segment.points.map((p, idx) =>
            indices.includes(idx) ? { ...this.newPosition } : p,
          ),
        };
      }),
      symbolsCad: symbols,
    };
  }
}

export class TranslateWallOperation extends MapOperation {
  constructor(
    private segmentId: number,
    private delta: Point,
  ) {
    super();
  }

  do(walls: WallLayer[], symbols: SymbolLayer[]): MapOperationResult {
    return {
      sourceWalls: mapSegments(walls, (segment) =>
        segment.id !== this.segmentId
          ? segment
          : {
              ...segment,
              points: segment.points.map((p) => ({
                x: p.x + this.delta.x,
                y: p.y + this.delta.y,
              })),
            },
      ),
      symbolsCad: symbols,
    };
  }
}

/** Replaces points / closed flag of a wall and optionally moves it to another layer. */
export class UpdateWallOperation extends MapOperation {
  constructor(
    private segmentId: number,
    private update: { points?: Point[]; closed?: boolean; layerName?: string },
  ) {
    super();
  }

  do(walls: WallLayer[], symbols: SymbolLayer[]): MapOperationResult {
    let found: WallLayer["segments"][number] | null = null;
    let sourceLayer: string | null = null;
    for (const layer of walls) {
      for (const segment of layer.segments) {
        if (segment.id === this.segmentId) {
          found = segment;
          sourceLayer = layer.layerName;
        }
      }
    }
    if (!found || sourceLayer === null) {
      return { sourceWalls: walls, symbolsCad: symbols };
    }
    const updated = {
      id: found.id,
      closed: this.update.closed ?? found.closed,
      points: this.update.points ?? found.points,
    };
    const requestedLayer = this.update.layerName?.trim() ?? "";
    const targetLayer = requestedLayer === "" ? sourceLayer : requestedLayer;

    if (targetLayer === sourceLayer) {
      return {
        sourceWalls: mapSegments(walls, (s) =>
          s.id === this.segmentId ? updated : s,
        ),
        symbolsCad: symbols,
      };
    }

    const without = mapSegments(walls, (s) =>
      s.id === this.segmentId ? null : s,
    ).filter((l) => l.segments.length > 0 || l.layerName === targetLayer);
    return new AddWallOperation(targetLayer, updated.points, updated.closed).do(
      without,
      symbols,
    );
  }
}

export class DeleteWallOperation extends MapOperation {
  constructor(private segmentId: number) {
    super();
  }

  do(walls: WallLayer[], symbols: SymbolLayer[]): MapOperationResult {
    return {
      sourceWalls: mapSegments(walls, (s) =>
        s.id === this.segmentId ? null : s,
      ),
      symbolsCad: symbols,
    };
  }
}

/** Inserts a vertex so that it gets index `index` in the wall. */
export class InsertPointOperation extends MapOperation {
  constructor(
    private segmentId: number,
    private index: number,
    private point: Point,
  ) {
    super();
  }

  do(walls: WallLayer[], symbols: SymbolLayer[]): MapOperationResult {
    return {
      sourceWalls: mapSegments(walls, (s) => {
        if (s.id !== this.segmentId) {
          return s;
        }
        const points = [...s.points];
        points.splice(this.index, 0, { ...this.point });
        return { ...s, points };
      }),
      symbolsCad: symbols,
    };
  }
}

export class AddSymbolOperation extends MapOperation {
  constructor(
    private layerName: string,
    private position: Point,
    private rotation: number,
  ) {
    super();
  }

  do(walls: WallLayer[], symbols: SymbolLayer[]): MapOperationResult {
    const idx = symbols.findIndex(
      (l) =>
        l instanceof NativeSymbolLayer && l.getLayerName() === this.layerName,
    );
    if (idx === -1) {
      return {
        sourceWalls: walls,
        symbolsCad: [
          ...symbols,
          new NativeSymbolLayer(
            this.layerName,
            [[this.position, this.rotation]],
            [],
          ),
        ],
      };
    }
    const layer = symbols[idx] as NativeSymbolLayer;
    const newSymbols = [...symbols];
    newSymbols[idx] = layer.addInstance(this.position, this.rotation);
    return { sourceWalls: walls, symbolsCad: newSymbols };
  }
}

export class SetSymbolInstanceOperation extends MapOperation {
  constructor(
    private layerIndex: number,
    private instanceIndex: number,
    private position: Point,
    private rotation: number,
  ) {
    super();
  }

  do(walls: WallLayer[], symbols: SymbolLayer[]): MapOperationResult {
    return {
      sourceWalls: walls,
      symbolsCad: symbols.map((layer, idx) =>
        idx === this.layerIndex
          ? layer.setInstance(this.instanceIndex, this.position, this.rotation)
          : layer,
      ),
    };
  }
}

export class DeleteSymbolInstanceOperation extends MapOperation {
  constructor(
    private layerIndex: number,
    private instanceIndex: number,
  ) {
    super();
  }

  do(walls: WallLayer[], symbols: SymbolLayer[]): MapOperationResult {
    return {
      sourceWalls: walls,
      symbolsCad: symbols
        .map((layer, idx) =>
          idx === this.layerIndex
            ? layer.removeInstance(this.instanceIndex)
            : layer,
        )
        .filter((layer) => layer !== null),
    };
  }
}

export class SetBackgroundOperation extends MapOperation {
  constructor(private background: BackgroundLayer | null) {
    super();
  }

  do(walls: WallLayer[], symbols: SymbolLayer[]): MapOperationResult {
    return {
      sourceWalls: walls,
      symbolsCad: symbols,
      background: this.background,
    };
  }
}

/** Sets the scale of the final tactile map (mm per metre). */
export class SetScaleOperation extends MapOperation {
  constructor(private mmPerUnit: number) {
    super();
  }

  do(walls: WallLayer[], symbols: SymbolLayer[]): MapOperationResult {
    return {
      sourceWalls: walls,
      symbolsCad: symbols,
      mmPerUnit: this.mmPerUnit,
    };
  }
}

/**
 * Scales everything drawn (walls, symbol positions) and the background by
 * `factor` around `origin`, so that the drawing stays aligned with the
 * background. Used by scale calibration to fix a wrongly scaled map.
 * Symbol sizes are physical (mm) and therefore unaffected.
 */
export class ScaleMapOperation extends MapOperation {
  constructor(
    private origin: Point,
    private factor: number,
  ) {
    super();
  }

  do(
    walls: WallLayer[],
    symbols: SymbolLayer[],
    background: BackgroundLayer | null,
  ): MapOperationResult {
    const { x: ox, y: oy } = this.origin;
    const f = this.factor;
    const matrix = [
      [f, 0, ox - f * ox],
      [0, f, oy - f * oy],
      [0, 0, 1],
    ];
    return {
      sourceWalls: mapSegments(walls, (segment) => ({
        ...segment,
        points: segment.points.map((p) => transformPoint(p, matrix)),
      })),
      symbolsCad: symbols.map((layer) => layer.transformPoints(matrix)),
      background: background && {
        ...background,
        x: ox + (background.x - ox) * f,
        y: oy + (background.y - oy) * f,
        width: background.width * f,
        height: background.height * f,
      },
    };
  }
}
