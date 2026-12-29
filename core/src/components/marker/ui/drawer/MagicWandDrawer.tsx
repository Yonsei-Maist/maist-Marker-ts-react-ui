import { Feature, Map as OlMap, MapBrowserEvent } from "ol";
import { Geometry, Polygon } from "ol/geom";
import { Draw, Interaction, Modify, Select } from "ol/interaction";
import VectorLayer from "ol/layer/Vector";
import BaseEvent from "ol/events/Event";
import { Style } from "ol/style";
import { FeatureLike } from "ol/Feature";
import BaseMark from "../mark/BaseMark";
import BaseDrawer from "./BaseDrawer";
import { MAP_HEIGHT, MAP_WIDTH, MARK, SELECTED_LABEL, TOOL_TYPE } from "@/constants/tag";
import { ClassInfo } from "../../context";
import {
    DEFAULT_WAND_SETTINGS, PixelImage, Ring, WandSettings,
    countPixels, rasterize, selectSimilar, touches, traceMask
} from "@/lib/magicWand";

/** 완드가 읽을 원본 이미지 (화면 타일이 아니라 원본 해상도 한 장) */
export type WandImageSource = Blob | ImageBitmap | HTMLImageElement | HTMLCanvasElement | string;

export type WandMode = 'new' | 'add' | 'subtract';

export interface MagicWandResult {
    mode: WandMode;
    /** 고른 화소 수 */
    pixels: number;
    /** 새로 생긴 도형 수 */
    added: number;
    /** 지워지거나 합쳐진 기존 도형 수 */
    removed: number;
}

/** 완드가 만든 도형의 종류 — 폴리곤 도구로 그린 것과 똑같이 저장 · 수정된다 */
export const WAND_RESULT_TOOL = "Polygon";

/** ToolNavigator 에 마크 추가(drawend) · 삭제(markremove)를 알리는 이벤트 */
export class WandMarkEvent extends BaseEvent {
    feature: Feature;
    constructor(type: 'drawend' | 'markremove', feature: Feature) {
        super(type);
        this.feature = feature;
    }
}

async function decode(source: WandImageSource): Promise<PixelImage> {
    let drawable: CanvasImageSource;
    let w: number, h: number;
    if (typeof source === "string" || source instanceof Blob) {
        const blob = typeof source === "string"
            ? await fetch(source, { credentials: "include" }).then((r) => {
                if (!r.ok) throw new Error(`이미지를 읽지 못했습니다 (HTTP ${r.status})`);
                return r.blob();
            })
            : source;
        const bmp = await createImageBitmap(blob);
        drawable = bmp; w = bmp.width; h = bmp.height;
    } else if (source instanceof HTMLImageElement) {
        if (!source.complete) await source.decode();
        drawable = source; w = source.naturalWidth; h = source.naturalHeight;
    } else {
        drawable = source; w = source.width; h = source.height;
    }
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(drawable, 0, 0);
    const data = ctx.getImageData(0, 0, w, h);
    if (typeof ImageBitmap !== "undefined" && drawable instanceof ImageBitmap && drawable !== source) drawable.close();
    return { width: w, height: h, data: data.data };
}

/**
 * 완드 클릭을 받는 인터랙션. 클릭 = 새 영역, Ctrl(⌘)+클릭 = 맞닿은 같은 클래스 도형과 합치기,
 * Shift+클릭 = 같은 클래스 도형에서 빼기. 끌기(화면 이동)는 그대로 둔다.
 */
class MagicWandInteraction extends Interaction {
    private drawer: MagicWandDrawer;
    private contextMenu = (e: MouseEvent) => {
        // macOS 의 Ctrl+클릭은 오른쪽 클릭 메뉴도 띄운다
        if (this.getActive()) e.preventDefault();
    };

    constructor(drawer: MagicWandDrawer) {
        super();
        this.drawer = drawer;
    }

    handleEvent(e: MapBrowserEvent<UIEvent>): boolean {
        if (!this.getActive()) return true;
        if (e.type === "click") {
            const ev = e.originalEvent as MouseEvent;
            if (ev.button !== 0) return true;
            const mode: WandMode = ev.shiftKey ? "subtract" : (ev.ctrlKey || ev.metaKey) ? "add" : "new";
            void this.drawer.pick(e.map, e.coordinate, mode, this);
            return false;
        }
        // 빠르게 두 번 눌러도 확대하지 않는다
        return !(e.type === "dblclick" || e.type === "singleclick");
    }

