import * as turf from '@turf/turf';
import { CHENGDU_FOURTH_RING_POLYGON } from '../data/chengdu-limit-zone';
import type { LatLng, SafetyAudit, SpotKind } from '../types/nav';

const limitPolygon = turf.polygon([CHENGDU_FOURTH_RING_POLYGON]);
const limitRingLine = turf.lineString(CHENGDU_FOURTH_RING_POLYGON);

/**
 * 严禁作为停车点的高危关键词（彻底消灭“高架桥上停车”）
 */
const FORBIDDEN_ROAD_KEYWORDS = [
  '高架',
  '立交',
  '匝道',
  '高速',
  '快速路',
  '隧道',
  '大桥',
  '跨线桥',
  '环线',
  '绕城',
  '收费站',
  '服务区',
  '加油站入口',
  '应急车道',
];

/**
 * 判断某坐标是否位于成都四环限行区内
 */
export function isInsideLimitZone(point: LatLng): boolean {
  return turf.booleanPointInPolygon(turf.point(point), limitPolygon);
}

/**
 * 计算某点到限行红线的精确距离（单位：米）
 * 返回正数表示在限行区外安全距离，负数表示深入限行区内的距离
 */
export function getDistanceToBoundaryMeters(point: LatLng): number {
  const pt = turf.point(point);
  const km = turf.pointToLineDistance(pt, limitRingLine, { units: 'kilometers' });
  const meters = Math.round(km * 1000);
  return isInsideLimitZone(point) ? -meters : meters;
}

/**
 * 检测名称/地址是否命中高架、立交、高速等不可停车路段
 */
export function isElevatedOrDangerousSpot(name: string, address: string = ''): boolean {
  const text = `${name} ${address}`;
  return FORBIDDEN_ROAD_KEYWORDS.some((kw) => text.includes(kw));
}

/**
 * 检测驾车路线折线是否穿越成都限行区
 * 绕城高速（G4202）主线与互通立交匝道本身不限行，内缩 350m 作为实际穿区判定区，避免绕城高速被误判穿区
 */
const strictInnerPolygon = turf.buffer(limitPolygon, -0.35, { units: 'kilometers' }) || limitPolygon;

export function doesRouteCrossLimitZone(polyline: LatLng[]): boolean {
  if (polyline.length < 2) return false;
  try {
    const line = turf.lineString(polyline);
    return turf.booleanIntersects(line, strictInnerPolygon);
  } catch {
    return false;
  }
}

/**
 * 目的地优先边界锚定法：
 * 核心原则：让限行车沿着四环/绕城高速绕到【离目的地最近】的限行区外侧再停车，
 * 绝不在出发地附近就让用户下车打几十块钱的车横穿市区！
 */
export function computeBoundarySearchAnchors(_origin: LatLng, destination: LatLng): LatLng[] {
  const anchors: LatLng[] = [];
  const center = turf.centerOfMass(limitPolygon);

  const pushExtrudedAnchor = (boundaryPt: LatLng, offsetKm: number) => {
    const bearingOutward = turf.bearing(center, turf.point(boundaryPt));
    const extruded = turf.destination(turf.point(boundaryPt), offsetKm, bearingOutward, {
      units: 'kilometers',
    });
    const coords = extruded.geometry.coordinates as LatLng;
    if (!isInsideLimitZone(coords)) {
      anchors.push(coords);
    }
  };

  try {
    // 核心锚点 1：目的地到成都四环红线的几何最近点，向外推 650m（下车打车/坐车到目的地最近！）
    const nearest = turf.nearestPointOnLine(limitRingLine, turf.point(destination));
    const nearestCoord = nearest.geometry.coordinates as LatLng;
    pushExtrudedAnchor(nearestCoord, 0.65);

    // 核心锚点 2：同一方向再外推 1.4km（覆盖紧邻绕城外侧的成熟社区、商场和正规停车场）
    pushExtrudedAnchor(nearestCoord, 1.45);
  } catch {
    // 忽略几何异常
  }

  if (anchors.length === 0) {
    pushExtrudedAnchor(CHENGDU_FOURTH_RING_POLYGON[0], 0.8);
  }

  return anchors.slice(0, 2);
}

/**
 * 当直算 avoidpolygons 仍出现穿区或极窄切角时，自动在成都四环外侧计算 1 个顺/逆时针中继途经点，
 * 强迫高德沿着 G4202 绕城高速外侧绕行（彻底解决对角线穿城问题）
 */
