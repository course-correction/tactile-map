import { cloneElement, useMemo } from "react";
import { MapDataManager, SYMBOL_OFFSET_MM } from "./map-data";
import * as d3 from "d3";

export function FinalSvg({
  mapDataManager,
}: {
  mapDataManager: MapDataManager;
}) {
  const unitMm = mapDataManager.mmPerUnit;
  const layout = useMemo(() => mapDataManager.finalLayout(), [mapDataManager]);
  if (!layout) {
    return <p className="p-4">Nothing to export yet: the map has no walls.</p>;
  }
  const [viewBoxMinX, viewBoxMinY, viewBoxWidth, viewBoxHeight] =
    layout.viewBox;
  const wallThicknessUnits = layout.wallThicknessUnits;
  const physicalWidthMm = layout.widthMm;
  const physicalHeightMm = layout.heightMm;

  const symbolOffsetMm = SYMBOL_OFFSET_MM;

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