    setMap(map: OlMap | null) {
        const old = this.getMap();
        old?.getViewport().removeEventListener("contextmenu", this.contextMenu);
        if (old && this.getActive()) old.getViewport().style.cursor = "";
        super.setMap(map);
        map?.getViewport().addEventListener("contextmenu", this.contextMenu);
        this.applyCursor();
    }

    setActive(active: boolean) {
        super.setActive(active);
        this.applyCursor();
    }

    applyCursor() {
        const map = this.getMap();
        if (!map) return;
        map.getViewport().style.cursor = this.getActive() ? (this.drawer.busy ? "progress" : "crosshair") : "";
    }
}

class MagicWandDrawer extends BaseDrawer<BaseMark> {
    private layer?: VectorLayer<Feature<Geometry>>;
    private image?: Promise<PixelImage>;
    private source?: () => WandImageSource | Promise<WandImageSource>;
    settings: WandSettings;
    busy = false;
    /** 설정 패널에 보일 마지막 결과 문구 */
    message = "";
    /** 설정이 바뀌면 (호스트가 기억해 둘 수 있게) */
    onSettingsChange?: (settings: WandSettings) => void;
    /** 클릭 한 번이 끝나면 */
    onResult?: (result: MagicWandResult) => void;
    /** 이 클래스에서만 쓴다 (비우면 모든 클래스). 다른 클래스에서 누르면 아무것도 하지 않고 알린다 */
    labels?: string[];
    private listeners = new Set<() => void>();

    constructor(settings?: Partial<WandSettings>) {
        super();
        this.settings = { ...DEFAULT_WAND_SETTINGS, ...settings };
    }

    /** 읽을 이미지를 바꾼다. 다음 클릭에 새로 읽는다 */
    setImageSource(source?: () => WandImageSource | Promise<WandImageSource>) {
        this.source = source;
        this.image = undefined;
    }

    setSettings(patch: Partial<WandSettings>) {
        this.settings = { ...this.settings, ...patch };
        this.onSettingsChange?.(this.settings);
        this.emit();
    }

    /** 설정 패널 갱신 구독 */
    subscribe(listener: () => void) {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    }

    private emit() {
        this.listeners.forEach((l) => l());
    }

    private pixels(): Promise<PixelImage> {
        if (!this.image) {
            if (!this.source) return Promise.reject(new Error("완드가 읽을 이미지가 없습니다."));
            this.image = Promise.resolve(this.source()).then(decode);
            this.image.catch(() => { this.image = undefined; });
        }
        return this.image;
    }

