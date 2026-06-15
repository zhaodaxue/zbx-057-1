import { create } from "zustand";
import type { QuadrantId, InspectionMode, BellMeshData } from "./bellMesh";
import type { ThicknessColorCategory } from "./thicknessColorMap";
import type { CameraState } from "./cameraControls";
import type { FacePickResult } from "./quadrantPicker";
import type { QuadrantStats } from "./inspectionResult";
import {
  getQuadrantStats,
  isInspectionPassed,
  getRedQuadrants,
} from "./inspectionResult";

export const MAX_PICK_HISTORY = 5;

export const QUADRANT_FRONT_AZIMUTH: Record<QuadrantId, number> = {
  1: -Math.PI / 4,
  2: -(3 * Math.PI) / 4,
  3: (3 * Math.PI) / 4,
  4: Math.PI / 4,
};

export interface ActiveFilter {
  quadrant: QuadrantId;
  category: ThicknessColorCategory;
}

export interface ToastState {
  text: string;
  type: "info" | "warn";
}

export type PickerHandle = {
  selectQuadrant: (q: QuadrantId | null) => void;
  getSelectedQuadrant: () => QuadrantId | null;
  setCategoryFilter: (q: QuadrantId, c: ThicknessColorCategory | null) => void;
  getCategoryFilter: () => ThicknessColorCategory | null;
  showPickHighlight: (pick: FacePickResult) => void;
  removePickHighlight: (id: string) => void;
  clearAllPickHighlights: () => void;
};

export type CameraHandle = {
  getState: () => CameraState;
  getZoomRatio: () => number;
  turnTo: (target: { azimuth?: number; elevation?: number; distance?: number }, ms?: number) => void;
  reset: () => void;
  rotateAzimuth: (delta: number) => void;
};

type MeshRebuilder = (mode: InspectionMode) => BellMeshData;

interface InspectionSessionState {
  inspectionMode: InspectionMode;
  bellMeshData: BellMeshData | null;
  quadrantStats: Record<QuadrantId, QuadrantStats> | null;
  passed: boolean;
  redQuadrants: { quadrant: QuadrantId; redCount: number }[];

  selectedQuadrant: QuadrantId | null;
  activeFilter: ActiveFilter | null;
  pickHistory: FacePickResult[];

  cameraState: CameraState | null;
  zoomRatio: number;

  toast: ToastState | null;
  _toastTimer: number | null;

  _picker: PickerHandle | null;
  _camera: CameraHandle | null;
  _meshRebuilder: MeshRebuilder | null;
  _disposePrevMesh: ((data: BellMeshData) => void) | null;

  setPicker: (picker: PickerHandle | null) => void;
  setCamera: (camera: CameraHandle | null) => void;
  setMeshRebuilder: (
    rebuilder: MeshRebuilder | null,
    disposeFn: ((data: BellMeshData) => void) | null
  ) => void;

  updateCameraState: () => void;

  setInspectionMode: (mode: InspectionMode) => void;
  refreshFromMesh: () => void;

  selectQuadrant: (quadrant: QuadrantId | null) => void;
  toggleQuadrantSelection: (quadrant: QuadrantId) => void;

  toggleCategoryFilter: (quadrant: QuadrantId, category: ThicknessColorCategory) => void;
  clearCategoryFilter: () => void;

  recordFacePick: (result: FacePickResult) => void;
  notifyPickNoQuadrant: () => void;
  replayPickRecord: (pick: FacePickResult) => void;
  removePickRecord: (id: string) => void;
  clearAllPickRecords: () => void;

  locateAlertQuadrant: (quadrant: QuadrantId) => void;

  resetCamera: () => void;
  rotateCameraAzimuth: (delta: number) => void;

  showToast: (text: string, type?: "info" | "warn") => void;
  _clearToastTimer: () => void;
}

const EMPTY_STATS: Record<QuadrantId, QuadrantStats> = {
  1: { red: 0, yellow: 0, green: 0 },
  2: { red: 0, yellow: 0, green: 0 },
  3: { red: 0, yellow: 0, green: 0 },
  4: { red: 0, yellow: 0, green: 0 },
};

