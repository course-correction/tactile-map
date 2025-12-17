import { Map2 } from "./map2";

export interface Point {
  x: number;
  y: number;
}

export interface Poly {
  points: Point[];
  closed: boolean;
}

export interface Line {
  p1: Point;
  p2: Point;
}

export interface PolyWithId extends Poly {
  id: number;
}

/** Used for efficient change detection by react between rerenders. */
let wallIdCounter = 0;
export function nextWallId(): number {
  wallIdCounter += 1;
  return wallIdCounter;
}

const eps = 1e-8;

function pointMul(p: Point, d: number): Point {
  return { x: p.x * d, y: p.y * d };
}

function pointAdd(p1: Point, p2: Point): Point {
  return { x: p1.x + p2.x, y: p1.y + p2.y };
}

function pointSub(p1: Point, p2: Point): Point {
  return { x: p1.x - p2.x, y: p1.y - p2.y };
}

function pointCross(p1: Point, p2: Point): number {
  // angle between p1 and p2 is positive if p1->p2 is CCW
  return p1.x * p2.y - p1.y * p2.x;
}

function pointCrossRel(pRef: Point, p1: Point, p2: Point): number {
  // (p1 - pRef) x (p2 - pRef)
  return pointCross(pointSub(p1, pRef), pointSub(p2, pRef));
}

function pointHalf(p: Point): number {
  // used for sorting points by angle around origin
  // 0: upper half-plane (y > 0 or y == 0 and x >= 0)
  // 1: lower half-plane (y < 0 or y == 0 and x < 0)
  return p.y < 0 || (p.y == 0 && p.x < 0) ? 1 : 0;
}

function pointDot(p1: Point, p2: Point): number {
  return p1.x * p2.x + p1.y * p2.y;
}

function pointDotRel(p: Point, p1: Point, p2: Point): number {
  // (p1 - p) . (p2 - p)
  // p between p1 and p2 => vectors have opposing angle => dot product < 0
  return pointDot(pointSub(p1, p), pointSub(p2, p));
}

// Not related to CCW — lexicographic comparison with tolerance (compare x then y).
function pointLt(p1: Point, p2: Point): boolean {
  if (Math.abs(p1.x - p2.x) < eps) {
    if (Math.abs(p1.y - p2.y) < eps) {
      return false;
    } else {
      return p1.y < p2.y;
    }
  } else {
    return p1.x < p2.x;
  }
}

function pointEq(p1: Point, p2: Point): boolean {
  return Math.abs(p1.x - p2.x) < eps && Math.abs(p1.y - p2.y) < eps;
}

function pointGte(p1: Point, p2: Point): boolean {
  return !pointLt(p1, p2);
}

export class PointSet {
  pointSet = new Map2<number, number, Point>();

  private getPointRepr(p: Point): [number, number] {
    return [Math.round(p.x * 1e9 + 1e-6), Math.round(p.y * 1e9 + 1e-6)];
  }

  constructor(data?: Iterable<Point>) {
    if (data) {
      for (const p of data) {
        this.set(p);
      }
    }
  }

  set(p: Point): void {
    const [a, b] = this.getPointRepr(p);
    this.pointSet.set(a, b, p);
  }

  delete(p: Point): boolean {
    const [a, b] = this.getPointRepr(p);
    return this.pointSet.delete(a, b);
  }

  [Symbol.iterator](): IterableIterator<Point> {
    return this.values();
  }

  values(): IterableIterator<Point> {
    return this.pointSet.values();
  }
}

export class PointSetId {
  pointSet = new Map2<number, number, [Point, number, number]>(); // rep1, rep2 -> [Point, segmentId, pointIndex]

  private getPointRepr(p: Point): [number, number] {
    return [Math.round(p.x * 1e9 + 1e-6), Math.round(p.y * 1e9 + 1e-6)];
  }

  constructor(
    data?: Iterable<{ point: Point; segmentId: number; pointIndex: number }>,
  ) {
    if (data) {
      for (const p of data) {
        this.set(p);
      }
    }
  }

  set(p: { point: Point; segmentId: number; pointIndex: number }): void {
    const [a, b] = this.getPointRepr(p.point);
    this.pointSet.set(a, b, [p.point, p.segmentId, p.pointIndex]);
  }

  delete(p: Point): boolean {
    const [a, b] = this.getPointRepr(p);
    return this.pointSet.delete(a, b);
  }

  [Symbol.iterator](): IterableIterator<{
    point: Point;
    segmentId: number;
    pointIndex: number;
  }> {
    return this.values();
  }

