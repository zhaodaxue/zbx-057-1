import * as THREE from "three";
import type { FaceMeta } from "./bellMesh";

export type ThicknessColorCategory = "red" | "yellow" | "green";

export interface ColorThresholds {
  redMax: number;
  yellowMax: number;
}

export const DEFAULT_THRESHOLDS: ColorThresholds = {
  redMax: 8,
  yellowMax: 12,
};

export const COLOR_MAP: Record<ThicknessColorCategory, number> = {
  red: 0xff4444,
  yellow: 0xffcc00,
  green: 0x44cc44,
};

export const COLOR_HEX: Record<ThicknessColorCategory, string> = {
  red: "#ff4444",
  yellow: "#ffcc00",
  green: "#44cc44",
};

export function getThicknessCategory(
  thickness: number,
  thresholds: ColorThresholds = DEFAULT_THRESHOLDS
): ThicknessColorCategory {
  if (thickness < thresholds.redMax) return "red";
  if (thickness <= thresholds.yellowMax) return "yellow";
  return "green";
}

export function getThicknessColor(
  thickness: number,
  thresholds: ColorThresholds = DEFAULT_THRESHOLDS
): number {
  const category = getThicknessCategory(thickness, thresholds);
  return COLOR_MAP[category];
}

export function countByCategory(
  faceMetas: FaceMeta[],
  thresholds: ColorThresholds = DEFAULT_THRESHOLDS
): Record<ThicknessColorCategory, number> {
  const counts: Record<ThicknessColorCategory, number> = {
    red: 0,
    yellow: 0,
    green: 0,
  };

  for (const meta of faceMetas) {
    const category = getThicknessCategory(meta.thickness, thresholds);
    counts[category]++;
  }

  return counts;
}

export function applyThicknessColorsToGeometry(
  geometry: THREE.BufferGeometry,
  faceMetas: FaceMeta[],
  thresholds: ColorThresholds = DEFAULT_THRESHOLDS
): void {
  const colors = new Float32Array(geometry.attributes.position.count * 3);
  const index = geometry.index;

  if (index) {
    for (let i = 0; i < index.count; i += 3) {
      const faceIndex = Math.floor(i / 3);
      const meta = faceMetas[faceIndex];
      if (!meta) continue;

      const color = new THREE.Color(getThicknessColor(meta.thickness, thresholds));

      for (let j = 0; j < 3; j++) {
        const vertexIndex = index.getX(i + j);
        const vi = vertexIndex * 3;
        colors[vi] = color.r;
        colors[vi + 1] = color.g;
        colors[vi + 2] = color.b;
      }
    }
  }

  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}

export function applySolidColorToGeometry(
  geometry: THREE.BufferGeometry,
  color: number
): void {
  const threeColor = new THREE.Color(color);
  const colors = new Float32Array(geometry.attributes.position.count * 3);

  for (let i = 0; i < geometry.attributes.position.count; i++) {
    const vi = i * 3;
    colors[vi] = threeColor.r;
    colors[vi + 1] = threeColor.g;
    colors[vi + 2] = threeColor.b;
  }

  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}

export const BASE_BELL_COLOR = 0x8b7355;
