export interface Point {
  x: number;
  y: number;
}

export interface Poly {
  points: Point[];
  closed: boolean;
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

function ccw(a: Point, b: Point, c: Point): boolean {
  return (c.y - a.y) * (b.x - a.x) > (b.y - a.y) * (c.x - a.x);
}

function intersect(a: Point, b: Point, c: Point, d: Point): boolean {
  return ccw(a, c, d) != ccw(b, c, d) && ccw(a, b, c) != ccw(a, b, d);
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

function filter_points_in_poly(points: Point[], poly: Poly): Point[] {
  const poly_segments = polyToLineString(poly);

  const res: Point[] = [];

  for (const p of points) {
    const cast_end_x = p.x;
    const cast_end_y = poly.points.reduce(
      (previous, current) => Math.max(previous, current.y),
      Number.NEGATIVE_INFINITY,
    );
    const castEnd = { x: cast_end_x, y: cast_end_y };
    const cast_cross = poly_segments.filter((v) =>
      intersect(p, castEnd, v[0], v[1]),
    );
    const is_odd = cast_cross.length % 2 == 1;
    if (is_odd) {
      res.push(p);
    }
  }

  return res;
}

function in_poly(p: Point, poly: Poly): boolean {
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