  *values(): IterableIterator<{
    point: Point;
    segmentId: number;
    pointIndex: number;
  }> {
    for (const v of this.pointSet.values()) {
      yield { point: v[0], segmentId: v[1], pointIndex: v[2] };
    }
  }
}

function lineGetOrth(l: Line): Point {
  return { x: l.p2.y - l.p1.y, y: l.p1.x - l.p2.x };
}

function lineHasPointLine(l: Line, p: Point): boolean {
  // |(l.p2 - l.p1) x (p - l.p1)| < eps
  // means p is on the infinite line defined by l.p1 and l.p2
  // say line = (1, 2) to (3, 4) => y = 2x + 0, point (2, 4) => 4 = 2*2 + 0 (school yay!)
  return Math.abs(pointCrossRel(l.p1, l.p2, p)) < eps;
}

function lineHasPointSeg(l: Line, p: Point): boolean {
  // colinear and within segment bounds
  // |(l.p2 - l.p1) x (p - l.p1)| < eps && (l.p1 - p) . (l.p2 - p) < eps
  return lineHasPointLine(l, p) && pointDotRel(p, l.p1, l.p2) < eps;
}

function polyToLineString(poly: Poly): [Point, Point][] {
  const res: [Point, Point][] = poly.points
    .slice(1)
    .map((p2, idx) => [poly.points[idx], p2]);

  if (poly.closed) {
    const first = poly.points[0];
    const last = poly.points.at(-1) ?? { x: 0, y: 0 }; // mute type checker
    res.push([last, first]);
  }

  return res;
}

function polyToPointString(poly: Poly): Point[] {
  const res = Array.from(poly.points);
  if (poly.closed) {
    res.push(res[0]);
  }

  return res;
}

function pointStringToPoly(pointString: Point[]): Poly {
  const first = pointString[0];
  const last = pointString.at(-1) ?? { x: 0, y: 0 }; // mute type checker

  if (first == last || (first.x == last.x && first.y == last.y)) {
    return {
      points: pointString.slice(0, -1),
      closed: true,
    };
  } else {
    return {
      points: pointString,
      closed: false,
    };
  }
}

export function filter_points_in_poly(points: Point[], poly: Poly): Point[] {
  const poly_segments = polyToLineString(poly);

  const res: Point[] = [];

  for (const p of points) {
    if (poly_segments.some((v) => lineHasPointSeg({ p1: v[0], p2: v[1] }, p))) {
      res.push(p);
      continue;
    }

    const cast_end_x = p.x;
    const cast_end_y = Math.max(
      poly.points.reduce(
        (previous, current) => Math.max(previous, current.y),
        Number.NEGATIVE_INFINITY,
      ),
      p.y,
    );
    const castEnd: Point = { x: cast_end_x, y: cast_end_y };
    const cast_cross = poly_segments.filter((v) => {
      const res = interSegSeg(
        { p1: p, p2: castEnd },
        { p1: v[0], p2: v[1] },
      ).length;

      return res == 1;
    });
    const is_odd = cast_cross.length % 2 == 1;
    if (is_odd) {
      res.push(p);
    }
  }

  return res;
}

export function in_poly(p: Point, poly: Poly): boolean {
  return filter_points_in_poly([p], poly).length > 0;
}

function line_intersection(line: [Point, Point], poly: Poly): Point[] {
  function det(a: [number, number], b: [number, number]): number {
    return a[0] * b[1] - a[1] * b[0];
  }
  const res: Point[] = [];

  const poly_segments = polyToLineString(poly);
  for (const s of poly_segments) {
    const xdiff: [number, number] = [line[0].x - line[1].x, s[0].x - s[1].x];
    const ydiff: [number, number] = [line[0].y - line[1].y, s[0].y - s[1].y];

    const div = det(xdiff, ydiff);
    if (div == 0) {
      continue;
    }

    const d: [number, number] = [
      det([line[0].x, line[0].y], [line[1].x, line[1].y]),
      det([s[0].x, s[0].y], [s[1].x, s[1].y]),
    ];
    const x = det(d, xdiff) / div;
    const y = det(d, ydiff) / div;
    res.push({ x: x, y: y });
  }

  return res;
}

function distance(a: Point, b: Point): number {
  return Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2));
}

