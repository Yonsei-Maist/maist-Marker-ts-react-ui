import { Geometry, LineString } from "ol/geom";
import { Draw, Modify, Select } from "ol/interaction";

import { Feature, Map as OlMap } from "ol";
import { Options as DrawOptions } from "ol/interaction/Draw";
import { primaryAction, platformModifierKeyOnly, altKeyOnly, singleClick } from "ol/events/condition";
import { measureStyleFunciton } from "./Styler";
import { Style } from "ol/style";
import VectorLayer from "ol/layer/Vector";
import { FeatureLike } from "ol/Feature";

import BaseMark, { LabelFormat } from "../mark/BaseMark";
import { Coordinate } from "ol/coordinate";
import BaseDrawer from "./BaseDrawer";
import { TOOL_MEMO, TOOL_TYPE } from "@/constants/tag";

export class LengthMark extends BaseMark {
    location: Coordinate[];

    refresh(): LabelFormat {
        let feature = this.feature;

        if (feature) {
            this.location = (feature.getGeometry() as LineString).getCoordinates();
            const flattenedPoints = this.location.reduce((acc, point) => acc.concat(point), []);

            // Adjust y coordinates if they are negative
            const adjustedPoints = flattenedPoints.map((value, index) => index % 2 !== 0 && value < 0 ? Math.abs(value) : value);

            return {
                mark: this,
                coco: adjustedPoints
            };
        }

        return super.refresh();
    }

    /** 좌표 포맷(coco = [x1, y1, x2, y2, ...])에서 복원. 저장 시 뒤집은 y 부호를 되돌린다. */
    fromFormat(format: LabelFormat): void {
        if (format.coco) {
            const points: Coordinate[] = [];
            for (let i = 0; i + 1 < format.coco.length; i += 2) {
                points.push([format.coco[i], -format.coco[i + 1]]);
            }
            this.location = points;
        } else if (format.mark instanceof LengthMark) {
            this.location = format.mark.location;
        }
    }
}

class LengthDrawer extends BaseDrawer<LengthMark> {
    constructor(formatLength: (line: number) => string) {
        super();
        this.formatLength = formatLength
    }

    formatLength: (line:any) =>string;

    createMark(saveData: LabelFormat | string, toolType: string, memo?: string): LengthMark {
        let mark = this.loadSaveData(LengthMark, saveData);
        let geo = new LineString(mark.location);
        mark.feature = new Feature(geo);
        mark.toolType = toolType;
        mark.feature.set(TOOL_MEMO, memo);
        mark.feature.set(TOOL_TYPE, toolType);

        return mark;
    }

    fromFeature(feature: Feature<Geometry>): LengthMark {
        let mark = new LengthMark();
        mark.feature = feature;
        mark.feature.set(TOOL_TYPE, feature.get(TOOL_TYPE));
        mark.toolType = feature.get(TOOL_TYPE);

        mark.refresh();

        return mark;
    }

    createDraw(layer:VectorLayer<Feature<Geometry>>) {
        this.draw = new Draw({
            source: layer.getSource(),
            type: "LineString",
            freehand: false,
            condition: this.condition,
            style: (feature) => {
                return measureStyleFunciton(feature, this.formatLength);
            }
        });

        return this.draw;
    }

    createModify(layer: VectorLayer<Feature<Geometry>>, select:Select) {
        this.modify = new Modify({
            condition: function (event) {
                return primaryAction(event) && !platformModifierKeyOnly(event);
            },
            // 정점 추가는 단일 선택일 때, 정점 삭제는 Alt+클릭
            insertVertexCondition: () => select.getFeatures().getLength() == 1,
            deleteCondition: (event) => altKeyOnly(event) && singleClick(event),
            features: select.getFeatures()
        });

        return this.modify;
    }

    getVectorStyle(feature?: FeatureLike): Style | Style[] {
        return measureStyleFunciton(feature, this.formatLength);
    }
}

/**
 * 그리는 중 오른쪽 클릭으로 마지막에 찍은 점을 지우는 Draw (1.4.1+).
 * 첫 점만 남았을 때 지우면 그리기를 취소한다. 그리지 않을 때의 오른쪽 클릭은 건드리지 않는다.
 */
export class UndoPointDraw extends Draw {
    private sketching = false;
    private onContextMenu = (e: MouseEvent) => {
        if (!this.getActive() || !this.sketching) return;
        e.preventDefault();
        e.stopPropagation();
        this.removeLastPoint();
    };

    constructor(options: DrawOptions) {
        super(options);
        this.on('drawstart', () => { this.sketching = true; });
        this.on(['drawend', 'drawabort'], () => { this.sketching = false; });
    }

    setMap(map: OlMap | null) {
        this.getMap()?.getViewport().removeEventListener('contextmenu', this.onContextMenu);
        super.setMap(map);
        map?.getViewport().addEventListener('contextmenu', this.onContextMenu);
    }

    setActive(active: boolean) {
        if (!active) this.sketching = false;
        super.setActive(active);
    }
}

/**
 * Polyline: 측정 표시 없이 선형 병변(주름선·경계선)을 라벨로 기록하는 개곡선 도구. (1.4+)
 * 저장 형식은 Length와 같다 (coco = [x1, y1, x2, y2, ...]).
 */
export class PolylineDrawer extends LengthDrawer {
    constructor() {
        super((line: number) => "");
    }

    createDraw(layer:VectorLayer<Feature<Geometry>>) {
        // 그리는 중 오른쪽 클릭 = 마지막 점 지우기
        this.draw = new UndoPointDraw({
            source: layer.getSource(),
            type: "LineString",
            freehand: false,
            condition: this.condition
        });

        return this.draw;
    }

    getVectorStyle(feature?: FeatureLike): Style | Style[] {
        return BaseDrawer.prototype.getVectorStyle.call(this, feature);
    }
}

export default LengthDrawer;