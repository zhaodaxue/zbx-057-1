import * as THREE from "three";

export type QuadrantId = 1 | 2 | 3 | 4;

export type InspectionMode = "pass" | "defect";

export interface FaceMeta {
  quadrant: QuadrantId;
  thickness: number;
}

export interface QuadrantMeshData {
  mesh: THREE.Mesh;
  faceMetas: FaceMeta[];
}

export interface BellMeshData {
  group: THREE.Group;
  quadrants: Map<QuadrantId, QuadrantMeshData>;
  mode: InspectionMode;
}

const THICKNESS_MIN_PASS = 8.1;
const THICKNESS_MIN_DEFECT = 5;
const THICKNESS_MAX = 18;

const BASE_COLOR = 0x8b7355;

function seededRandom(seed: number): number {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

function generateThickness(
  quadrant: QuadrantId,
  faceIndex: number,
  seedOffset: number,
  mode: InspectionMode
): number {
  const seed = quadrant * 10000 + faceIndex * 7 + seedOffset;
  const r1 = seededRandom(seed);
  const r2 = seededRandom(seed + 999);
  const noise = (r1 - 0.5) * 0.6 + (r2 - 0.5) * 0.4;

  if (mode === "defect") {
    if (quadrant === 2 && faceIndex % 5 === 0) {
      return 5.5 + seededRandom(seed + 100) * 2;
    }
    if (quadrant === 3 && faceIndex % 7 === 0) {
      return 6.5 + seededRandom(seed + 200) * 1.2;
    }
    if (quadrant === 1 && faceIndex % 11 === 0) {
      return 7.5 + seededRandom(seed + 300) * 0.8;
    }
    if (quadrant === 4 && faceIndex % 13 === 0) {
      return 7.2 + seededRandom(seed + 400) * 0.6;
    }
    return THICKNESS_MIN_DEFECT + (THICKNESS_MAX - THICKNESS_MIN_DEFECT) * (0.5 + noise);
  }

  const minThick = THICKNESS_MIN_PASS;
  return minThick + (THICKNESS_MAX - minThick) * (0.4 + noise * 0.6);
}

function createBellProfile(): THREE.Vector2[] {
  const profile: THREE.Vector2[] = [];
  const segmentsY = 24;
  const height = 4;

  for (let i = 0; i <= segmentsY; i++) {
    const t = i / segmentsY;
    const y = -height / 2 + t * height;
    let radius: number;
    if (t < 0.12) {
      radius = 0.35 + t * 2.5;
    } else if (t < 0.82) {
      const tt = (t - 0.12) / 0.7;
      radius = 0.65 + tt * 1.3 + Math.sin(tt * Math.PI * 0.8) * 0.2;
    } else {
      const tt = (t - 0.82) / 0.18;
      radius = 1.95 - tt * 0.5;
    }
    profile.push(new THREE.Vector2(radius, y));
  }
  return profile;
}

function createQuadrantGeometry(
  profile: THREE.Vector2[],
  quadrant: QuadrantId,
  segmentsX: number,
  mode: InspectionMode
): { geometry: THREE.BufferGeometry; faceMetas: FaceMeta[] } {
  const angleStart = ((quadrant - 1) * Math.PI) / 2;
  const angleEnd = quadrant * Math.PI / 2;

  const points: number[] = [];
  const uvs: number[] = [];

  for (let y = 0; y < profile.length; y++) {
    for (let x = 0; x <= segmentsX; x++) {
      const t = x / segmentsX;
      const angle = angleStart + t * (angleEnd - angleStart);
      const radius = profile[y].x;
      const px = Math.cos(angle) * radius;
      const pz = Math.sin(angle) * radius;
      const py = profile[y].y;

      points.push(px, py, pz);
      uvs.push(t, y / (profile.length - 1));
    }
  }

  const indices: number[] = [];
  const faceMetas: FaceMeta[] = [];
  const width = segmentsX + 1;
  const seedOffset = quadrant * 123 + 456;

  for (let y = 0; y < profile.length - 1; y++) {
    for (let x = 0; x < segmentsX; x++) {
      const a = y * width + x;
      const b = y * width + x + 1;
      const c = (y + 1) * width + x;
      const d = (y + 1) * width + x + 1;

      indices.push(a, c, b);
      faceMetas.push({
        quadrant,
        thickness: generateThickness(quadrant, faceMetas.length, seedOffset, mode),
      });

      indices.push(b, c, d);
      faceMetas.push({
        quadrant,
        thickness: generateThickness(quadrant, faceMetas.length, seedOffset, mode),
      });
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  return { geometry, faceMetas };
}

export function createBellMesh(mode: InspectionMode = "pass"): BellMeshData {
  const bellGroup = new THREE.Group();
  bellGroup.name = "bellGroup";

  const profile = createBellProfile();
  const segmentsX = 16;

  const quadrants = new Map<QuadrantId, QuadrantMeshData>();

  for (let q = 1; q <= 4; q++) {
    const qid = q as QuadrantId;
    const { geometry, faceMetas } = createQuadrantGeometry(profile, qid, segmentsX, mode);

    const material = new THREE.MeshStandardMaterial({
      color: BASE_COLOR,
      side: THREE.DoubleSide,
      roughness: 0.7,
      metalness: 0.2,
      transparent: false,
      opacity: 1,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `quadrant_${qid}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    quadrants.set(qid, { mesh, faceMetas });
    bellGroup.add(mesh);
  }

  const ringGeometry = new THREE.TorusGeometry(2.05, 0.07, 12, 80);
  const ringMaterial = new THREE.MeshStandardMaterial({
    color: 0x5a4535,
    roughness: 0.6,
    metalness: 0.4,
  });
  const ring = new THREE.Mesh(ringGeometry, ringMaterial);
  ring.position.y = -2 + 0.08;
  ring.rotation.x = Math.PI / 2;
  bellGroup.add(ring);

  const topGeometry = new THREE.CylinderGeometry(0.45, 0.52, 0.25, 32);
  const topMaterial = new THREE.MeshStandardMaterial({
    color: 0x5a4535,
    roughness: 0.6,
    metalness: 0.4,
  });
  const top = new THREE.Mesh(topGeometry, topMaterial);
  top.position.y = 2 + 0.12;
  bellGroup.add(top);

  return { group: bellGroup, quadrants, mode };
}

export function getQuadrantFaceCount(
  faceMetas: FaceMeta[],
  color: "red" | "yellow" | "green"
): number {
  let count = 0;
  for (const meta of faceMetas) {
    if (color === "red" && meta.thickness < 8) count++;
    else if (color === "yellow" && meta.thickness >= 8 && meta.thickness <= 12) count++;
    else if (color === "green" && meta.thickness > 12) count++;
  }
  return count;
}

export const QUADRANT_ROMAN: Record<QuadrantId, string> = {
  1: "Ⅰ",
  2: "Ⅱ",
  3: "Ⅲ",
  4: "Ⅳ",
};