function get_nearest_poly_intersect(
  line: [Point, Point],
  poly: Poly,
  near_first: boolean,
): Point {
  const intersections = line_intersection(line, poly);
  const v1: Point = near_first ? line[0] : line[1];

  const res_idx = intersections.reduce(
    (
      [previous_idx, previous_d]: [number, number],
      current_p: Point,
      current_idx,
    ): [number, number] => {
      const current_d = distance(v1, current_p);
      if (previous_d < current_d) {
        return [previous_idx, previous_d];
      } else {
        return [current_idx, current_d];
      }
    },
    [0, Number.POSITIVE_INFINITY],
  )[0];

  return intersections[res_idx];
}

export function polyIntersect(clip: Poly, polyList: Poly[]): Poly[] {
  // TODO: Somewhat wierd behaviour for lines crossing clip poly boundary
  const res: Point[][] = [];
  for (const w of polyList) {
    let linesInClip: Point[] = [];
    const i_in_poly: number[] = [];
    const pointString = polyToPointString(w);
    for (const [i, point] of pointString.entries()) {
      if (in_poly(point, clip)) {
        if (i > 0 && !i_in_poly.includes(i - 1)) {
          // previous node was not in clip, so we now crossed inside it
          // create a new wall point at the point where we crossed
          linesInClip.push(
            get_nearest_poly_intersect(
              [pointString[i - 1], point],
              clip,
              false,
            ),
          );
        }
        i_in_poly.push(i);
        linesInClip.push(point);
      } else if (i > 0 && i_in_poly.includes(i - 1)) {
        //previous node was in clip, so we now passed outside
        //create a new wall point at the point where we crossed
        linesInClip.push(
          get_nearest_poly_intersect([point, pointString[i - 1]], clip, true),
        );
        res.push(linesInClip);
        linesInClip = [];
      }
    }
    if (linesInClip.length > 0) {
      res.push(linesInClip);
    }
  }

  return res.map(pointStringToPoly);
}

export function snapCenterline(
  point: Point,
  centerlines: { centerline: Line; sourceEdges: Line[] }[],
  face: Poly,
): Point {
  if (!in_poly(point, face)) {
    return point;
  }

  // Check on which source edges the point lies
  const onCenterlines = centerlines.filter(({ sourceEdges }) => {
    return sourceEdges.some((edge) => lineHasPointSeg(edge, point));
  });

  // if on two centerlines, snap to their intersection
  if (onCenterlines.length == 2) {
    const inter = interSegSeg(
      onCenterlines[0].centerline,
      onCenterlines[1].centerline,
    );
    if (inter.length > 0) {
      return inter[0];
    }
  }

  const closestPoints: Point[] = [];
  for (const { centerline } of centerlines) {
    const p1 = centerline.p1;
    const p2 = centerline.p2;
    // Project point onto line segment p1-p2
    const ap = pointSub(point, p1);
    const ab = pointSub(p2, p1);
    const ab2 = pointDot(ab, ab);
    const ap_ab = pointDot(ap, ab);
    let t = ap_ab / ab2;
    t = Math.max(0, Math.min(1, t)); // clamp t to [0, 1] for segment
    const projection = pointAdd(p1, pointMul(ab, t));
    closestPoints.push(projection);
    //}
  }
  // Find the closest point among all projections
  let minDist = Number.POSITIVE_INFINITY;
  let closestPoint = point;
  for (const cp of closestPoints) {
    const dist = distance(point, cp);
    if (dist < minDist) {
      minDist = dist;
      closestPoint = cp;
    }
  }
  return closestPoint;
}

function interLineLine(l1: Line, l2: Line): Point[] {
  if (Math.abs(pointCross(lineGetOrth(l1), lineGetOrth(l2))) < eps) {
    if (lineHasPointLine(l1, l2.p1)) {
      return [l1.p1, l1.p2];
    } else return [];
  }
  const u = pointSub(l2.p2, l2.p1);
  const v = pointSub(l1.p2, l1.p1);

  const t1 = pointCross(u, pointSub(l2.p1, l1.p1)) / pointCross(u, v);
  return [pointAdd(l1.p1, pointMul(v, t1))];
}

