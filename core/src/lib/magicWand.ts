/**
 * 매직 완드 계산 (DOM 없음) — 비슷한 색 고르기 · 폴리곤 래스터화 · 마스크 윤곽 추적.
 *
 * 좌표는 모두 원본 이미지 픽셀이다. 화소 (x, y) 는 [x, x+1) × [y, y+1) 칸이고,
 * 윤곽 꼭짓점은 칸의 모서리(정수 좌표)에 놓인다. y 는 아래로 커진다.
 */

/** RGBA 화소 (ImageData 와 같은 모양) */
export interface PixelImage {
    width: number;
    height: number;
    data: Uint8ClampedArray | Uint8Array;
}

export type Point = [number, number];
/** 닫힌 고리 (마지막 점이 첫 점을 되풀이하지 않는다) */
export type Ring = Point[];

export interface WandSettings {
    /** 누른 점의 색과 채널별로 이만큼까지 다른 화소를 고른다 (0~255) */
    tolerance: number;
    /** true = 누른 점에 이어진 영역만, false = 이미지 전체에서 비슷한 색 모두 */
    contiguous: boolean;
}

export const DEFAULT_WAND_SETTINGS: WandSettings = { tolerance: 32, contiguous: true };

/** 이보다 작은 조각(화소 수)은 버린다 · 이보다 작은 구멍은 메운다 */
export const WAND_MIN_AREA = 12;
/** 윤곽 단순화 허용 오차 (px) */
export const WAND_SIMPLIFY = 0.75;

/**
 * 누른 화소와 색이 비슷한 화소를 고른다 (채널별 최대 차 ≤ tolerance — 포토샵 완드와 같은 기준).
 * contiguous 면 8방향으로 이어진 영역만.
 */
export function selectSimilar(img: PixelImage, sx: number, sy: number, tolerance: number, contiguous: boolean): Uint8Array {
    const { width: w, height: h, data } = img;
    const mask = new Uint8Array(w * h);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return mask;
    const tol = Math.max(0, Math.min(255, Math.round(tolerance)));
    const s = (sy * w + sx) * 4;
    const r0 = data[s], g0 = data[s + 1], b0 = data[s + 2];
    const near = (i: number) => {
        const p = i * 4;
        return Math.abs(data[p] - r0) <= tol && Math.abs(data[p + 1] - g0) <= tol && Math.abs(data[p + 2] - b0) <= tol;
    };
    if (!contiguous) {
        for (let i = 0; i < w * h; i++) if (near(i)) mask[i] = 1;
        return mask;
    }
    const seen = new Uint8Array(w * h);
    const stack = [sy * w + sx];
    seen[sy * w + sx] = 1;
    while (stack.length) {
        const i = stack.pop() as number;
        if (!near(i)) continue;
        mask[i] = 1;
        const x = i % w, y = (i - x) / w;
        for (let dy = -1; dy <= 1; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= h) continue;
            for (let dx = -1; dx <= 1; dx++) {
                const nx = x + dx;
                if ((dx === 0 && dy === 0) || nx < 0 || nx >= w) continue;
                const j = ny * w + nx;
                if (!seen[j]) {
                    seen[j] = 1;
                    stack.push(j);
                }
            }
        }
    }
    return mask;
}

/** 폴리곤(여러 고리, 짝홀 규칙)을 칠한 마스크 — 화소 중심이 안에 있으면 1 */
export function rasterize(rings: Ring[], w: number, h: number): Uint8Array {
    const mask = new Uint8Array(w * h);
    let minY = Infinity, maxY = -Infinity;
    for (const ring of rings) for (const [, y] of ring) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
    const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(h - 1, Math.ceil(maxY));
    const xs: number[] = [];
    for (let y = y0; y <= y1; y++) {
        const cy = y + 0.5;
        xs.length = 0;
        for (const ring of rings) {
            for (let i = 0, n = ring.length; i < n; i++) {
                const [ax, ay] = ring[i];
                const [bx, by] = ring[(i + 1) % n];
                if ((ay <= cy && by > cy) || (by <= cy && ay > cy)) xs.push(ax + ((cy - ay) / (by - ay)) * (bx - ax));
            }
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
            // 화소 중심 x+0.5 가 [xs[k], xs[k+1]) 안
            const from = Math.max(0, Math.ceil(xs[k] - 0.5));
            const to = Math.min(w - 1, Math.ceil(xs[k + 1] - 0.5) - 1);
            for (let x = from; x <= to; x++) mask[y * w + x] = 1;
        }
    }
    return mask;
}