export const useInspectionSession = create<InspectionSessionState>((set, get) => ({
  inspectionMode: "pass",
  bellMeshData: null,
  quadrantStats: null,
  passed: false,
  redQuadrants: [],

  selectedQuadrant: null,
  activeFilter: null,
  pickHistory: [],

  cameraState: null,
  zoomRatio: 1,

  toast: null,
  _toastTimer: null,

  _picker: null,
  _camera: null,
  _meshRebuilder: null,
  _disposePrevMesh: null,

  setPicker: (picker) => set({ _picker: picker }),
  setCamera: (camera) => {
    set({ _camera: camera });
    if (camera) {
      set({
        cameraState: camera.getState(),
        zoomRatio: camera.getZoomRatio(),
      });
    }
  },
  setMeshRebuilder: (rebuilder, disposeFn) =>
    set({ _meshRebuilder: rebuilder, _disposePrevMesh: disposeFn }),

  updateCameraState: () => {
    const cam = get()._camera;
    if (cam) {
      set({
        cameraState: cam.getState(),
        zoomRatio: cam.getZoomRatio(),
      });
    }
  },

  setInspectionMode: (mode) => {
    const { _meshRebuilder, _disposePrevMesh, bellMeshData, _picker } = get();
    if (!_meshRebuilder) return;

    if (bellMeshData && _disposePrevMesh) {
      _disposePrevMesh(bellMeshData);
    }
    if (_picker) {
      _picker.clearAllPickHighlights();
    }

    const newMesh = _meshRebuilder(mode);
    const stats = getQuadrantStats(newMesh);

    set({
      inspectionMode: mode,
      bellMeshData: newMesh,
      quadrantStats: stats,
      passed: isInspectionPassed(stats),
      redQuadrants: getRedQuadrants(stats),
      selectedQuadrant: null,
      activeFilter: null,
      pickHistory: [],
      toast: null,
    });
    get()._clearToastTimer();
  },

  refreshFromMesh: () => {
    const { bellMeshData } = get();
    if (!bellMeshData) return;
    const stats = getQuadrantStats(bellMeshData);
    set({
      quadrantStats: stats,
      passed: isInspectionPassed(stats),
      redQuadrants: getRedQuadrants(stats),
    });
  },

  selectQuadrant: (quadrant) => {
    const { _picker } = get();
    if (_picker) {
      _picker.selectQuadrant(quadrant);
    }
    set({ selectedQuadrant: quadrant, activeFilter: null });
  },

  toggleQuadrantSelection: (quadrant) => {
    const current = get().selectedQuadrant;
    const target = current === quadrant ? null : quadrant;
    get().selectQuadrant(target);
  },

  toggleCategoryFilter: (quadrant, category) => {
    const { _picker, activeFilter, quadrantStats } = get();
    if (!_picker || !quadrantStats) return;

    const count = quadrantStats[quadrant][category];
    if (count === 0) {
      get().showToast("该色级面片数量为 0", "info");
      return;
    }

    if (
      activeFilter &&
      activeFilter.quadrant === quadrant &&
      activeFilter.category === category
    ) {
      _picker.setCategoryFilter(quadrant, null);
      set({ activeFilter: null });
      get().showToast("已取消色级过滤", "info");
      return;
    }

    _picker.setCategoryFilter(quadrant, category);
    set({
      selectedQuadrant: quadrant,
      activeFilter: { quadrant, category },
    });
    const label = { red: "红色", yellow: "黄色", green: "绿色" }[category];
    get().showToast(
      `仅高亮 ${{ 1: "Ⅰ", 2: "Ⅱ", 3: "Ⅲ", 4: "Ⅳ" }[quadrant]} ${label} 面片`,
      "info"
    );
  },

  clearCategoryFilter: () => {
    const { _picker, activeFilter } = get();
    if (_picker && activeFilter) {
      _picker.setCategoryFilter(activeFilter.quadrant, null);
    }
    set({ activeFilter: null });
  },

  recordFacePick: (result) => {
    const { _picker, pickHistory } = get();
    if (_picker) {
      _picker.showPickHighlight(result);
    }
    const filtered = pickHistory.filter((p) => p.id !== result.id);
    const next = [result, ...filtered].slice(0, MAX_PICK_HISTORY);
    if (_picker) {
      for (let i = MAX_PICK_HISTORY; i < filtered.length; i++) {
        _picker.removePickHighlight(filtered[i].id);
      }
    }
    set({ pickHistory: next });
  },

  notifyPickNoQuadrant: () => {
    get().showToast("请先选择一个象限", "warn");
  },

  replayPickRecord: (pick) => {
    const { _picker, _camera, selectedQuadrant, activeFilter } = get();
    if (!_picker || !_camera) return;

    if (selectedQuadrant !== pick.quadrant) {
      _picker.selectQuadrant(pick.quadrant);
      set({ selectedQuadrant: pick.quadrant });
    }
    if (activeFilter && activeFilter.quadrant === pick.quadrant) {
      _picker.setCategoryFilter(pick.quadrant, null);
      set({ activeFilter: null });
    }
    _picker.showPickHighlight(pick);

    const azimuth = QUADRANT_FRONT_AZIMUTH[pick.quadrant];
    _camera.turnTo({ azimuth, elevation: Math.PI / 5, distance: 8 }, 500);
  },

  removePickRecord: (id) => {
    const { _picker } = get();
    if (_picker) {
      _picker.removePickHighlight(id);
    }
    set((s) => ({ pickHistory: s.pickHistory.filter((p) => p.id !== id) }));
  },

  clearAllPickRecords: () => {
    const { _picker } = get();
    if (_picker) {
      _picker.clearAllPickHighlights();
    }
    set({ pickHistory: [] });
  },

  locateAlertQuadrant: (quadrant) => {
    const { _picker, _camera } = get();
    if (!_picker || !_camera) return;

    _picker.setCategoryFilter(quadrant, "red");
    set({
      selectedQuadrant: quadrant,
      activeFilter: { quadrant, category: "red" },
    });

    const azimuth = QUADRANT_FRONT_AZIMUTH[quadrant];
    _camera.turnTo({ azimuth, elevation: Math.PI / 5, distance: 8 }, 600);
  },

  resetCamera: () => {
    get()._camera?.reset();
  },

  rotateCameraAzimuth: (delta) => {
    get()._camera?.rotateAzimuth(delta);
  },

  showToast: (text, type = "info") => {
    const state = get();
    state._clearToastTimer();
    const timer = window.setTimeout(() => {
      set({ toast: null, _toastTimer: null });
    }, 2200);
    set({ toast: { text, type }, _toastTimer: timer });
  },

  _clearToastTimer: () => {
    const t = get()._toastTimer;
    if (t !== null) {
      window.clearTimeout(t);
      set({ _toastTimer: null });
    }
  },
}));
