import {PolyWithId} from "./geometry";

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
  layerName: string
  segments: PolyWithId[]
}

/**
 * Holds map data and provides methods for non destructive modification.
 */
export class MapDataManager {
  sourceWalls: WallLayer[];

  /** Used for efficient change detection by react between rerenders. */
  private static wallIdCounter = 0;
  private static nextWallId(): number {
    this.wallIdCounter += 1
    return this.wallIdCounter;
  }

  constructor(sourceWalls: WallLayer[]) {
    this.sourceWalls = sourceWalls;
  }

  static fromDxfApiJson(json) {
    const typedJson  = json as CadJson;
    const layers = Object.entries(typedJson.polylines) as [
      string,
      CadJsonPolyline[],
    ][];

    const sourceWalls: WallLayer[] = layers.map(([layer, polylines]) => {
      return {
        layerName: layer,
        segments: polylines.map((poly) => {
          return {
            id: this.nextWallId(),
            points: poly.vertices.map((v) => {return {x: v[0], y: v[1]}}),
            closed: poly.closed
          }}
        ),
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
        segment
      ]);
    });
  }

  getAvailableWallLayers(): string[] {
    return this.sourceWalls.map((wallLayer) => wallLayer.layerName);
  }
}