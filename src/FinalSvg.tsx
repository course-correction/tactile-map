import { cloneElement, useMemo } from "react";
import { MapDataManager } from "./map-data";
import * as d3 from "d3";

export function FinalSvg({
  mapDataManager,
}: {
  mapDataManager: MapDataManager;
}) {
  const unitMm = 19.0;
  // eslint-disable-next-line prefer-const
  let [minX, minY, width, height] = useMemo(() => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const wallLayer of mapDataManager.renderWalls()) {
      for (const segment of wallLayer.segments) {
        for (const point of segment.points) {
          minX = Math.min(minX, point.x);
          minY = Math.min(minY, point.y);
          maxX = Math.max(maxX, point.x);
          maxY = Math.max(maxY, point.y);
        }
      }
    }

    for (const symbolLayer of mapDataManager
      .renderSymbols()
      .filter((layer) => layer.getLayerName() == "Entry")) {
      for (const { pos: point } of symbolLayer.getPositions()) {
        minX = Math.min(minX, point.x - 6.0 / unitMm);
        minY = Math.min(minY, point.y - 6.0 / unitMm);
        maxX = Math.max(maxX, point.x + 6.0 / unitMm);
        maxY = Math.max(maxY, point.y + 6.0 / unitMm);
      }
    }
    return [minX, minY, maxX - minX, maxY - minY];
  }, [mapDataManager]);

  //height += 6.0 / unitMm; // extra space for entry arrow

  const wallThicknessMm = 1.5;
  const wallThicknessUnits = wallThicknessMm / unitMm;

  // add wall thickness to viewbox
  const extraThicknessUnits = wallThicknessUnits / 2;
  const viewBoxMinX = minX - extraThicknessUnits;
  const viewBoxMinY = minY - extraThicknessUnits;
  const viewBoxWidth = width + extraThicknessUnits * 2;
  const viewBoxHeight = height + extraThicknessUnits * 2;
  const physicalWidthMm = viewBoxWidth * unitMm;
  const physicalHeightMm = viewBoxHeight * unitMm;

  const offsetMmMargin = 3.0 + wallThicknessMm / 2;
  const offsetMmWall = wallThicknessMm / 2;
  const symbolOffsetMm = new Map<string, number>([
    ["WC", offsetMmMargin],
    ["Urinal", offsetMmMargin],
    ["Sink", -0.1],
    ["Entry", -2.5],
  ]);

  return (
    <svg
      viewBox={`${viewBoxMinX.toString()} ${viewBoxMinY.toString()} ${viewBoxWidth.toString()} ${viewBoxHeight.toString()} `}
      width={`${physicalWidthMm.toString()}mm`}
      height={`${physicalHeightMm.toString()}mm`}
    >
      <defs>
        {mapDataManager.renderSymbols().flatMap((symbolLayer) => {
          const [nodes, unitWidth, unitHeight] =
            symbolLayer.renderSvgDefEntry();
          return nodes.map((node) => {
            const width = (unitWidth / unitMm).toString();
            const height = (unitHeight / unitMm).toString();
            // eslint-disable-next-line @eslint-react/no-clone-element
            return cloneElement(node, { width, height }); // todo add context for scaling
          });
        })}
      </defs>
      <g fill="none">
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

            return (
              <path
                key={polyline.id}
                stroke="black"
                strokeWidth={wallThicknessUnits}
                strokeLinecap="round"
                strokeLinejoin="round"
                d={path.toString()}
              />
            );
          });
        })}
      </g>
      <g fill="none">
        {mapDataManager.renderSymbols().flatMap((symbolLayer) => {
          const offsetMmForLayer = symbolOffsetMm.get(
            symbolLayer.getLayerName(),
          );

          return symbolLayer.renderSymbols(unitMm, offsetMmForLayer);
        })}
      </g>
    </svg>
  );
}
