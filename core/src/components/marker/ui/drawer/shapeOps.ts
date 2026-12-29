import { Feature, Map as OlMap } from "ol";
import { Geometry, Polygon } from "ol/geom";
import VectorLayer from "ol/layer/Vector";
import BaseMark from "../mark/BaseMark";
import { DRAW_OBJECT, MAP_HEIGHT, MAP_WIDTH, MARK, TOOL_TYPE } from "@/constants/tag";
import { DrawObject } from "@/lib/CanvasDrawer";
import { Ring, rasterize, touches, traceMask } from "@/lib/magicWand";

/**
 * 도형 합치기 · 빼기 (1.4.1+) — 매직 완드와 폴리곤 · 사각형 도구가 함께 쓴다.
 *
 * - Ctrl(⌘) = 합치기: 새 영역과 맞닿은 같은 클래스 도형을 하나로 합친다.
 * - Shift = 빼기: 같은 클래스 도형에서 새 영역을 뺀다 (새 영역 자체는 남기지 않는다).
 *
 * 원본 이미지 화소 격자 위에서 계산한다 (도형을 칠해 합치거나 빼고 윤곽을 다시 딴다).
 * 결과는 폴리곤이다 — 사각형도 합치거나 빼면 폴리곤이 된다.
 */

export type CombineMode = "new" | "add" | "subtract";

/** 합치기 · 빼기 대상 도형 종류 (지오메트리가 Polygon) */
export const COMBINABLE_TOOLS = ["Polygon", "Box"];
/** 합치기 · 빼기 결과의 종류 */
export const COMBINE_RESULT_TOOL = "Polygon";

/** 원본 화소 격자 ↔ 맵 좌표 */
export interface Grid {
    w: number;
    h: number;
    toPixel: (c: number[]) => [number, number];
    toMap: (p: [number, number]) => number[];
}

/** 원본 크기(DRAW_OBJECT)의 격자. 없으면 맵 크기를 긴 변 2048 로 줄인 격자 */
export function gridOf(map: OlMap, size?: { width: number; height: number }): Grid | undefined {
    const mw = Number(map.get(MAP_WIDTH)), mh = Number(map.get(MAP_HEIGHT));
    if (!(mw > 0 && mh > 0)) return undefined;
    const d = size ?? (map.get(DRAW_OBJECT) as DrawObject | undefined);
    let w = d?.width ?? 0, h = d?.height ?? 0;
    if (!(w > 0 && h > 0)) {
        const k = 2048 / Math.max(mw, mh);
        w = Math.round(mw * k);
        h = Math.round(mh * k);
    }
    w = Math.round(w);
    h = Math.round(h);
    return {
        w, h,
        toPixel: (c) => [c[0] / mw * w, -c[1] / mh * h],
        toMap: (p) => [p[0] / w * mw, -p[1] / h * mh],
    };
}

/** 키 상태로 합치기 · 빼기를 고른다 (Shift 가 우선) */
export function modeOf(e: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }): CombineMode {
    return e.shiftKey ? "subtract" : (e.ctrlKey || e.metaKey) ? "add" : "new";
}

/** 피처(Polygon 지오메트리)를 격자에 칠한다 */
export function rasterizeFeature(feature: Feature, grid: Grid): Uint8Array | undefined {
    const geo = feature.getGeometry();
    if (!(geo instanceof Polygon)) return undefined;
    return rasterize(geo.getCoordinates().map((r) => r.map(grid.toPixel)), grid.w, grid.h);
}

export interface CombineResult {
    /** 새로 만들 피처 (종류 Polygon, 아직 마크가 아니다) · 이어받을 메모 */
    created: { feature: Feature; memo?: string }[];
    /** 지울 기존 피처 */
    removed: Feature[];
    /** 새 영역과 맞닿은 같은 클래스 도형 수 */
    touched: number;
}

/**
 * 새 영역(sel, 격자 마스크)을 같은 클래스 도형과 합치거나 뺀다.
 * - new: 새 영역의 윤곽을 그대로 만든다
 * - add: 맞닿은 도형이 없으면 new 와 같다
 * - subtract: 맞닿은 도형마다 새 영역을 뺀 나머지로 바꾼다
 * @param exclude 대상에서 뺄 피처 (방금 그린 도형)
 */
export function combine(
    layer: VectorLayer<Feature<Geometry>>, grid: Grid, labelName: string | undefined,
    sel: Uint8Array, mode: CombineMode, exclude?: Feature
): CombineResult {
    const { w, h } = grid;
    const targets: { feature: Feature; mask: Uint8Array }[] = [];
    if (mode !== "new") {
        for (const f of layer.getSource()!.getFeatures()) {
            if (f === exclude || !COMBINABLE_TOOLS.includes(f.get(TOOL_TYPE))) continue;
            const m = f.get(MARK) as BaseMark | undefined;
            if (!m || (m.label?.labelName ?? "") !== (labelName ?? "")) continue;
            const mask = rasterizeFeature(f, grid);
            if (mask && touches(mask, sel, w, h)) targets.push({ feature: f, mask });
        }
    }

    const toFeature = (ring: Ring, memo?: string) => {
        const coords = ring.map(grid.toMap);
        coords.push(coords[0]);
        const feature = new Feature(new Polygon([coords]));
        feature.set(TOOL_TYPE, COMBINE_RESULT_TOOL);
        return { feature, memo };
    };
    const memoOf = (f: Feature) => (f.get(MARK) as BaseMark | undefined)?.memo;

    if (mode === "new" || (mode === "add" && targets.length === 0)) {
        return { created: traceMask(sel, w, h).map((r) => toFeature(r)), removed: [], touched: 0 };
    }
    if (mode === "add") {
        const merged = sel.slice();
        for (const t of targets) for (let i = 0; i < merged.length; i++) if (t.mask[i]) merged[i] = 1;
        const memo = targets.map((t) => memoOf(t.feature)).find(Boolean);
        return {
            created: traceMask(merged, w, h).map((r) => toFeature(r, memo)),
            removed: targets.map((t) => t.feature),
            touched: targets.length,
        };
    }
    const created: CombineResult["created"] = [];
    for (const t of targets) {
        const rest = t.mask;
        for (let i = 0; i < rest.length; i++) if (sel[i]) rest[i] = 0;
        created.push(...traceMask(rest, w, h).map((r) => toFeature(r, memoOf(t.feature))));
    }
    return { created, removed: targets.map((t) => t.feature), touched: targets.length };
}