/**
 * Intersection between two line segments.
 *
 * Returns the intersection as an array of 0, 1, or 2 Points:
 * - []: the segments do not intersect.
 * - [Point]: the segments intersect at a single point (including endpoint touching,
 *   or when one or both segments degenerate to a single point).
 * - [Point, Point]: the segments overlap over a non-zero-length colinear interval;
 *   the returned array contains the endpoints of the overlapping interval.
 *
 * Notes:
 * - Zero length segments (where p1 == p2) are treated as points. If both segments
 *   are the same point, that point is returned. If one is a point lying on the other
 *   segment, that point is returned.
 * - If the underlying infinite lines do not intersect (parallel and distinct),
 *   an empty array is returned.
 * - If the underlying infinite lines are colinear and the segments overlap,
 *   the intersection is the overlapping segment. The function returns its endpoints.
 *   If the overlapping portion reduces to a single point, a single-point array is returned.
 *
 * @remarks
 *.  May reorder (swap) the p1/p2 of the input Line objects
 *   to ensure a canonical ordering of endpoints when computing overlap. Callers
 *   should not assume the input Line objects remain unchanged after invocation.
 */
function interSegSeg(l1: Line, l2: Line): Point[] {
  // handle zero-length segment l1 (a point)
  if (pointEq(l1.p1, l1.p2)) {
    // both are points
    if (pointEq(l2.p1, l2.p2)) {
      // same single point -> intersection is that point
      if (pointEq(l1.p1, l2.p1)) {
        return [l1.p1];
      } else {
        // distinct points -> no intersection
        return [];
      }
    } else {
      // l1 is a point, check if it lies on l2 segment
      if (lineHasPointSeg(l2, l1.p1)) {
        return [l1.p1];
      } else return [];
    }
  }

  // handle zero-length segment l2 (a point)
  if (pointEq(l2.p1, l2.p2)) {
    // check if l2 point lies on l1 segment
    if (lineHasPointSeg(l1, l2.p1)) {
      return [l2.p1];
    } else {
      return [];
    }
  }

  // compute intersection of the underlying infinite lines
  const li = interLineLine(l1, l2);
  // no intersection of lines -> no segment intersection
  if (li.length == 0) {
    return li;
  }

  // colinear lines produce two points from interLineLine (overlap endpoints)
  if (li.length == 2) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const a = 0;
    // ensure l1 endpoints are in canonical order (p1 <= p2)
    if (pointGte(l1.p1, l1.p2)) {
      const tmp = l1.p1;
      l1.p1 = l1.p2;
      l1.p2 = tmp;
    }
    // ensure l2 endpoints are in canonical order (p1 <= p2)
    if (pointGte(l2.p1, l2.p2)) {
      const tmp = l2.p1;
      l2.p1 = l2.p2;
      l2.p2 = tmp;
    }
    const res: Point[] = [];
    // overlap start is the later of the two starts
    if (pointLt(l1.p1, l2.p1)) {
      res[0] = l2.p1;
    } else {
      res[0] = l1.p1;
    }
    // overlap end is the earlier of the two ends
    if (pointLt(l1.p2, l2.p2)) {
      res[1] = l1.p2;
    } else {
      res[1] = l2.p2;
    }
    // if overlap collapsed to a point, return single point
    if (pointEq(res[0], res[1])) {
      res.pop();
    }
    // if computed interval is invalid (end < start) -> no overlap
    if (res.length == 2 && pointLt(res[1], res[0])) {
      return [];
    } else {
      return res;
    }
  }

  // single intersection point from interLineLine
  const cand = li[0];
  // verify the intersection lies within both segments
  if (lineHasPointSeg(l1, cand) && lineHasPointSeg(l2, cand)) {
    return [cand];
  } else {
    // intersection of infinite lines falls outside one of the segments
    return [];
  }
}

export function findFacesFromPoly(polygons: Poly[]): Poly[] {
  const segments = polygons.flatMap(polyToLineString).map(([p1, p2]) => {
    return { p1, p2 };
  });
  const graph = build_graph(segments);
  const cleaned = removeDanglingEdges(graph);
  const faces = findFaces(cleaned.p, cleaned.adj);
  faces.forEach((v) => v.push(v[0]));
  const res = faces
    .map((pointIds: number[]) => pointIds.map((id) => cleaned.p[id]))
    .map(pointStringToPoly);

  return res;
}

