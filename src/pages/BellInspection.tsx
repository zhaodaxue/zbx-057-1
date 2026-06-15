import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Download, RotateCcw, ZoomIn, ZoomOut, Info } from "lucide-react";

import {
  createBellMesh,
  QUADRANT_ROMAN,
  type QuadrantId,
  type BellMeshData,
  type InspectionMode,
} from "@/lib/bellMesh";
import { CameraControls, type CameraState } from "@/lib/cameraControls";
import { QuadrantPicker } from "@/lib/quadrantPicker";
import { COLOR_HEX, DEFAULT_THRESHOLDS } from "@/lib/thicknessColorMap";
import {
  getQuadrantStats,
  isInspectionPassed,
  buildExportData,
  exportToJSON,
  getRedQuadrants,
  type QuadrantStats,
} from "@/lib/inspectionResult";

export default function BellInspection() {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<CameraControls | null>(null);
  const pickerRef = useRef<QuadrantPicker | null>(null);
  const bellDataRef = useRef<BellMeshData | null>(null);
  const animationFrameRef = useRef<number>(0);

  const [selectedQuadrant, setSelectedQuadrant] = useState<QuadrantId | null>(null);
  const [quadrantStats, setQuadrantStats] = useState<Record<QuadrantId, QuadrantStats> | null>(
    null
  );
  const [cameraState, setCameraState] = useState<CameraState | null>(null);
  const [zoomRatio, setZoomRatio] = useState<number>(1);
  const [passed, setPassed] = useState<boolean>(false);
  const [redQuadrants, setRedQuadrants] = useState<
    { quadrant: QuadrantId; redCount: number }[]
  >([]);
  const [inspectionMode, setInspectionMode] = useState<InspectionMode>("pass");

  useEffect(() => {
    if (!containerRef.current) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a1a2e);
    scene.fog = new THREE.Fog(0x1a1a2e, 10, 25);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      45,
      containerRef.current.clientWidth / containerRef.current.clientHeight,
      0.1,
      100
    );
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(containerRef.current.clientWidth, containerRef.current.clientHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    containerRef.current.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
    scene.add(ambientLight);

    const mainLight = new THREE.DirectionalLight(0xffffff, 0.8);
    mainLight.position.set(5, 8, 5);
    mainLight.castShadow = true;
    mainLight.shadow.mapSize.width = 1024;
    mainLight.shadow.mapSize.height = 1024;
    mainLight.shadow.camera.near = 0.5;
    mainLight.shadow.camera.far = 30;
    mainLight.shadow.camera.left = -5;
    mainLight.shadow.camera.right = 5;
    mainLight.shadow.camera.top = 5;
    mainLight.shadow.camera.bottom = -5;
    scene.add(mainLight);

    const fillLight = new THREE.DirectionalLight(0x8888ff, 0.3);
    fillLight.position.set(-5, 3, -5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffddaa, 0.4);
    rimLight.position.set(0, 5, -5);
    scene.add(rimLight);

    const groundGeo = new THREE.CircleGeometry(8, 64);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x2a2a4a,
      roughness: 0.9,
      metalness: 0.1,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -2;
    ground.receiveShadow = true;
    scene.add(ground);

    const gridHelper = new THREE.GridHelper(10, 20, 0x444466, 0x333355);
    gridHelper.position.y = -1.99;
    scene.add(gridHelper);

    const controls = new CameraControls(camera, renderer.domElement, {
      target: new THREE.Vector3(0, 0.5, 0),
      initialDistance: 9,
      initialAzimuth: Math.PI / 3,
      initialElevation: Math.PI / 5,
      minDistance: 4,
      maxDistance: 18,
      minElevation: 0.15,
      maxElevation: Math.PI / 2 - 0.2,
    });
    controlsRef.current = controls;

    setCameraState(controls.getState());
    setZoomRatio(controls.getZoomRatio());

    controls.setStateChangeCallback(() => {
      setCameraState(controls.getState());
      setZoomRatio(controls.getZoomRatio());
    });

    const rebuildBellMesh = (mode: InspectionMode) => {
      if (pickerRef.current) {
        pickerRef.current.dispose();
        pickerRef.current = null;
      }
      if (bellDataRef.current) {
        const oldGroup = bellDataRef.current.group;
        oldGroup.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            const mat = obj.material as THREE.Material | THREE.Material[];
            if (Array.isArray(mat)) {
              mat.forEach((m) => m.dispose());
            } else {
              mat.dispose();
            }
          }
        });
        scene.remove(oldGroup);
        bellDataRef.current = null;
      }
      setSelectedQuadrant(null);

      const bellData = createBellMesh(mode);
      bellData.group.position.y = 0.5;
      scene.add(bellData.group);
      bellDataRef.current = bellData;

      const stats = getQuadrantStats(bellData);
      setQuadrantStats(stats);
      setPassed(isInspectionPassed(stats));
      setRedQuadrants(getRedQuadrants(stats));

      const picker = new QuadrantPicker(scene, camera, renderer.domElement, bellData);
      pickerRef.current = picker;
      picker.setOnSelectCallback((quadrant) => {
        setSelectedQuadrant(quadrant);
      });
    };

    rebuildBellMesh(inspectionMode);

    const animate = () => {
      animationFrameRef.current = requestAnimationFrame(animate);
      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!containerRef.current) return;
      const width = containerRef.current.clientWidth;
      const height = containerRef.current.clientHeight;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    };
    window.addEventListener("resize", handleResize);

    const cleanup = () => {
      window.removeEventListener("resize", handleResize);
      cancelAnimationFrame(animationFrameRef.current);
      if (pickerRef.current) {
        pickerRef.current.dispose();
      }
      controls.dispose();
      if (bellDataRef.current) {
        const oldGroup = bellDataRef.current.group;
        oldGroup.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            const mat = obj.material as THREE.Material | THREE.Material[];
            if (Array.isArray(mat)) {
              mat.forEach((m) => m.dispose());
            } else {
              mat.dispose();
            }
          }
        });
        scene.remove(oldGroup);
      }
      renderer.dispose();
      if (containerRef.current && renderer.domElement) {
        containerRef.current.removeChild(renderer.domElement);
      }
    };

    (window as unknown as { __rebuildBellMesh: (mode: InspectionMode) => void }).__rebuildBellMesh =
      rebuildBellMesh;

    return cleanup;
  }, []);

  useEffect(() => {
    const fn = (window as unknown as { __rebuildBellMesh?: (mode: InspectionMode) => void })
      .__rebuildBellMesh;
    if (fn) {
      fn(inspectionMode);
    }
  }, [inspectionMode]);

  const handleQuadrantClick = (quadrant: QuadrantId) => {
    if (pickerRef.current) {
      const current = pickerRef.current.getSelectedQuadrant();
      if (current === quadrant) {
        pickerRef.current.selectQuadrant(null);
      } else {
        pickerRef.current.selectQuadrant(quadrant);
      }
    }
  };

  const handleReset = () => {
    if (controlsRef.current) {
      controlsRef.current.reset();
    }
  };

  const handleExport = () => {
    if (!controlsRef.current || !quadrantStats) return;
    const exportData = buildExportData(
      controlsRef.current.getState(),
      controlsRef.current.getZoomRatio(),
      quadrantStats
    );
    exportToJSON(exportData);
  };

  const formatAngle = (rad: number) => {
    return ((rad * 180) / Math.PI).toFixed(1) + "°";
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#1a1a2e]">
      <div
        ref={containerRef}
        className="flex-1 relative cursor-grab active:cursor-grabbing"
      />

      <div className="w-72 bg-[#16213e] border-l border-[#2a2a5a] flex flex-col text-white">
        <div className="p-4 border-b border-[#2a2a5a]">
          <h1 className="text-lg font-bold text-[#e0e0e0]">钟体壁厚象限着色检视</h1>
          <p className="text-xs text-[#8892b0] mt-1">传统铸钟工坊检修间</p>
          <div className="mt-3 flex rounded-lg overflow-hidden border border-[#2a2a5a]">
            <button
              onClick={() => setInspectionMode("pass")}
              className={`flex-1 py-1.5 text-xs font-medium transition-colors ${
                inspectionMode === "pass"
                  ? "bg-green-700 text-white"
                  : "bg-[#1a1a3a] text-[#8892b0] hover:bg-[#252550]"
              }`}
            >
              ✓ 合格场景
            </button>
            <button
              onClick={() => setInspectionMode("defect")}
              className={`flex-1 py-1.5 text-xs font-medium transition-colors ${
                inspectionMode === "defect"
                  ? "bg-red-700 text-white"
                  : "bg-[#1a1a3a] text-[#8892b0] hover:bg-[#252550]"
              }`}
            >
              ! 含缺陷演示
            </button>
          </div>
        </div>

        <div className="p-4 border-b border-[#2a2a5a]">
          <h2 className="text-sm font-semibold text-[#a0a0c0] mb-3 flex items-center gap-2">
            <Info size={14} />
            操作指南
          </h2>
          <ul className="text-xs text-[#8892b0] space-y-1">
            <li>• 鼠标拖拽：旋转视角</li>
            <li>• 滚轮：缩放</li>
            <li>• A / D 键：绕竖轴 5° 步进</li>
            <li>• 点击象限或列表：查看壁厚色标</li>
          </ul>
        </div>

        <div className="p-4 border-b border-[#2a2a5a]">
          <h2 className="text-sm font-semibold text-[#a0a0c0] mb-3">四象限列表</h2>
          <div className="space-y-2">
            {([1, 2, 3, 4] as QuadrantId[]).map((q) => {
              const stats = quadrantStats?.[q];
              const isSelected = selectedQuadrant === q;
              const hasRed = stats && stats.red > 0;

              return (
                <button
                  key={q}
                  onClick={() => handleQuadrantClick(q)}
                  className={`w-full p-3 rounded-lg text-left transition-all ${
                    isSelected
                      ? "bg-[#3a50a0] border-2 border-[#5a80ff]"
                      : "bg-[#1a1a3a] border border-[#2a2a5a] hover:bg-[#252550]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#e0e0e0]">
                      象限 {QUADRANT_ROMAN[q]}
                    </span>
                    {hasRed && (
                      <span className="text-xs bg-red-600 text-white px-2 py-0.5 rounded-full">
                        {stats!.red} 红
                      </span>
                    )}
                  </div>
                  {stats && (
                    <div className="mt-2 flex gap-2 text-xs">
                      <span className="text-[#ff6666]">红 {stats.red}</span>
                      <span className="text-[#ffdd44]">黄 {stats.yellow}</span>
                      <span className="text-[#66dd66]">绿 {stats.green}</span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-4 border-b border-[#2a2a5a]">
          <h2 className="text-sm font-semibold text-[#a0a0c0] mb-3">壁厚色标</h2>
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <div
                className="w-6 h-6 rounded"
                style={{ backgroundColor: COLOR_HEX.red }}
              />
              <span className="text-xs text-[#c0c0e0]">
                低于 {DEFAULT_THRESHOLDS.redMax}mm — 不合格
              </span>
            </div>
            <div className="flex items-center gap-3">
              <div
                className="w-6 h-6 rounded"
                style={{ backgroundColor: COLOR_HEX.yellow }}
              />
              <span className="text-xs text-[#c0c0e0]">
                {DEFAULT_THRESHOLDS.redMax}–{DEFAULT_THRESHOLDS.yellowMax}mm — 待观察
              </span>
            </div>
            <div className="flex items-center gap-3">
              <div
                className="w-6 h-6 rounded"
                style={{ backgroundColor: COLOR_HEX.green }}
              />
              <span className="text-xs text-[#c0c0e0]">
                大于 {DEFAULT_THRESHOLDS.yellowMax}mm — 合格
              </span>
            </div>
          </div>
        </div>

        {redQuadrants.length > 0 && (
          <div className="p-4 border-b border-[#2a2a5a]">
            <h2 className="text-sm font-semibold text-[#ff6666] mb-3">红色面片告警</h2>
            <div className="space-y-1">
              {redQuadrants.map(({ quadrant, redCount }) => (
                <div
                  key={quadrant}
                  className="flex justify-between text-xs text-[#c0c0e0]"
                >
                  <span>象限 {QUADRANT_ROMAN[quadrant]}</span>
                  <span className="text-[#ff6666] font-medium">{redCount} 片</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="p-4 border-b border-[#2a2a5a]">
          <h2 className="text-sm font-semibold text-[#a0a0c0] mb-3">相机状态</h2>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="bg-[#1a1a3a] rounded p-2">
              <div className="text-[10px] text-[#8892b0]">方位角</div>
              <div className="text-sm font-mono text-[#c0c0e0]">
                {cameraState ? formatAngle(cameraState.azimuth) : "—"}
              </div>
            </div>
            <div className="bg-[#1a1a3a] rounded p-2">
              <div className="text-[10px] text-[#8892b0]">俯仰角</div>
              <div className="text-sm font-mono text-[#c0c0e0]">
                {cameraState ? formatAngle(cameraState.elevation) : "—"}
              </div>
            </div>
            <div className="bg-[#1a1a3a] rounded p-2">
              <div className="text-[10px] text-[#8892b0]">缩放比</div>
              <div className="text-sm font-mono text-[#c0c0e0]">
                {zoomRatio.toFixed(2)}x
              </div>
            </div>
          </div>
        </div>

        <div className="flex-1" />

        <div className="p-4 space-y-2">
          <button
            onClick={handleReset}
            className="w-full py-2 px-4 bg-[#2a2a5a] hover:bg-[#3a3a7a] text-[#c0c0e0] rounded-lg text-sm flex items-center justify-center gap-2 transition-colors"
          >
            <RotateCcw size={16} />
            重置视角
          </button>

          <div className="flex gap-2">
            <button
              onClick={() => controlsRef.current?.rotateAzimuth((5 * Math.PI) / 180)}
              className="flex-1 py-2 px-3 bg-[#2a2a5a] hover:bg-[#3a3a7a] text-[#c0c0e0] rounded-lg text-sm transition-colors"
            >
              ← A
            </button>
            <button
              onClick={() => controlsRef.current?.rotateAzimuth((-5 * Math.PI) / 180)}
              className="flex-1 py-2 px-3 bg-[#2a2a5a] hover:bg-[#3a3a7a] text-[#c0c0e0] rounded-lg text-sm transition-colors"
            >
              D →
            </button>
          </div>

          <button
            onClick={handleExport}
            disabled={!passed}
            className={`w-full py-3 px-4 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
              passed
                ? "bg-green-600 hover:bg-green-500 text-white cursor-pointer"
                : "bg-[#2a2a5a] text-[#555577] cursor-not-allowed"
            }`}
          >
            <Download size={18} />
            {passed ? "检视通过 · 导出 JSON" : "检视未通过"}
          </button>

          {!passed && (
            <p className="text-[10px] text-[#ff6666] text-center">
              四象限均无红色面片时方可导出
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
