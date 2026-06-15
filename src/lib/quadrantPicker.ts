import * as THREE from "three";
import { type QuadrantId, type BellMeshData } from "./bellMesh";
import { applyThicknessColorsToGeometry, BASE_BELL_COLOR } from "./thicknessColorMap";

export class QuadrantPicker {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;
  private bellData: BellMeshData;

  private raycaster: THREE.Raycaster;
  private mouse: THREE.Vector2;

  private selectedQuadrant: QuadrantId | null = null;
  private highlightMeshes: Map<QuadrantId, THREE.Mesh> = new Map();

  private onSelect?: (quadrant: QuadrantId | null) => void;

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
    this.mouse = new THREE.Vector2();

    this.createHighlightMeshes();
    this.bindEvents();
  }

  setOnSelectCallback(callback: (quadrant: QuadrantId | null) => void): void {
    this.onSelect = callback;
  }

  getSelectedQuadrant(): QuadrantId | null {
    return this.selectedQuadrant;
  }

  selectQuadrant(quadrant: QuadrantId | null): void {
    if (this.selectedQuadrant === quadrant) return;

    if (this.selectedQuadrant !== null) {
      this.hideHighlight(this.selectedQuadrant);
    }

    this.selectedQuadrant = quadrant;

    if (quadrant !== null) {
      this.showHighlight(quadrant);
    }

    if (this.onSelect) {
      this.onSelect(quadrant);
    }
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

  private bindEvents(): void {
    this.domElement.addEventListener("click", this.onClick);
  }

  private onClick = (e: MouseEvent): void => {
    const rect = this.domElement.getBoundingClientRect();
    this.mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.mouse, this.camera);

    const quadrantMeshes: THREE.Mesh[] = [];
    for (const [, data] of this.bellData.quadrants) {
      quadrantMeshes.push(data.mesh);
    }

    const intersects = this.raycaster.intersectObjects(quadrantMeshes, false);

    if (intersects.length > 0) {
      const mesh = intersects[0].object as THREE.Mesh;
      const quadrantId = this.getQuadrantFromMesh(mesh);
      if (quadrantId !== null) {
        if (this.selectedQuadrant === quadrantId) {
          this.selectQuadrant(null);
        } else {
          this.selectQuadrant(quadrantId);
        }
      }
    } else {
      this.selectQuadrant(null);
    }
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
    this.domElement.removeEventListener("click", this.onClick);

    for (const [, mesh] of this.highlightMeshes) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      this.scene.remove(mesh);
    }
    this.highlightMeshes.clear();
  }
}