function build_graph(segments: Line[]): { p: Point[]; adj: number[][] } {
  const p: Point[] = []; // list of unique points (by id)
  const pointId = new Map2<number, number, number>(); // map from rounded coord repr to point id / p index
  const adj: number[][] = [];

  function get_point_id(pt: Point): number {
    // create integer representation to avoid floating point key issues
    const repr: [number, number] = [
      Math.round(pt.x * 1e9 + 1e-6),
      Math.round(pt.y * 1e9 + 1e-6),
    ];

    if (!pointId.has(repr[0], repr[1])) {
      // reserve adjacency list for new point, map repr to new id
      adj.push([]);
      const id = pointId.size;
      pointId.set(repr[0], repr[1], id);
      p.push(pt);
      return id;
    } else {
      return pointId.get(repr[0], repr[1]) ?? -1; // return existing id
    }
  }

  for (let i = 0; i < segments.length; i++) {
    // collect all intersection points along this segment (endpoints + intersections)
    const curr: number[] = [
      get_point_id(segments[i].p1),
      get_point_id(segments[i].p2),
    ];
    for (let j = 0; j < segments.length; j++) {
      if (i == j) {
        continue; // skip same segment
      }
      const inter = interSegSeg(segments[i], segments[j]); // find intersections
      for (const pt of inter) {
        curr.push(get_point_id(pt)); // include intersection point id
      }
    }
    // sort the point ids along the segment by coordinates (first x then y)
    curr.sort((l, r) => {
      return pointLt(p[l], p[r]) ? -1 : pointEq(p[l], p[r]) ? 0 : 1;
    });
    const uniqueCurr = [...new Set(curr)]; // remove duplicate ids while preserving order

    // connect consecutive points along the segment to form edges
    for (let j = 0; j + 1 < uniqueCurr.length; j++) {
      const a = uniqueCurr[j],
        b = uniqueCurr[j + 1];
      adj[a].push(b); // add edge a->b
      adj[b].push(a); // add edge b->a (undirected)
    }
  }
  // Remove duplicate edges and sort adjacency lists numerically
  for (let i = 0; i < adj.length; i++) {
    adj[i] = Array.from(new Set(adj[i])).sort((a, b) => a - b);
  }

  return { p, adj }; // return vertices and adjacency
}

function removeDanglingEdges(graph: { p: Point[]; adj: number[][] }): {
  p: Point[];
  adj: number[][];
} {
  // Remove dangling edges (vertices with degree 1)
  const p = graph.p;
  const adj = graph.adj.map((arr) => arr.slice());
  const n = p.length;

  // Mark vertices to remove (degree <= 1) iteratively
  const removed = new Array<boolean>(n).fill(false);
  const deg = adj.map((nbrs) => nbrs.length);
  const queue: number[] = [];
  for (let i = 0; i < n; i++) {
    if (deg[i] <= 1) {
      queue.push(i);
    }
  }

  while (queue.length > 0) {
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const v = queue.shift()!;
    if (removed[v]) {
      continue;
    }
    if (deg[v] > 1) {
      continue;
    }

    removed[v] = true;
    for (const u of adj[v]) {
      if (removed[u]) {
        continue;
      }
      deg[u]--; // remove edge u-v
      if (deg[u] == 1) {
        queue.push(u);
      }
    }
  }

  // Rebuild compacted graph without removed vertices
  const idMap = new Array<number>(n).fill(-1);
  const newP: Point[] = [];
  for (let i = 0; i < n; i++) {
    if (!removed[i]) {
      idMap[i] = newP.length;
      newP.push(p[i]);
    }
  }

  const newAdj: number[][] = [];
  for (let i = 0; i < n; i++) {
    if (!removed[i]) {
      const neigh = adj[i].filter((j) => !removed[j]).map((j) => idMap[j]);
      // ensure unique & sorted adjacency
      newAdj.push(Array.from(new Set(neigh)).sort((a, b) => a - b));
    }
  }

  return { p: newP, adj: newAdj };
}

