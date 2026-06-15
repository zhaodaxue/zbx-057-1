import * as THREE from "three";
import { useInspectionSession } from "./inspectionSession";

export interface CameraState {
  azimuth: number;
  elevation: number;
  distance: number;
}

export interface CameraControlsOptions {
  target?: THREE.Vector3;
  initialDistance?: number;
  initialAzimuth?: number;
  initialElevation?: number;
  minDistance?: number;
  maxDistance?: number;
  minElevation?: number;
  maxElevation?: number;
  rotateSpeed?: number;
  zoomSpeed?: number;
  keyStepDegrees?: number;
}

export class CameraControls {
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;
  private target: THREE.Vector3;
  private distance: number;
  private azimuth: number;
  private elevation: number;

  private initialDistance: number;
  private initialAzimuth: number;
  private initialElevation: number;

  private minDistance: number;
  private maxDistance: number;
  private minElevation: number;
  private maxElevation: number;
  private rotateSpeed: number;
  private zoomSpeed: number;
  private keyStep: number;

  private isDragging = false;
  private previousMouseX = 0;
  private previousMouseY = 0;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    options: CameraControlsOptions = {}
  ) {
    this.camera = camera;
    this.domElement = domElement;

    this.target = options.target ?? new THREE.Vector3(0, 0, 0);
    this.distance = options.initialDistance ?? 8;
    this.azimuth = options.initialAzimuth ?? Math.PI / 4;
    this.elevation = options.initialElevation ?? Math.PI / 5;

    this.initialDistance = this.distance;
    this.initialAzimuth = this.azimuth;
    this.initialElevation = this.elevation;

    this.minDistance = options.minDistance ?? 3;
    this.maxDistance = options.maxDistance ?? 20;
    this.minElevation = options.minElevation ?? 0.1;
    this.maxElevation = options.maxElevation ?? Math.PI / 2 - 0.1;
    this.rotateSpeed = options.rotateSpeed ?? 0.005;
    this.zoomSpeed = options.zoomSpeed ?? 0.001;
    this.keyStep = ((options.keyStepDegrees ?? 5) * Math.PI) / 180;

    this.bindEvents();
    this.updateCamera();
    this.syncToSession();
  }

  getState(): CameraState {
    return {
      azimuth: this.azimuth,
      elevation: this.elevation,
      distance: this.distance,
    };
  }

  getZoomRatio(): number {
    const range = this.maxDistance - this.minDistance;
    const normalized = (this.maxDistance - this.distance) / range;
    return Math.max(0.1, Math.min(2, 0.5 + normalized * 1.5));
  }

  rotateAzimuth(delta: number): void {
    this.azimuth += delta;
    this.updateCamera();
    this.syncToSession();
  }

  reset(): void {
    this.distance = this.initialDistance;
    this.azimuth = this.initialAzimuth;
    this.elevation = this.initialElevation;
    this.updateCamera();
    this.syncToSession();
  }

  turnTo(target: { azimuth?: number; elevation?: number; distance?: number }, animateMs = 500): void {
    const startAzimuth = this.azimuth;
    const startElevation = this.elevation;
    const startDistance = this.distance;
    const endAzimuth = target.azimuth ?? startAzimuth;
    const endElevation = target.elevation ?? startElevation;
    const endDistance = target.distance ?? startDistance;

    let deltaAz = endAzimuth - startAzimuth;
    while (deltaAz > Math.PI) deltaAz -= Math.PI * 2;
    while (deltaAz < -Math.PI) deltaAz += Math.PI * 2;

    const startTime = performance.now();

    const animate = () => {
      const now = performance.now();
      const t = Math.min(1, (now - startTime) / animateMs);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

      this.azimuth = startAzimuth + deltaAz * ease;
      this.elevation = startElevation + (endElevation - startElevation) * ease;
      this.distance = startDistance + (endDistance - startDistance) * ease;

      this.elevation = Math.max(this.minElevation, Math.min(this.maxElevation, this.elevation));
      this.distance = Math.max(this.minDistance, Math.min(this.maxDistance, this.distance));

      this.updateCamera();
      this.syncToSession();

      if (t < 1) {
        requestAnimationFrame(animate);
      }
    };
    requestAnimationFrame(animate);
  }

  private syncToSession(): void {
    const sess = useInspectionSession.getState();
    if (sess._camera === this || sess._camera === null) {
      sess.updateCameraState();
    }
  }

  private bindEvents(): void {
    const el = this.domElement;

    el.addEventListener("mousedown", this.onMouseDown);
    el.addEventListener("mousemove", this.onMouseMove);
    el.addEventListener("mouseup", this.onMouseUp);
    el.addEventListener("mouseleave", this.onMouseUp);
    el.addEventListener("wheel", this.onWheel, { passive: false });

    window.addEventListener("keydown", this.onKeyDown);
  }

  private onMouseDown = (e: MouseEvent): void => {
    this.isDragging = true;
    this.previousMouseX = e.clientX;
    this.previousMouseY = e.clientY;
    this.domElement.style.cursor = "grabbing";
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.isDragging) return;

    const deltaX = e.clientX - this.previousMouseX;
    const deltaY = e.clientY - this.previousMouseY;

    this.azimuth -= deltaX * this.rotateSpeed;
    this.elevation += deltaY * this.rotateSpeed;

    this.elevation = Math.max(this.minElevation, Math.min(this.maxElevation, this.elevation));

    this.previousMouseX = e.clientX;
    this.previousMouseY = e.clientY;

    this.updateCamera();
    this.syncToSession();
  };

  private onMouseUp = (): void => {
    this.isDragging = false;
    this.domElement.style.cursor = "grab";
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    e.stopPropagation();

    const delta = e.deltaY * this.zoomSpeed;
    this.distance += delta * this.distance * 0.1;
    this.distance = Math.max(this.minDistance, Math.min(this.maxDistance, this.distance));

    this.updateCamera();
    this.syncToSession();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === "a" || e.key === "A") {
      this.rotateAzimuth(this.keyStep);
    } else if (e.key === "d" || e.key === "D") {
      this.rotateAzimuth(-this.keyStep);
    }
  };

  private updateCamera(): void {
    const x = this.target.x + this.distance * Math.cos(this.elevation) * Math.sin(this.azimuth);
    const y = this.target.y + this.distance * Math.sin(this.elevation);
    const z = this.target.z + this.distance * Math.cos(this.elevation) * Math.cos(this.azimuth);

    this.camera.position.set(x, y, z);
    this.camera.lookAt(this.target);
  }

  dispose(): void {
    const el = this.domElement;

    el.removeEventListener("mousedown", this.onMouseDown);
    el.removeEventListener("mousemove", this.onMouseMove);
    el.removeEventListener("mouseup", this.onMouseUp);
    el.removeEventListener("mouseleave", this.onMouseUp);
    el.removeEventListener("wheel", this.onWheel);

    window.removeEventListener("keydown", this.onKeyDown);
  }
}