/** 두 마스크가 겹치거나 맞닿는가 (4방향 이웃까지) */
export function touches(a: Uint8Array, b: Uint8Array, w: number, h: number): boolean {
    for (let i = 0; i < a.length; i++) {
        if (!a[i]) continue;
        if (b[i]) return true;
        const x = i % w;
        if ((x > 0 && b[i - 1]) || (x < w - 1 && b[i + 1]) || (i >= w && b[i - w]) || (i + w < w * h && b[i + w])) return true;
    }
    return false;
}

export function countPixels(mask: Uint8Array): number {
    let n = 0;
    for (let i = 0; i < mask.length; i++) n += mask[i];
    return n;
}

/** 부호 있는 넓이 — 이 모듈의 윤곽은 바깥 고리가 양수, 구멍이 음수 */
export function signedArea(ring: Ring): number {
    let s = 0;
    for (let i = 0, n = ring.length; i < n; i++) {
        const [ax, ay] = ring[i];
        const [bx, by] = ring[(i + 1) % n];
        s += ax * by - bx * ay;
    }
    return s / 2;
}

function inside(p: Point, ring: Ring): boolean {
    let r = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) r = !r;
    }
    return r;
}

/**
 * 마스크의 경계를 화소 모서리를 따라 고리로 잇는다.
 * 전경이 진행 방향의 오른쪽에 오도록 변을 만들어, 바깥 고리는 양의 넓이 · 구멍은 음의 넓이가 된다.
 * 대각선으로만 닿은 화소는 한 덩어리로 본다 (8방향 연결).
 */
function traceLoops(mask: Uint8Array, w: number, h: number): Ring[] {
    const W = w + 1;
    const sx: number[] = [], sy: number[] = [], ex: number[] = [], ey: number[] = [];
    const out = new Map<number, number[]>();
    const add = (ax: number, ay: number, bx: number, by: number) => {
        const k = sx.length;
        sx.push(ax); sy.push(ay); ex.push(bx); ey.push(by);
        const v = ay * W + ax;
        const list = out.get(v);
        if (list) list.push(k); else out.set(v, [k]);
    };
    const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (!mask[y * w + x]) continue;
            if (!at(x, y - 1)) add(x, y, x + 1, y);
            if (!at(x + 1, y)) add(x + 1, y, x + 1, y + 1);
            if (!at(x, y + 1)) add(x + 1, y + 1, x, y + 1);
            if (!at(x - 1, y)) add(x, y + 1, x, y);
        }
    }
    const used = new Uint8Array(sx.length);
    const loops: Ring[] = [];
    for (let e0 = 0; e0 < sx.length; e0++) {
        if (used[e0]) continue;
        const loop: Ring = [];
        let e = e0;
        while (!used[e]) {
            used[e] = 1;
            loop.push([sx[e], sy[e]]);
            const cand = out.get(ey[e] * W + ex[e]) ?? [];
            if (cand.length === 1) {
                e = cand[0];
                continue;
            }
            // 대각 접점: 왼쪽으로 꺾는다 (대각선 화소를 같은 고리로 잇는다)
            const dx = ex[e] - sx[e], dy = ey[e] - sy[e];
            const lx = dy, ly = -dx;
            e = cand.find((c) => ex[c] - sx[c] === lx && ey[c] - sy[c] === ly) ?? cand[0];
        }
        loops.push(loop);
    }
    return loops;
}

/** 한 직선 위의 중간 꼭짓점 빼기 */
function dropCollinear(ring: Ring): Ring {
    const n = ring.length;
    if (n < 4) return ring;
    const res: Ring = [];
    for (let i = 0; i < n; i++) {
        const [ax, ay] = ring[(i + n - 1) % n], [bx, by] = ring[i], [cx, cy] = ring[(i + 1) % n];
        if ((bx - ax) * (cy - by) - (by - ay) * (cx - bx) !== 0) res.push(ring[i]);
    }
    return res.length >= 3 ? res : ring;
}

function segDist(p: Point, a: Point, b: Point): number {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const qx = a[0] + t * dx - p[0], qy = a[1] + t * dy - p[1];
    return Math.sqrt(qx * qx + qy * qy);
}