function findFaces(vertices: Point[], adj: number[][]): number[][] {
  // https://www.math.uni-hamburg.de/home/diestel/books/graph.theory/preview/Ch4.pdf
  const n = vertices.length;
  const used: boolean[][] = adj.map(
    (a: number[]) => Array<boolean>(a.length).fill(false), // true if edge has been used in a face
  );

  // Sort adjacency lists counterclockwise around each vertex
  // Precompute CCW order of edges around each vertex for next section
  for (let i = 0; i < n; i++) {
    adj[i].sort((l, r) => {
      const pl = pointSub(vertices[l], vertices[i]); // Vector from vertex[i] to vertex[l]
      const pr = pointSub(vertices[r], vertices[i]); // Vector from vertex[i] to vertex[r]
      const h1 = pointHalf(pl); // Determine half-plane for vector pl
      const h2 = pointHalf(pr); // Determine half-plane for vector pr
      if (h1 != h2) {
        return h1 - h2; // Sort by half-plane
      }
      return pointCross(pl, pr) > 0 ? -1 : 1; // Sort by cross product for counterclockwise order
    });
  }

  const faces: number[][] = []; // found faces, vertex indices

  // CCW traversal to find faces
  for (let i = 0; i < n; i++) {
    for (let edgeId = 0; edgeId < adj[i].length; edgeId++) {
      if (used[i][edgeId]) {
        continue;
      }

      const face: number[] = [];
      let v = i; // Start vertex
      let e = edgeId; // Start edge

      // Traverse the edges to form a face
      while (!used[v][e]) {
        used[v][e] = true;
        face.push(v); // Add the vertex to the face

        // We sorted by CCW order earlier, but we need to shift depending on incoming edge
        const u = adj[v][e]; // Get the next vertex
        const uAdj = adj[u]; // Get the adjacency list of the next vertex
        let e1 = uAdj.findIndex((w) => w == v); // Find the edge in u that points back to v
        e1 = (e1 + 1) % uAdj.length; // Move to the next edge (wrap around)

        v = u;
        e = e1;
      }

      face.reverse(); // Reverse the face to maintain the correct order

      // Compute signed area to determine orientation
      const p1 = vertices[face[0]]; // First vertex of the face
      let sum = 0; // Variable to accumulate the signed area
      for (let j = 0; j < face.length; j++) {
        const p2 = vertices[face[j]]; // Current vertex
        const p3 = vertices[face[(j + 1) % face.length]]; // Next vertex (wrap around)
        const v1 = pointSub(p2, p1); // Vector from p1 to p2
        const v2 = pointSub(p3, p2); // Vector from p2 to p3
        sum += pointCross(v1, v2); // Accumulate the cross product for signed area
      }

      // Determine the orientation of the face based on the signed area
      if (sum <= 0) {
        faces.unshift(face); // Add face to the front if clockwise or collinear
      } else {
        faces.push(face); // Add face to the back if counterclockwise
      }
    }
  }

  return faces; // Return the array of faces
}

export function centerlinesFromFaces(
  faces: Poly[],
): { centerline: Line; sourceEdges: Line[] }[][] {
  const res = faces.map(centerlinesFromFace);

  return res;
}

