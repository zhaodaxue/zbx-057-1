import * as THREE from "three";
import { type QuadrantId, type BellMeshData, type FaceMeta } from "./bellMesh";
import {
  applyThicknessColorsToGeometry,
  getThicknessCategory,
  COLOR_MAP,
  type ThicknessColorCategory,
} from "./thicknessColorMap";

export interface FacePickResult {
  id: string;
  quadrant: QuadrantId;
  faceIndex: number;
  thickness: number;
  category: ThicknessColorCategory;
}

type CategoryFilter = ThicknessColorCategory | null;

export class QuadrantPicker {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;
  private bellData: BellMeshData;

  private raycaster: THREE.Raycaster;
  private mouse: THREE.Vector2;

  private selectedQuadrant: QuadrantId | null = null;
  private highlightMeshes: Map<QuadrantId, THREE.Mesh> = new Map();

  private categoryFilter: CategoryFilter = null;
  private filterOverlayMeshes: Map<QuadrantId, THREE.Mesh> = new Map();
  private filterFadeMeshes: Map<QuadrantId, THREE.Mesh> = new Map();

  private pickHighlights: Map<string, THREE.LineSegments> = new Map();

  private onQuadrantSelect?: (quadrant: QuadrantId | null) => void;
  private onFacePick?: (result: FacePickResult) => void;
  private onPickNoQuadrant?: () => void;

