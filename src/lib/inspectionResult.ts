import type { QuadrantId, BellMeshData } from "./bellMesh";
import { countByCategory } from "./thicknessColorMap";
import type { CameraState } from "./cameraControls";

export interface QuadrantStats {
  red: number;
  yellow: number;
  green: number;
}

export interface InspectionExportData {
  camera: {
    azimuth: number;
    elevation: number;
    zoomRatio: number;
  };
  quadrants: Record<QuadrantId, QuadrantStats>;
  inspection: {
    passed: boolean;
    totalRedFaces: number;
    timestamp: string;
  };
}

export function getQuadrantStats(bellData: BellMeshData): Record<QuadrantId, QuadrantStats> {
  const stats = {} as Record<QuadrantId, QuadrantStats>;

  for (const [quadrantId, data] of bellData.quadrants) {
    stats[quadrantId] = countByCategory(data.faceMetas);
  }

  return stats;
}

export function isInspectionPassed(stats: Record<QuadrantId, QuadrantStats>): boolean {
  for (const quadrantId of [1, 2, 3, 4] as QuadrantId[]) {
    if (stats[quadrantId] && stats[quadrantId].red > 0) {
      return false;
    }
  }
  return true;
}

export function getTotalRedFaces(stats: Record<QuadrantId, QuadrantStats>): number {
  let total = 0;
  for (const quadrantId of [1, 2, 3, 4] as QuadrantId[]) {
    if (stats[quadrantId]) {
      total += stats[quadrantId].red;
    }
  }
  return total;
}

export function getRedQuadrants(
  stats: Record<QuadrantId, QuadrantStats>
): { quadrant: QuadrantId; redCount: number }[] {
  const result: { quadrant: QuadrantId; redCount: number }[] = [];
  for (const quadrantId of [1, 2, 3, 4] as QuadrantId[]) {
    if (stats[quadrantId] && stats[quadrantId].red > 0) {
      result.push({ quadrant: quadrantId, redCount: stats[quadrantId].red });
    }
  }
  return result;
}

export function buildExportData(
  cameraState: CameraState,
  zoomRatio: number,
  quadrantStats: Record<QuadrantId, QuadrantStats>
): InspectionExportData {
  const passed = isInspectionPassed(quadrantStats);

  return {
    camera: {
      azimuth: cameraState.azimuth,
      elevation: cameraState.elevation,
      zoomRatio,
    },
    quadrants: quadrantStats,
    inspection: {
      passed,
      totalRedFaces: getTotalRedFaces(quadrantStats),
      timestamp: new Date().toISOString(),
    },
  };
}

export function exportToJSON(data: InspectionExportData, filename = "inspection_result.json"): void {
  const jsonStr = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  URL.revokeObjectURL(url);
}
