import { cloneElement, useMemo } from "react";
import { MapDataManager } from "./map-data";
import * as d3 from "d3";
const sinkIconUrl = new URL("./symbols/sink.svg", import.meta.url);
const urinalIconUrl = new URL("./symbols/urinal.svg", import.meta.url);
const wcIconUrl = new URL("./symbols/wc.svg", import.meta.url);

export function FinalSvg({
  mapDataManager,
}: {
  mapDataManager: MapDataManager;
}) {
  const [minX, minY, width, height] = useMemo(() => {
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
    return [minX, minY, maxX - minX, maxY - minY];
  }, [mapDataManager]);

  const unitMm = 20.0

  const physicalWidthMm = width * unitMm;
  const physicalHeightMm = height * unitMm;

  const wallThicknessMm = 1.5;
  const wallThicknessUnits = wallThicknessMm / unitMm;


  return (
    <svg
      viewBox={`${minX.toString()} ${minY.toString()} ${width.toString()} ${height.toString()} `}
      width={`${physicalWidthMm.toString()}mm`}
      height={`${physicalHeightMm.toString()}mm`}
    >
      <defs>
        {mapDataManager.renderSymbols().map((symbolLayer) => {
          const [node, unitWidth, unitHeight] = symbolLayer.renderSvgDefEntry();
          const width = (unitWidth / unitMm).toString();
          const height = (unitHeight / unitMm).toString();
          // eslint-disable-next-line @eslint-react/no-clone-element
          return cloneElement(node, { width, height}); // todo add context for scaling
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
                stroke="black" strokeWidth={wallThicknessUnits} strokeLinecap="round" strokeLinejoin="round"
                d={path.toString()}
              />
            );
          });
        })}
      </g>
      <g fill="none">
        {mapDataManager.renderSymbols().flatMap((symbolLayer) => {
          return symbolLayer.renderSymbols(unitMm);
        }
      )}
      </g>
    </svg>
  );
}