function dp(points: Point[], eps: number): Point[] {
    if (points.length < 3) return points.slice();
    let idx = -1, max = 0;
    const a = points[0], b = points[points.length - 1];
    for (let i = 1; i < points.length - 1; i++) {
        const d = segDist(points[i], a, b);
        if (d > max) { max = d; idx = i; }
    }
    if (max <= eps) return [a, b];
    const left = dp(points.slice(0, idx + 1), eps);
    return left.slice(0, -1).concat(dp(points.slice(idx), eps));
}

/** 닫힌 고리 단순화 (더글러스-포이커). 첫 점과 가장 먼 점에서 둘로 나눠 처리한다 */
export function simplifyRing(ring: Ring, eps: number): Ring {
    const r = dropCollinear(ring);
    if (r.length <= 4 || eps <= 0) return r;
    let far = 0, max = -1;
    for (let i = 1; i < r.length; i++) {
        const d = (r[i][0] - r[0][0]) ** 2 + (r[i][1] - r[0][1]) ** 2;
        if (d > max) { max = d; far = i; }
    }
    const a = dp(r.slice(0, far + 1), eps);
    const b = dp(r.slice(far).concat([r[0]]), eps);
    const res = a.slice(0, -1).concat(b.slice(0, -1));
    return res.length >= 3 ? res : r;
}

/**
 * 구멍을 바깥 고리에 가는 틈(왕복 선분)으로 이어 고리 하나로 만든다.
 * 저장 형식(coco)은 고리 하나뿐이라 구멍을 따로 둘 수 없다. 칠하면 구멍이 그대로 비어 보인다.
 */
export function bridgeHoles(outer: Ring, holes: Ring[]): Ring {
    let ring = outer.slice();
    for (const hole of holes) {
        let bi = 0, bj = 0, best = Infinity;
        for (let i = 0; i < ring.length; i++) {
            for (let j = 0; j < hole.length; j++) {
                const d = (ring[i][0] - hole[j][0]) ** 2 + (ring[i][1] - hole[j][1]) ** 2;
                if (d < best) { best = d; bi = i; bj = j; }
            }
        }
        const around = hole.slice(bj).concat(hole.slice(0, bj));
        ring = ring.slice(0, bi + 1).concat(around, [hole[bj], ring[bi]], ring.slice(bi + 1));
    }
    return ring;
}

export interface TraceOptions {
    minArea?: number;
    simplify?: number;
}

/**
 * 마스크 → 덩어리마다 고리 하나 (구멍은 bridgeHoles 로 이어 붙임). 넓은 덩어리부터.
 * 작은 조각은 버리고 작은 구멍은 메운다.
 */
export function traceMask(mask: Uint8Array, w: number, h: number, opts: TraceOptions = {}): Ring[] {
    const minArea = opts.minArea ?? WAND_MIN_AREA;
    const eps = opts.simplify ?? WAND_SIMPLIFY;
    const loops = traceLoops(mask, w, h);
    const outers: { raw: Ring; area: number; holes: Ring[] }[] = [];
    const holes: { raw: Ring; area: number }[] = [];
    for (const loop of loops) {
        const a = signedArea(loop);
        if (a > 0) outers.push({ raw: loop, area: a, holes: [] });
        else holes.push({ raw: loop, area: -a });
    }
    outers.sort((p, q) => q.area - p.area);
    for (const hole of holes) {
        if (hole.area < minArea) continue;
        // 구멍 안쪽(진행 방향 왼쪽)의 화소 중심 하나로 어느 덩어리의 구멍인지 찾는다
        const [ax, ay] = hole.raw[0], [bx, by] = hole.raw[1];
        const dx = bx - ax, dy = by - ay;
        const p: Point = [(ax + bx) / 2 + dy * 0.5, (ay + by) / 2 - dx * 0.5];
        let owner: (typeof outers)[number] | undefined;
        for (const o of outers) if (o.area > hole.area && inside(p, o.raw) && (!owner || o.area < owner.area)) owner = o;
        owner?.holes.push(hole.raw);
    }
    return outers
        .filter((o) => o.area >= minArea)
        .map((o) => bridgeHoles(simplifyRing(o.raw, eps), o.holes.map((hl) => simplifyRing(hl, eps))));
}