  private clickDownPos: { x: number; y: number } | null = null;
  private readonly DRAG_THRESHOLD = 4;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    bellData: BellMeshData
  ) {
    this.scene = scene;
    this.camera = camera;
    this.domElement = domElement;
    this.bellData = bellData;

    this.raycaster = new THREE.Raycaster();
    this.raycaster.params.Line = { threshold: 0.1 };
    this.mouse = new THREE.Vector2();

    this.createHighlightMeshes();
    this.bindEvents();
  }

  setCallbacks(callbacks: {
    onQuadrantSelect?: (quadrant: QuadrantId | null) => void;
    onFacePick?: (result: FacePickResult) => void;
    onPickNoQuadrant?: () => void;
  }): void {
    this.onQuadrantSelect = callbacks.onQuadrantSelect;
    this.onFacePick = callbacks.onFacePick;
    this.onPickNoQuadrant = callbacks.onPickNoQuadrant;
  }

  getSelectedQuadrant(): QuadrantId | null {
    return this.selectedQuadrant;
  }

  getCategoryFilter(): CategoryFilter {
    return this.categoryFilter;
  }

  selectQuadrant(quadrant: QuadrantId | null): void {
    if (this.selectedQuadrant !== null) {
      this.hideHighlight(this.selectedQuadrant);
    }

    this.selectedQuadrant = quadrant;

    if (quadrant !== null) {
      this.showHighlight(quadrant);
    }

    this.clearCategoryFilter();
    this.clearAllPickHighlights();

    if (this.onQuadrantSelect) {
      this.onQuadrantSelect(quadrant);
    }
  }

  setCategoryFilter(quadrant: QuadrantId, category: ThicknessColorCategory | null): void {
    this.clearCategoryFilter();

    if (category === null) {
      this.categoryFilter = null;
      this.restoreBaseMaterialOpacity();
      return;
    }

    this.categoryFilter = category;

    if (this.selectedQuadrant !== quadrant) {
      if (this.selectedQuadrant !== null) {
        this.hideHighlight(this.selectedQuadrant);
      }
      this.selectedQuadrant = quadrant;
      this.showHighlight(quadrant);
      if (this.onQuadrantSelect) {
        this.onQuadrantSelect(quadrant);
      }
    }

    this.applyCategoryFilterVisual(quadrant, category);
  }

  clearAllPickHighlights(): void {
    for (const [, edge] of this.pickHighlights) {
      edge.geometry.dispose();
      (edge.material as THREE.Material).dispose();
      this.scene.remove(edge);
    }
    this.pickHighlights.clear();
  }

  removePickHighlight(id: string): void {
    const edge = this.pickHighlights.get(id);
    if (edge) {
      edge.geometry.dispose();
      (edge.material as THREE.Material).dispose();
      this.scene.remove(edge);
      this.pickHighlights.delete(id);
    }
  }

  showPickHighlight(pick: FacePickResult): void {
    if (this.pickHighlights.has(pick.id)) return;

    const qData = this.bellData.quadrants.get(pick.quadrant);
    if (!qData) return;

    const geometry = qData.mesh.geometry;
    const index = geometry.index;
    if (!index) return;

    const positions = geometry.attributes.position;
    const startIdx = pick.faceIndex * 3;

    const i0 = index.getX(startIdx);
    const i1 = index.getX(startIdx + 1);
    const i2 = index.getX(startIdx + 2);

    const verts = new Float32Array(9);
    for (let j = 0; j < 3; j++) {
      verts[j * 3] = positions.getX([i0, i1, i2][j]);
      verts[j * 3 + 1] = positions.getY([i0, i1, i2][j]);
      verts[j * 3 + 2] = positions.getZ([i0, i1, i2][j]);
    }

    const triGeo = new THREE.BufferGeometry();
    triGeo.setAttribute("position", new THREE.BufferAttribute(verts, 3));

    const edgeGeo = new THREE.EdgesGeometry(triGeo, 0);
    const edgeColor = COLOR_MAP[pick.category];
    const edgeMat = new THREE.LineBasicMaterial({
      color: edgeColor,
      linewidth: 2,
      transparent: true,
      opacity: 1,
      depthTest: false,
    });
    const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
    edgeLines.name = `pickEdge_${pick.id}`;
    edgeLines.position.copy(qData.mesh.position);
    edgeLines.rotation.copy(qData.mesh.rotation);
    edgeLines.scale.copy(qData.mesh.scale);
    edgeLines.renderOrder = 999;

    this.scene.add(edgeLines);
    this.pickHighlights.set(pick.id, edgeLines);
  }

  resetForNewScene(): void {
    this.selectedQuadrant = null;
    this.categoryFilter = null;
    this.clearAllPickHighlights();
    this.clearCategoryFilter();

    for (const [, mesh] of this.highlightMeshes) {
      mesh.visible = false;
    }
    this.restoreBaseMaterialOpacity();
  }

  private createHighlightMeshes(): void {
    for (const [quadrantId, quadrantData] of this.bellData.quadrants) {
      const highlightGeo = quadrantData.mesh.geometry.clone();
      applyThicknessColorsToGeometry(highlightGeo, quadrantData.faceMetas);

      const highlightMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });

      const highlightMesh = new THREE.Mesh(highlightGeo, highlightMat);
      highlightMesh.name = `highlight_${quadrantId}`;
      highlightMesh.visible = false;
      highlightMesh.position.copy(quadrantData.mesh.position);
      highlightMesh.rotation.copy(quadrantData.mesh.rotation);
      highlightMesh.scale.copy(quadrantData.mesh.scale);

      this.highlightMeshes.set(quadrantId, highlightMesh);
      this.scene.add(highlightMesh);
    }
  }

  private showHighlight(quadrant: QuadrantId): void {
    const mesh = this.highlightMeshes.get(quadrant);
    if (mesh) {
      mesh.visible = true;
    }
  }

  private hideHighlight(quadrant: QuadrantId): void {
    const mesh = this.highlightMeshes.get(quadrant);
    if (mesh) {
      mesh.visible = false;
    }
  }

  private applyCategoryFilterVisual(
    quadrant: QuadrantId,
    category: ThicknessColorCategory
  ): void {
    const qData = this.bellData.quadrants.get(quadrant);
    if (!qData) return;

    const faceMetas = qData.faceMetas;
    const geometry = qData.mesh.geometry;
    const index = geometry.index;
    if (!index) return;

    const positions = geometry.attributes.position;
    const colorVertices: number[] = [];
    const fadeVertices: number[] = [];
    const colorIndices: number[] = [];
    const fadeIndices: number[] = [];
    const vertexMap = new Map<string, number>();
    const fadeVertexMap = new Map<string, number>();

    const addVertex = (verts: number[], map: Map<string, number>, globalIdx: number): number => {
      const key = String(globalIdx);
      let localIdx = map.get(key);
      if (localIdx === undefined) {
        localIdx = verts.length / 3;
        verts.push(
          positions.getX(globalIdx),
          positions.getY(globalIdx),
          positions.getZ(globalIdx)
        );
        map.set(key, localIdx);
      }
      return localIdx;
    };

    for (let i = 0; i < faceMetas.length; i++) {
      const meta = faceMetas[i];
      const startIdx = i * 3;
      const vi0 = index.getX(startIdx);
      const vi1 = index.getX(startIdx + 1);
      const vi2 = index.getX(startIdx + 2);

      if (meta.quadrant !== quadrant) continue;

      const cat = getThicknessCategory(meta.thickness);

      if (cat === category) {
        const l0 = addVertex(colorVertices, vertexMap, vi0);
        const l1 = addVertex(colorVertices, vertexMap, vi1);
        const l2 = addVertex(colorVertices, vertexMap, vi2);
        colorIndices.push(l0, l1, l2);
      } else {
        const l0 = addVertex(fadeVertices, fadeVertexMap, vi0);
        const l1 = addVertex(fadeVertices, fadeVertexMap, vi1);
        const l2 = addVertex(fadeVertices, fadeVertexMap, vi2);
        fadeIndices.push(l0, l1, l2);
      }
    }

    this.disposeFilterMeshes();

    if (colorVertices.length > 0) {
      const colorGeo = new THREE.BufferGeometry();
      colorGeo.setAttribute("position", new THREE.Float32BufferAttribute(colorVertices, 3));
      colorGeo.setIndex(colorIndices);
      colorGeo.computeVertexNormals();

      const colorHex = COLOR_MAP[category];
      const overlayGeo = colorGeo.clone();
      const n = overlayGeo.attributes.position.count / 3;
      const colors = new Float32Array(overlayGeo.attributes.position.count * 3);
      const c = new THREE.Color(colorHex);
      for (let i = 0; i < overlayGeo.attributes.position.count; i++) {
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      overlayGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

      const overlayMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const overlayMesh = new THREE.Mesh(overlayGeo, overlayMat);
      overlayMesh.name = `filterOverlay_${quadrant}`;
      overlayMesh.position.copy(qData.mesh.position);
      overlayMesh.rotation.copy(qData.mesh.rotation);
      overlayMesh.scale.copy(qData.mesh.scale);
      this.scene.add(overlayMesh);
      this.filterOverlayMeshes.set(quadrant, overlayMesh);
    }

    if (fadeVertices.length > 0) {
      const fadeGeo = new THREE.BufferGeometry();
      fadeGeo.setAttribute("position", new THREE.Float32BufferAttribute(fadeVertices, 3));
      fadeGeo.setIndex(fadeIndices);
      fadeGeo.computeVertexNormals();

      const fadeMat = new THREE.MeshBasicMaterial({
        color: 0x1a1a2e,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      const fadeMesh = new THREE.Mesh(fadeGeo, fadeMat);
      fadeMesh.name = `filterFade_${quadrant}`;
      fadeMesh.position.copy(qData.mesh.position);
      fadeMesh.rotation.copy(qData.mesh.rotation);
      fadeMesh.scale.copy(qData.mesh.scale);
      this.scene.add(fadeMesh);
      this.filterFadeMeshes.set(quadrant, fadeMesh);
    }

    const hl = this.highlightMeshes.get(quadrant);
    if (hl) hl.visible = false;
  }

  private clearCategoryFilter(): void {
    this.disposeFilterMeshes();
    if (this.selectedQuadrant !== null) {
      const hl = this.highlightMeshes.get(this.selectedQuadrant);
      if (hl) hl.visible = true;
    }
    this.categoryFilter = null;
  }

  private disposeFilterMeshes(): void {
    for (const [, mesh] of this.filterOverlayMeshes) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      this.scene.remove(mesh);
    }
    this.filterOverlayMeshes.clear();

    for (const [, mesh] of this.filterFadeMeshes) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      this.scene.remove(mesh);
    }
    this.filterFadeMeshes.clear();
  }

  private restoreBaseMaterialOpacity(): void {
    for (const [, qData] of this.bellData.quadrants) {
      const mat = qData.mesh.material as THREE.MeshStandardMaterial;
      mat.transparent = false;
      mat.opacity = 1;
    }
  }

  private bindEvents(): void {
    this.domElement.addEventListener("mousedown", this.onMouseDown);
    this.domElement.addEventListener("click", this.onClick);
  }

  private onMouseDown = (e: MouseEvent): void => {
    this.clickDownPos = { x: e.clientX, y: e.clientY };
  };

  private onClick = (e: MouseEvent): void => {
    if (this.clickDownPos) {
      const dx = Math.abs(e.clientX - this.clickDownPos.x);
      const dy = Math.abs(e.clientY - this.clickDownPos.y);
      if (dx > this.DRAG_THRESHOLD || dy > this.DRAG_THRESHOLD) {
        this.clickDownPos = null;
        return;
      }
    }
    this.clickDownPos = null;

    const rect = this.domElement.getBoundingClientRect();
    this.mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.mouse, this.camera);

    const quadrantMeshes: THREE.Mesh[] = [];
    for (const [, data] of this.bellData.quadrants) {
      quadrantMeshes.push(data.mesh);
    }

    const intersects = this.raycaster.intersectObjects(quadrantMeshes, false);

    if (intersects.length === 0) {
      this.selectQuadrant(null);
      return;
    }

    const hit = intersects[0];
    const mesh = hit.object as THREE.Mesh;
    const quadrantId = this.getQuadrantFromMesh(mesh);
    if (quadrantId === null) return;

    if (this.selectedQuadrant === null) {
      this.onPickNoQuadrant?.();
      this.selectQuadrant(quadrantId);
      return;
    }

    if (this.selectedQuadrant !== quadrantId) {
      this.selectQuadrant(quadrantId);
      return;
    }

    if (hit.faceIndex === undefined) return;

    const qData = this.bellData.quadrants.get(quadrantId);
    if (!qData) return;

    const meta: FaceMeta | undefined = qData.faceMetas[hit.faceIndex];
    if (!meta) return;

    const id = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const result: FacePickResult = {
      id,
      quadrant: quadrantId,
      faceIndex: hit.faceIndex,
      thickness: Number(meta.thickness.toFixed(2)),
      category: getThicknessCategory(meta.thickness),
    };

    this.onFacePick?.(result);
  };

  private getQuadrantFromMesh(mesh: THREE.Mesh): QuadrantId | null {
    for (const [quadrantId, data] of this.bellData.quadrants) {
      if (data.mesh === mesh) {
        return quadrantId;
      }
    }
    return null;
  }

  update(): void {}

  dispose(): void {
    this.domElement.removeEventListener("mousedown", this.onMouseDown);
    this.domElement.removeEventListener("click", this.onClick);

    for (const [, mesh] of this.highlightMeshes) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      this.scene.remove(mesh);
    }
    this.highlightMeshes.clear();

    this.disposeFilterMeshes();
    this.clearAllPickHighlights();
  }
}