export function computeRingBypassWaypoints(origin: LatLng, target: LatLng): LatLng[] {
  const ring = CHENGDU_FOURTH_RING_POLYGON.slice(0, -1); // 33 个不重复节点
  const center = turf.centerOfMass(limitPolygon);

  const findNearestIdx = (pt: LatLng): number => {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const d = turf.distance(turf.point(pt), turf.point(ring[i]));
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const startIdx = findNearestIdx(origin);
  const endIdx = findNearestIdx(target);
  const n = ring.length;
  const cwSteps = (endIdx - startIdx + n) % n;
  const ccwSteps = (startIdx - endIdx + n) % n;

  const isClockwise = cwSteps <= ccwSteps;
  const totalSteps = isClockwise ? cwSteps : ccwSteps;
  if (totalSteps < 3) return [];

  const stepDir = isClockwise ? 1 : -1;
  const midIndices =
    totalSteps >= 10
      ? [
          (startIdx + stepDir * Math.round(totalSteps * 0.35) + n) % n,
          (startIdx + stepDir * Math.round(totalSteps * 0.68) + n) % n,
        ]
      : [(startIdx + stepDir * Math.round(totalSteps * 0.5) + n) % n];

  const waypoints: LatLng[] = [];
  for (const idx of midIndices) {
    const basePt = ring[idx];
    const bearingOut = turf.bearing(center, turf.point(basePt));
    // 紧贴绕城高速主线外侧 250m（既在绕城高速/辅道通行区，又绝不进入四环内）
    const outerPt = turf.destination(turf.point(basePt), 0.25, bearingOut, {
      units: 'kilometers',
    }).geometry.coordinates as LatLng;
    if (!isInsideLimitZone(outerPt)) {
      waypoints.push(outerPt);
    }
  }
  return waypoints;
}

/**
 * 从已验证 0 穿区的驾车折线中提取 1~2 个落在限行区外侧的代表性途经点，
 * 用于唤起高德 App / CarPlay 时强制引导沿绕城绕行
 */
export function extractSafeWaypointsForCarPlay(polyline: LatLng[]): LatLng[] {
  if (polyline.length < 12) return [];
  const candidateFractions = polyline.length > 60 ? [0.35, 0.68] : [0.5];
  const result: LatLng[] = [];

  for (const frac of candidateFractions) {
    const idx = Math.min(polyline.length - 2, Math.max(1, Math.floor(polyline.length * frac)));
    const pt = polyline[idx];
    if (!isInsideLimitZone(pt)) {
      result.push(pt);
    }
  }
  return result;
}

/**
 * 防坑“三道锁”综合安全体检
 */
export function auditSpotSafety(params: {
  name: string;
  address: string;
  location: LatLng;
  kind: SpotKind;
  routePolyline: LatLng[];
  originInsideLimitZone?: boolean;
}): SafetyAudit {
  const inside = isInsideLimitZone(params.location);
  const distMeters = getDistanceToBoundaryMeters(params.location);
  const elevated = isElevatedOrDangerousSpot(params.name, params.address);
  const hasValidRoute = params.routePolyline.length >= 2;
  const crosses = hasValidRoute ? doesRouteCrossLimitZone(params.routePolyline) : true;

  const badges: string[] = [];

  if (inside) {
    return {
      level: 'danger',
      insideLimitZone: true,
      distanceToBoundaryMeters: distMeters,
      routeCrossesLimitZone: true,
      isElevatedOrExpressway: elevated,
      badges: ['位于限行区内', '易触发违章抓拍'],
      warningText: '该位置在成都四环限行区内，限行时段驶入将面临扣分罚款，建议点选红线外侧区域。',
    };
  }

  if (elevated) {
    return {
      level: 'danger',
      insideLimitZone: false,
      distanceToBoundaryMeters: distMeters,
      routeCrossesLimitZone: crosses,
      isElevatedOrExpressway: true,
      badges: ['疑似高架/快速路', '禁止停车'],
      warningText: '该点位疑似位于高架、立交或高速路段，已自动拦截防坑。',
    };
  }

  // 第三道硬锁：当起点在限行区外时，驾车路线绝不允许穿越限行区（直接判 danger 拦截！）
  if (!hasValidRoute || (crosses && !params.originInsideLimitZone)) {
    return {
      level: 'danger',
      insideLimitZone: false,
      distanceToBoundaryMeters: distMeters,
      routeCrossesLimitZone: true,
      isElevatedOrExpressway: false,
      badges: ['驾车路线穿区', '已自动拦截'],
      warningText: !hasValidRoute
        ? '高德避限算路暂未返回有效轨迹，为防止误导已自动拦截。'
        : '检测到该停靠点的驾车路线穿越了成都四环限行区，已自动拦截防违章。',
    };
  }

  if (params.kind === 'formal_parking') {
    badges.push('已避高架');
  } else if (params.kind === 'flexible_curb') {
    badges.push('灵活临停参考');
  } else {
    badges.push('自选红线外');
  }

  badges.push(`距红线 ${distMeters}m`);

  if (crosses && params.originInsideLimitZone) {
    badges.push('当前起点在区内');
  } else {
    badges.push('0 穿区');
  }

  // 判定安全级别：距红线 < 180m 或 灵活临停 或 起点本就在区内 -> caution；其余 -> safe
  let level: SafetyAudit['level'] = 'safe';
  let warningText: string | undefined;

  if (crosses && params.originInsideLimitZone) {
    level = 'caution';
    warningText = '你的当前出发位置已在四环限行区内，请尽量在非限行时段驶出，或就近停靠后改乘公共交通。';
  } else if (distMeters < 180) {
    level = 'caution';
    warningText = `该点紧贴限行边界（仅 ${distMeters}m），注意路口限行提示牌，避免误入抓拍区。`;
  } else if (params.kind === 'flexible_curb') {
    level = 'caution';
    warningText = '非封闭式停车场（社区/商铺外围支路参考），停车时请现场留意禁停标识与画线车位。';
  }

  return {
    level,
    insideLimitZone: false,
    distanceToBoundaryMeters: distMeters,
    routeCrossesLimitZone: crosses,
    isElevatedOrExpressway: false,
    badges,
    warningText,
  };
}
