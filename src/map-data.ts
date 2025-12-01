import {
  centerlinesFromFaces,
  computeLineEndDiffs,
  findFacesFromPoly,
  Line,
  nextWallId,
  Point,
  Poly,
  polyIntersect,
  PolyWithId,
  snapCenterline,
  snapLineEndsToEdges,
} from "./geometry";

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
    // TODO: Check where shallow copies need to be replaced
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

class AddHelplineOperation extends MapOperation {
  private helpline: [Point, Point];

  constructor(helpline: [Point, Point]) {
    super();
    this.helpline = helpline;
  }

  do(sourceWalls: WallLayer[]): { sourceWalls: WallLayer[] } {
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

    return { sourceWalls };
  }
}

class AddCenterlineOperation extends MapOperation {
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

  do(sourceWalls: WallLayer[]): { sourceWalls: WallLayer[] } {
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

    return { sourceWalls };
  }
}

class SnapEndsOperation extends MapOperation {
  private update: { wallId: number; newPoints: Point[] }[];

  constructor(update: { wallId: number; newPoints: Point[] }[]) {
    super();
    this.update = update;
  }

  do(sourceWalls: WallLayer[]): { sourceWalls: WallLayer[] } {
    for (const layer of sourceWalls) {
      layer.segments = layer.segments.map((segment) => {
        const updateForSegment = this.update.find(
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

    return { sourceWalls };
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
    update: {
      wallId: number;
      newPoints: Point[];
    }[],
  ): MapDataManager {
    const op = new SnapEndsOperation(update);
    return this.applyOperation(op);
  }
}
