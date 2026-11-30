import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { ViewKind } from "../types";

export interface CameraRig {
  perspective: ArcRotateCamera;
  side: ArcRotateCamera;
  top: ArcRotateCamera;
  front: ArcRotateCamera;
  all: ArcRotateCamera[];
  byKind: Record<ViewKind, ArcRotateCamera>;
}

/**
 * 四个相机共用同一个 target(模型包围盒中心),切相机只换观察方向与投影方式,
 * target 不动 → 模型在画面里的位置不跳。
 */
export function createCameraRig(
  scene: import("@babylonjs/core/scene").Scene,
  canvas: HTMLCanvasElement,
  center: Vector3,
  radius: number,
): CameraRig {
  const make = (name: string, alpha: number, beta: number, mode: number, camRadius = radius) => {
    const cam = new ArcRotateCamera(name, alpha, beta, camRadius, center.clone(), scene);
    cam.mode = mode;
    cam.minZ = 0.1;
    cam.maxZ = radius * 50;
    cam.wheelDeltaPercentage = 0.01;
    cam.panningSensibility = 0; // 白模编辑器禁止平移,target 恒为模型中心
    // 正交相机的正交宽度按半径取,保证白模完整入画
    if (mode === ArcRotateCamera.ORTHOGRAPHIC_CAMERA) {
      const w = radius * 2.2;
      cam.orthoLeft = -w / 2;
      cam.orthoRight = w / 2;
      cam.orthoTop = w / 2;
      cam.orthoBottom = -w / 2;
    }
    cam.lowerRadiusLimit = radius * 0.15;
    cam.upperRadiusLimit = radius * 12;
    return cam;
  };

  const P = ArcRotateCamera.PERSPECTIVE_CAMERA;
  const O = ArcRotateCamera.ORTHOGRAPHIC_CAMERA;
  const perspective = make("perspective", -Math.PI / 2.4, Math.PI / 2.6, P, radius * 1.6);
  // 侧视:沿 X 轴看(运输艇长度方向为 Z,侧视图看到 Z-长度 × Y-高度)
  const side = make("side", -Math.PI / 2, Math.PI / 2, O, radius * 1.4);
  // 顶视:沿 Y 轴向下看
  const top = make("top", -Math.PI / 2, 0.001, O, radius * 1.4);
  // 前视:沿 Z 轴看
  const front = make("front", 0, Math.PI / 2, O, radius * 1.4);

  perspective.attachControl(canvas, true);

  return {
    perspective,
    side,
    top,
    front,
    all: [perspective, side, top, front],
    byKind: { perspective, side, top, front },
  };
}

/** 模型尺寸变化后重新取景:target 保持中心,只更新半径与正交宽度 */
export function reframeCameras(rig: CameraRig, center: Vector3, radius: number): void {
  for (const cam of rig.all) {
    cam.setTarget(center.clone());
    cam.lowerRadiusLimit = radius * 0.15;
    cam.upperRadiusLimit = radius * 12;
    if (cam.mode === ArcRotateCamera.ORTHOGRAPHIC_CAMERA) {
      const w = radius * 2.2;
      cam.orthoLeft = -w / 2;
      cam.orthoRight = w / 2;
      cam.orthoTop = w / 2;
      cam.orthoBottom = -w / 2;
    }
  }
  rig.perspective.radius = radius * 1.6;
  for (const o of [rig.side, rig.top, rig.front]) o.radius = radius * 1.4;
}