function centerlinesFromFace(
  face: Poly,
): { centerline: Line; sourceEdges: Line[] }[] {
  // Input is a closed polygon representing a face of a wall.
  // A wall might be a simple rectangle.
  // It might also contain a T-junction or similar.
  // But an edge is allways parallel to another edge in the face (Except for junction breaks).
  // The centerline has the same distance to both parallel edges.

  if (!face.closed || face.points.length < 2) return [];

  // Build edge list
  const edges = polyToLineString(face).map(([p1, p2]) => {
    return { p1, p2 };
  });
  // determine traverse direction (CW or CCW)
  let area = 0;
  for (const { p1, p2 } of edges) {
    area += p1.x * p2.y - p2.x * p1.y;
  }
  const isCW = area < 0;

  const distanceOppositeEdges: number[] = [];

  // For each edge, find the opposite parallel edge and measure distance
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    let minDist = Number.POSITIVE_INFINITY;
    for (let j = 0; j < edges.length; j++) {
      if (i == j) continue;
      const otherEdge = edges[j];

      const v1 = pointSub(edge.p2, edge.p1);
      const v2 = pointSub(otherEdge.p2, otherEdge.p1);
      const cross = Math.abs(pointCross(v1, v2));
      if (cross < eps) {
        // parallel
        // measure distance between edge and otherEdge
        const dist = Math.abs(
          pointCrossRel(edge.p1, otherEdge.p1, otherEdge.p2) /
            Math.sqrt(pointDot(v2, v2)),
        );
        if (dist < eps) {
          // overlapping edges, skip
          continue;
        }
        if (dist < minDist) {
          minDist = dist;
        }
      }
    }
    distanceOppositeEdges.push(minDist);
  }

  // For each edge, compute centerline offset towards inside of face
  const centerlineEdges: [Line, Line][] = [];
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    const v = pointSub(edge.p2, edge.p1);
    const len = Math.sqrt(pointDot(v, v));
    const offsetDir = isCW
      ? { x: v.y / len, y: -v.x / len }
      : { x: -v.y / len, y: v.x / len };
    const offsetDist = distanceOppositeEdges[i] / 2;
    const offset = pointMul(offsetDir, offsetDist);
    const cEdge: Line = {
      p1: pointAdd(edge.p1, offset),
      p2: pointAdd(edge.p2, offset),
    };
    centerlineEdges.push([cEdge, edge]);
  }

  // group by overlap and keep longest centerline segment in each group
  const grouped: boolean[] = centerlineEdges.map(() => false);
  const reducedCenterlines: [Line, Line[]][] = [];
  for (let i = 0; i < centerlineEdges.length; i++) {
    if (grouped[i]) continue;
    const group: [Line, Line][] = [centerlineEdges[i]];
    grouped[i] = true;
    for (let j = i + 1; j < centerlineEdges.length; j++) {
      if (grouped[j]) continue;
      const inter = interSegSeg(centerlineEdges[i][0], centerlineEdges[j][0]);
      if (inter.length > 0) {
        group.push(centerlineEdges[j]);
        grouped[j] = true;
      }
    }
    // find longest line in group
    let longestLine = group[0][0];
    let longestLen = distance(longestLine.p1, longestLine.p2);
    for (const [cLine] of group) {
      const len = distance(cLine.p1, cLine.p2);
      if (len > longestLen) {
        longestLen = len;
        longestLine = cLine;
      }
    }
    reducedCenterlines.push([longestLine, group.map((v) => v[1])]);
  }

  // extend lines twoards other edges if needed
  for (let i = 0; i < reducedCenterlines.length; i++) {
    // extend line at both ends by adding self and subtracting self direction vector and checking intersection with other edges
    const cLine = reducedCenterlines[i][0];
    const dir = pointSub(cLine.p2, cLine.p1);

    // extend p1 backwards
    const extendedP1: Line = {
      p1: pointSub(cLine.p1, dir),
      p2: cLine.p1,
    };
    let nearestP1: Point | null = null;
    let nearestDistP1 = Number.POSITIVE_INFINITY;
    for (let j = 0; j < reducedCenterlines.length; j++) {
      if (i == j) {
        continue;
      }
      const edge = reducedCenterlines[j][0];
      const inter = interSegSeg(extendedP1, edge);
      if (inter.length > 0) {
        const dist = distance(cLine.p1, inter[0]);
        if (dist < nearestDistP1) {
          nearestDistP1 = dist;
          nearestP1 = inter[0];
        }
      }
    }
    if (nearestP1) {
      reducedCenterlines[i][0].p1 = nearestP1;
    }

    // extend p2 forwards
    const extendedP2: Line = {
      p1: cLine.p2,
      p2: pointAdd(cLine.p2, dir),
    };
    let nearestP2: Point | null = null;
    let nearestDistP2 = Number.POSITIVE_INFINITY;
    for (let j = 0; j < reducedCenterlines.length; j++) {
      if (i == j) {
        continue;
      }
      const edge = reducedCenterlines[j][0];
      const inter = interSegSeg(extendedP2, edge);
      if (inter.length > 0) {
        const dist = distance(cLine.p2, inter[0]);
        if (dist < nearestDistP2) {
          nearestDistP2 = dist;
          nearestP2 = inter[0];
        }
      }
    }
    if (nearestP2) {
      reducedCenterlines[i][0].p2 = nearestP2;
    }
  }

  return reducedCenterlines.map(([centerline, sourceEdges]) => {
    return { centerline, sourceEdges };
  });
}

