export interface Point {
    x: number,
    y: number,
}

export interface Poly {
    points: Point[],
    closed: boolean,
}

export interface PolyWithId extends Poly {
    id: number,
}