    async pick(map: OlMap, coordinate: number[], mode: WandMode, target: MagicWandInteraction) {
        if (this.busy || !this.layer) return;
        const label = map.get(SELECTED_LABEL) as ClassInfo | undefined;
        if (this.labels?.length && !this.labels.includes(label?.labelName ?? "")) {
            this.message = "이 클래스에는 완드를 쓰지 않습니다.";
            this.emit();
            return;
        }
        let img: PixelImage;
        try {
            this.busy = true;
            target.applyCursor();
            this.message = "이미지를 읽는 중…";
            this.emit();
            img = await this.pixels();
        } catch (e) {
            this.message = e instanceof Error ? e.message : String(e);
            this.emit();
            return;
        } finally {
            this.busy = false;
            target.applyCursor();
        }

        const mw = Number(map.get(MAP_WIDTH)), mh = Number(map.get(MAP_HEIGHT));
        const { width: w, height: h } = img;
        const toPixel = (c: number[]): [number, number] => [c[0] / mw * w, -c[1] / mh * h];
        const toMap = (p: [number, number]): number[] => [p[0] / w * mw, -p[1] / h * mh];
        const [px, py] = toPixel(coordinate);
        const sx = Math.floor(px), sy = Math.floor(py);
        if (sx < 0 || sy < 0 || sx >= w || sy >= h) return;

        const sel = selectSimilar(img, sx, sy, this.settings.tolerance, this.settings.contiguous);
        const pixels = countPixels(sel);

        // 같은 클래스의 폴리곤 중 고른 영역과 맞닿은 것
        const targets: { feature: Feature; mask: Uint8Array }[] = [];
        if (mode !== "new") {
            for (const f of this.layer.getSource()!.getFeatures()) {
                if (f.get(TOOL_TYPE) !== WAND_RESULT_TOOL) continue;
                const m = f.get(MARK) as BaseMark | undefined;
                if ((m?.label?.labelName ?? "") !== (label?.labelName ?? "")) continue;
                const geo = f.getGeometry();
                if (!(geo instanceof Polygon)) continue;
                const rings = geo.getCoordinates().map((r) => r.map(toPixel));
                const mask = rasterize(rings, w, h);
                if (touches(mask, sel, w, h)) targets.push({ feature: f, mask });
            }
        }

        const toFeature = (ring: Ring, memo?: string) => {
            const coords = ring.map(toMap);
            coords.push(coords[0]);
            const feature = new Feature(new Polygon([coords]));
            feature.set(TOOL_TYPE, WAND_RESULT_TOOL);
            return { feature, memo };
        };

        let created: { feature: Feature; memo?: string }[] = [];
        let removed: Feature[] = [];
        if (mode === "new" || (mode === "add" && targets.length === 0)) {
            created = traceMask(sel, w, h).map((r) => toFeature(r));
        } else if (mode === "add") {
            const merged = sel.slice();
            for (const t of targets) for (let i = 0; i < merged.length; i++) if (t.mask[i]) merged[i] = 1;
            const memo = targets.map((t) => (t.feature.get(MARK) as BaseMark | undefined)?.memo).find(Boolean);
            created = traceMask(merged, w, h).map((r) => toFeature(r, memo));
            removed = targets.map((t) => t.feature);
        } else {
            for (const t of targets) {
                const rest = t.mask;
                for (let i = 0; i < rest.length; i++) if (sel[i]) rest[i] = 0;
                const memo = (t.feature.get(MARK) as BaseMark | undefined)?.memo;
                created.push(...traceMask(rest, w, h).map((r) => toFeature(r, memo)));
                removed.push(t.feature);
            }
        }

        // 지우기 → 더하기 순서로 같은 틱에 알린다 (편집기는 한 번의 변경 · 되돌리기 한 칸으로 받는다)
        for (const f of removed) target.dispatchEvent(new WandMarkEvent("markremove", f));
        for (const { feature, memo } of created) {
            target.dispatchEvent(new WandMarkEvent("drawend", feature));
            const mark = feature.get(MARK) as BaseMark | undefined;
            if (mark && memo) mark.memo = memo;
        }

        const result: MagicWandResult = { mode, pixels, added: created.length, removed: removed.length };
        this.message = describe(result, targets.length);
        this.emit();
        this.onResult?.(result);
    }

    createDraw(layer: VectorLayer<Feature<Geometry>>) {
        this.layer = layer;
        // ToolNavigator 는 setActive / on('drawend') 만 쓴다
        this.draw = new MagicWandInteraction(this) as unknown as Draw;
        this.draw.setActive(false);
        return this.draw;
    }

    createModify(layer: VectorLayer<Feature<Geometry>>, select: Select) {
        void layer;
        // 완드가 만든 도형은 폴리곤이라 폴리곤 도구의 수정을 쓴다
        this.modify = new Modify({ features: select.getFeatures() });
        this.modify.setActive(false);
        return this.modify;
    }

    getVectorStyle(feature?: FeatureLike): Style | Style[] {
        void feature;
        return new Style({});
    }

    getSelectStyle(feature: Feature): Style[] {
        void feature;
        return [new Style({})];
    }
}

function describe(r: MagicWandResult, touched: number): string {
    if (r.mode === "subtract") {
        if (touched === 0) return "뺄 도형이 없습니다 — 같은 클래스 도형과 겹치는 곳을 Shift+클릭하세요.";
        return `${r.pixels.toLocaleString()}px 을 뺐습니다 (도형 ${r.removed}개 → ${r.added}개).`;
    }
    if (r.added === 0) return "비슷한 색 영역이 너무 작습니다 — 허용 범위를 넓혀 보세요.";
    if (r.mode === "add" && r.removed > 0) return `도형 ${r.removed}개와 합쳤습니다 (${r.pixels.toLocaleString()}px).`;
    return `영역 ${r.added}개를 더했습니다 (${r.pixels.toLocaleString()}px).`;
}

export default MagicWandDrawer;