export function snapLineEndsToEdges(
  lines: Poly[],
  distanceThreshold: number,
): (Poly | null)[] {
  const res: (Poly | null)[] = [];
  for (const line of lines) {
    if (line.points.length < 2 || line.closed) {
      res.push(null);
      continue;
    }

    // Helper to snap one end of a polyline to the closest non-colinear edge
    const trySnapEnd = (
      endIndex: number,
      allLines: Poly[],
      self: Poly,
      threshold: number,
    ): Point | null => {
      const pts = self.points;
      const n = pts.length;
      const neighborIndex = endIndex == 0 ? 1 : n - 2;
      const end = pts[endIndex];
      const neighbor = pts[neighborIndex];

      // Direction along the last segment towards the end
      const seg = pointSub(end, neighbor);
      const segLen = Math.sqrt(pointDot(seg, seg));
      if (segLen < eps) {
        return null; // point end, cannot determine direction
      }
      const dir = pointMul(seg, 1 / segLen); // unit direction from neighbor -> end

      const currentLine: Line = { p1: neighbor, p2: end };

      let bestPoint: Point | null = null;
      let bestMove = Number.POSITIVE_INFINITY;

      for (const other of allLines) {
        if (other === self) continue;

        const otherSegs = polyToLineString(other).map(([p1, p2]) => ({
          p1,
          p2,
        }));
        for (const s of otherSegs) {
          // Skip colinear edges
          const sDir = pointSub(s.p2, s.p1);
          if (Math.abs(pointCross(seg, sDir)) < eps) continue;

          // Intersect infinite line of current end segment with the infinite line of candidate edge
          const li = interLineLine(currentLine, s);
          if (li.length !== 1) continue; // parallel or colinear -> skip
          const ip = li[0];

          // Intersection must lie on the candidate segment
          if (!lineHasPointSeg(s, ip)) continue;

          const moveDist = distance(end, ip);
          if (moveDist <= threshold + eps && moveDist < bestMove) {
            bestMove = moveDist;
            bestPoint = ip;
          }
        }
      }

      return bestPoint;
    };

    const n = line.points.length;
    const newStart = trySnapEnd(0, lines, line, distanceThreshold);
    const newEnd = trySnapEnd(n - 1, lines, line, distanceThreshold);

    const startChanged =
      newStart != null && distance(newStart, line.points[0]) > eps;
    const endChanged =
      newEnd != null && distance(newEnd, line.points[n - 1]) > eps;

    if (!startChanged && !endChanged) {
      res.push(null);
      continue;
    }

    const newPoints = line.points.slice();
    if (startChanged) {
      newPoints[0] = newStart;
    }
    if (endChanged) {
      newPoints[n - 1] = newEnd;
    }

    res.push({ points: newPoints, closed: line.closed });
  }

  return res;
}

export function snapPointToEdges(
  point: Point,
  walls: Poly[],
  distanceThreshold: number,
): Point | null {
  const res: Point[] = [];
  for (const poly of walls) {
    if (poly.points.length < 2 || poly.closed) {
      continue;
    }

    // get nearest point on each edge
    const segments = polyToLineString(poly).map(([p1, p2]) => {
      return { p1, p2 };
    });
    for (const seg of segments) {
      const v = pointSub(seg.p2, seg.p1);
      const len2 = pointDot(v, v);
      if (len2 < eps) {
        continue; // degenerate segment
      }
      const ap = pointSub(point, seg.p1);
      const t = pointDot(ap, v) / len2;
      let proj: Point;
      if (t < 0) {
        proj = seg.p1;
      } else if (t > 1) {
        proj = seg.p2;
      } else {
        proj = pointAdd(seg.p1, pointMul(v, t));
      }
      const dist = distance(point, proj);
      if (dist <= distanceThreshold + eps) {
        res.push(proj);
      }
    }
  }
  if (res.length == 0) {
    return null;
  }
  return res[0];
}

export function computeLineEndDiffs(
  toConsider: Poly[],
  snapped: (Poly | null)[],
): [Line[], Line[]] {
  const subtracted: Line[] = [];
  const added: Line[] = [];

  // For each line that was snapped, compute for start and and each if subtracted or added line segment
  // check if modified segment is logner than original for added segment or shorter for subtracted segment
  for (let i = 0; i < toConsider.length; i++) {
    const original = toConsider[i];
    const modified = snapped[i];
    if (modified == null) {
      continue;
    }

    const n = original.points.length;

    // check start
    const origStartSeg: Line = {
      p1: original.points[0],
      p2: original.points[1],
    };
    const modStartSeg: Line = {
      p1: modified.points[0],
      p2: modified.points[1],
    };
    const origStartLen = distance(origStartSeg.p1, origStartSeg.p2);
    const modStartLen = distance(modStartSeg.p1, modStartSeg.p2);
    const diffStartLine = { p1: origStartSeg.p1, p2: modStartSeg.p1 };
    if (modStartLen < origStartLen - eps) {
      subtracted.push(diffStartLine);
    } else if (modStartLen > origStartLen + eps) {
      added.push(diffStartLine);
    }

    // check end
    const origEndSeg: Line = {
      p1: original.points[n - 2],
      p2: original.points[n - 1],
    };
    const modEndSeg: Line = {
      p1: modified.points[n - 2],
      p2: modified.points[n - 1],
    };
    const origEndLen = distance(origEndSeg.p1, origEndSeg.p2);
    const modEndLen = distance(modEndSeg.p1, modEndSeg.p2);
    const diffEndLine = { p1: origEndSeg.p2, p2: modEndSeg.p2 };
    if (modEndLen < origEndLen - eps) {
      subtracted.push(diffEndLine);
    } else if (modEndLen > origEndLen + eps) {
      added.push(diffEndLine);
    }
  }

  return [subtracted, added];
}