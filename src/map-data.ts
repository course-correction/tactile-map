import { nextWallId, Poly, polyIntersect, PolyWithId } from "./geometry";

interface CadJsonBlock {
  rotation: number;
  location: [number, number, number];
}

interface CadJsonPolyline {
  vertices: [number, number, number][];
  closed: boolean;
}

interface CadJson {
  blocks: Map<string, CadJsonBlock[]>;
  polylines: Map<string, CadJsonPolyline[]>;
}

interface WallLayer {
  layerName: string;
  segments: PolyWithId[];
}

abstract class MapOperation {
  abstract do(sourceWalls: WallLayer[]): { sourceWalls: WallLayer[] };
  undo() {
    // Maybe we can just store the diff from the do operation and apply it here
    throw new Error("Method not implemented.");
  }
  redo() {
    // Only if we use the diff solution...
    throw new Error("Method not implemented.");
  }
}

class ClipOperation extends MapOperation {
  private clipPoly: Poly;

  constructor(clipPoly: Poly) {
    super();
    this.clipPoly = clipPoly;
  }

  do(sourceWalls: WallLayer[]): { sourceWalls: WallLayer[] } {
    return {
      sourceWalls: sourceWalls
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
        .filter((wall) => wall.segments.length > 0),
    };
  }
}

/**
 * Holds map data and provides methods for non destructive modification.
 */
export class MapDataManager {
  sourceWalls: WallLayer[];

  constructor(sourceWalls: WallLayer[]) {
    this.sourceWalls = sourceWalls;
  }

  static fromDxfApiJson(json) {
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

    return new MapDataManager(sourceWalls);
  }

  renderWalls(visibleLayers: string[]): [string, PolyWithId][] {
    return this.sourceWalls.flatMap((wallLayer) => {
      if (!visibleLayers.includes(wallLayer.layerName)) {
        return [];
      }
      return wallLayer.segments.map((segment): [string, PolyWithId] => [
        wallLayer.layerName,
        segment,
      ]);
    });
  }

  getAvailableWallLayers(): string[] {
    return this.sourceWalls.map((wallLayer) => wallLayer.layerName);
  }

  private applyOperation(mapOperation: MapOperation): MapDataManager {
    const res = mapOperation.do(this.sourceWalls);
    return new MapDataManager(res.sourceWalls);
  }

  applyClip(clipPoly: Poly): MapDataManager {
    const op = new ClipOperation(clipPoly);
    return this.applyOperation(op);
  }
}
