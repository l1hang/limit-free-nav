import * as turf from '@turf/turf';
import { CHENGDU_AVOID_POLYGON_16 } from '../data/chengdu-limit-zone';
import type {
  LatLng,
  ParkingCandidate,
  PlacePoint,
  SpotKind,
  TransportPreference,
} from '../types/nav';
import {
  auditSpotSafety,
  computeBoundarySearchAnchors,
  computeRingBypassWaypoints,
  doesRouteCrossLimitZone,
  getDistanceToBoundaryMeters,
  isElevatedOrDangerousSpot,
  isInsideLimitZone,
} from './geoSafety';

const AVOID_POLYGON_PARAM = CHENGDU_AVOID_POLYGON_16.map(([lng, lat]) => `${lng},${lat}`).join(';');

function formatLoc([lng, lat]: LatLng): string {
  return `${lng.toFixed(6)},${lat.toFixed(6)}`;
}

function parseLoc(locStr: string): LatLng | null {
  if (!locStr || !locStr.includes(',')) return null;
  const [lngStr, latStr] = locStr.split(',');
  const lng = Number(lngStr);
  const lat = Number(latStr);
  if (Number.isNaN(lng) || Number.isNaN(lat)) return null;
  return [lng, lat];
}

function parsePolyline(polylineStr: string): LatLng[] {
  if (!polylineStr) return [];
  const points: LatLng[] = [];
  const raw = polylineStr.split(';');
  // 适度抽稀提升前端绘制流畅度
  const step = raw.length > 220 ? Math.ceil(raw.length / 220) : 1;
  for (let i = 0; i < raw.length; i += step) {
    const pt = parseLoc(raw[i]);
    if (pt) points.push(pt);
  }
  const last = parseLoc(raw[raw.length - 1]);
  if (last) points.push(last);
  return points;
}

/**
 * 成都网约车/快车费用估算（起步价 9 元含 2km，后续约 2.1 元/km + 时长费）
 */
function estimateChengduTaxiCost(distanceKm: number, durationMin: number): number {
  const base = 9;
  const distFee = Math.max(0, distanceKm - 2) * 2.1;
  const timeFee = Math.max(0, durationMin - 5) * 0.35;
  return Math.max(10, Math.round(base + distFee + timeFee));
}

// 全局轻量串行节流队列：严格控制高德免费 Web 服务 Key 在 <= 3 QPS，防止并发触发限流与边缘代理掉包
let amapQueueTail: Promise<void> = Promise.resolve();
let lastAmapRequestAt = 0;
const MIN_REQUEST_INTERVAL_MS = 260;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchAmapApi(path: string, params: Record<string, string>): Promise<any> {
  const query = new URLSearchParams(params).toString();
  const url = `/api/amap${path}?${query}`;

  const runWithRetry = async (): Promise<any> => {
    const maxAttempts = 3;
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const waitMs = Math.max(0, MIN_REQUEST_INTERVAL_MS - (Date.now() - lastAmapRequestAt));
      if (waitMs > 0) await sleep(waitMs);
      lastAmapRequestAt = Date.now();

      try {
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error(`高德接口请求异常 (${res.status})`);
        }
        const json = await res.json();
        // 针对高德免费 Key QPS 超限错误自动退避重试
        if (
          json?.status === '0' &&
          (json?.infocode === '10021' || String(json?.info || '').includes('CUQPS'))
        ) {
          throw new Error(`高德 QPS 限流 (${json.info})`);
        }
        return json;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error('高德接口网络异常');
        if (attempt < maxAttempts) {
          await sleep(420 * attempt);
        }
      }
    }
    throw lastError || new Error('高德接口请求失败');
  };

  // 将请求串行排队，杜绝并发打爆 3 QPS 上限
  const task = amapQueueTail.then(runWithRetry, runWithRetry);
  amapQueueTail = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}

/**
 * 成都目的地/起点关键词搜索联想
 */
export async function searchChengduPlaces(keyword: string): Promise<PlacePoint[]> {
  const q = keyword.trim();
  if (!q) return [];
  const data = await fetchAmapApi('/v3/assistant/inputtips', {
    keywords: q,
    city: '成都',
    citylimit: 'true',
    datatype: 'poi',
  });
  if (data.status !== '1' || !Array.isArray(data.tips)) return [];
  const results: PlacePoint[] = [];
  for (const tip of data.tips) {
    const loc = parseLoc(typeof tip.location === 'string' ? tip.location : '');
    if (!loc) continue;
    results.push({
      id: tip.id || `${tip.name}-${loc.join(',')}`,
      name: tip.name,
      address: typeof tip.address === 'string' ? tip.address : tip.district || '成都市',
      location: loc,
      district: typeof tip.district === 'string' ? tip.district : '',
    });
  }
  return results.slice(0, 8);
}

/**
 * 将浏览器原生 GPS 坐标（WGS-84）精准转换为高德 GCJ-02 坐标，消除中国大陆几百米偏移
 */
export async function convertGpsToGcj02(wgs84: LatLng): Promise<LatLng> {
  try {
    const data = await fetchAmapApi('/v3/assistant/coordinate/convert', {
      locations: formatLoc(wgs84),
      coordsys: 'gps',
    });
    if (data.status === '1' && typeof data.locations === 'string') {
      const parsed = parseLoc(data.locations.split(';')[0]);
      if (parsed) return parsed;
    }
  } catch {
    // 转换失败则退回原坐标
  }
  return wgs84;
}

/**
 * 高德 IP 定位兜底（当处于非 HTTPS 局域网或浏览器拒绝 GPS 授权时自动降级使用）
 */
export async function locateByAmapIp(): Promise<PlacePoint | null> {
  try {
    const data = await fetchAmapApi('/v3/ip', {});
    if (data.status === '1' && typeof data.rectangle === 'string' && data.rectangle.includes(';')) {
      const [p1, p2] = data.rectangle.split(';');
      const c1 = parseLoc(p1);
      const c2 = parseLoc(p2);
      if (c1 && c2) {
        const center: LatLng = [(c1[0] + c2[0]) / 2, (c1[1] + c2[1]) / 2];
        const city = typeof data.city === 'string' && data.city ? data.city : '成都市';
        const geo = await reverseGeocodePoint(center);
        return {
          id: `ip-${Date.now()}`,
          name: `${geo.name} (网络定位)`,
          address: `${city} · ${geo.address}`,
          location: center,
        };
      }
    }
  } catch {
    // 忽略 IP 定位异常
  }
  return null;
}

/**
 * 逆地理编码：用户自由点击地图时获取真实地名/路名
 */
export async function reverseGeocodePoint(location: LatLng): Promise<{ name: string; address: string }> {
  try {
    const data = await fetchAmapApi('/v3/geocode/regeo', {
      location: formatLoc(location),
      extensions: 'base',
      radius: '300',
    });
    if (data.status === '1' && data.regeocode) {
      const comp = data.regeocode.addressComponent || {};
      const street = comp.streetNumber?.street || comp.township || '';
      const district = comp.district || '';
      const formatted = data.regeocode.formatted_address || '自定义停靠点';
      const shortName = street ? `${district}${street}附近` : formatted.replace(/^四川省成都市/, '');
      return {
        name: shortName || '自定义停靠点',
        address: formatted.replace(/^四川省成都市/, ''),
      };
    }
  } catch {
    // 忽略逆地理异常
  }
  return { name: '地图自选停靠点', address: '成都市四环外自选坐标' };
}

/**
 * 调用高德驾车路径规划（支持避让成都四环限行区 + 自动绕城途经点兜底）
 * 严禁在避限模式下失败后静默画两点直线横穿限行区！
 */
async function requestDrivingPath(
  origin: LatLng,
  destination: LatLng,
  avoidLimitZone: boolean,
  waypoints: LatLng[] = [],
): Promise<{ ok: boolean; durationMin: number; distanceKm: number; polyline: LatLng[] }> {
  const params: Record<string, string> = {
    origin: formatLoc(origin),
    destination: formatLoc(destination),
    strategy: '0',
    extensions: 'base',
  };
  if (avoidLimitZone) {
    params.avoidpolygons = AVOID_POLYGON_PARAM;
  }
  if (waypoints.length > 0) {
    params.waypoints = waypoints.map((pt) => formatLoc(pt)).join(';');
  }

  try {
    const data = await fetchAmapApi('/v3/direction/driving', params);
    const path = data?.route?.paths?.[0];
    if (data.status === '1' && path) {
      const steps = Array.isArray(path.steps) ? path.steps : [];
      const fullPolylineStr = steps.map((s: any) => s.polyline).filter(Boolean).join(';');
      const polyline = parsePolyline(fullPolylineStr);
      if (polyline.length >= 2) {
        return {
          ok: true,
          durationMin: Math.max(3, Math.round(Number(path.duration || 0) / 60)),
          distanceKm: Number((Number(path.distance || 0) / 1000).toFixed(1)),
          polyline,
        };
      }
    }
  } catch {
    // 交由上层判定，绝不静默画穿区直线
  }

  return { ok: false, durationMin: 0, distanceKm: 0, polyline: [] };
}

async function planDrivingSegment(
  origin: LatLng,
  destination: LatLng,
  avoidLimitZone: boolean,
): Promise<{ ok: boolean; durationMin: number; distanceKm: number; polyline: LatLng[] }> {
  const first = await requestDrivingPath(origin, destination, avoidLimitZone);

  // 非避限段（例如停靠点 -> 目的地的打车估算）：失败时允许按距离估算，但 polyline 仍标记实况
  if (!avoidLimitZone) {
    if (first.ok) return first;
    const straightKm = turf.distance(turf.point(origin), turf.point(destination), { units: 'kilometers' });
    const estKm = Number((straightKm * 1.32).toFixed(1));
    return {
      ok: false,
      durationMin: Math.max(5, Math.round((estKm / 30) * 60)),
      distanceKm: estKm,
      polyline: [origin, destination],
    };
  }

  const originInside = isInsideLimitZone(origin);
  // 避限模式：若首次成功且 0 穿区（或起点本就在区内），直接返回
  if (first.ok && (!doesRouteCrossLimitZone(first.polyline) || originInside)) {
    return first;
  }

  // 若首次算路穿区或失败，自动计算四环外侧绕城中继途经点强制重算一次！
  if (!originInside) {
    const bypassWaypoints = computeRingBypassWaypoints(origin, destination);
    if (bypassWaypoints.length > 0) {
      const second = await requestDrivingPath(origin, destination, true, bypassWaypoints);
      if (second.ok && !doesRouteCrossLimitZone(second.polyline)) {
        return second;
      }
    }
  }

  // 仍无法保证 0 穿区：如实返回（若失败则 polyline 为空，交由 auditSpotSafety 拦截，绝不捏造穿区直线）
  return first;
}

/**
 * 专门用于“起点在四环外、目的地也在四环外”的场景：
 * 在限行/模拟限行开启时，校验并规划一条 0 穿区的绕城直达驾车路线，防止两地在对角线时直接穿城！
 */
export async function planDirectAvoidLimitRoute(
  origin: LatLng,
  destination: LatLng,
): Promise<{
  ok: boolean;
  durationMin: number;
  distanceKm: number;
  polyline: LatLng[];
  crossesLimitZone: boolean;
  originInsideLimitZone: boolean;
}> {
  const originInside = isInsideLimitZone(origin);
  const res = await planDrivingSegment(origin, destination, true);
  const crosses = res.polyline.length >= 2 ? doesRouteCrossLimitZone(res.polyline) : true;
  return {
    ok: res.ok && (!crosses || originInside),
    durationMin: res.durationMin,
    distanceKm: res.distanceKm,
    polyline: res.polyline,
    crossesLimitZone: crosses,
    originInsideLimitZone: originInside,
  };
}

/**
 * 调用高德公交/地铁路径规划（停靠点 -> 最终目的地）
 */
async function planMetroSegment(
  origin: LatLng,
  destination: LatLng,
): Promise<{
  durationMin: number | null;
  walkMeters: number | null;
  summary: string;
  costYuan: number;
  polyline: LatLng[];
}> {
  try {
    const data = await fetchAmapApi('/v3/direction/transit/integrated', {
      origin: formatLoc(origin),
      destination: formatLoc(destination),
      city: '成都',
      strategy: '0',
    });
    const transit = data?.route?.transits?.[0];
    if (data.status === '1' && transit) {
      const durationMin = Math.max(8, Math.round(Number(transit.duration || 0) / 60));
      const walkMeters = Math.round(Number(transit.walking_distance || 0));
      const costYuan = Math.max(2, Math.round(Number(transit.cost || 4)));

      const lineNames: string[] = [];
      const polyPoints: LatLng[] = [];
      for (const seg of transit.segments || []) {
        const busline = seg.bus?.buslines?.[0];
        if (busline?.name) {
          const cleanName = String(busline.name).replace(/\(.*?\)/g, '');
          lineNames.push(cleanName);
        }
        if (busline?.polyline) {
          polyPoints.push(...parsePolyline(busline.polyline));
        } else if (seg.walking?.steps) {
          for (const st of seg.walking.steps) {
            if (st.polyline) polyPoints.push(...parsePolyline(st.polyline));
          }
        }
      }

      const summary =
        lineNames.length > 0
          ? `${lineNames.slice(0, 2).join(' → ')} · 步行${walkMeters}m`
          : `公交/地铁直达 · 步行${walkMeters}m`;

      return {
        durationMin,
        walkMeters,
        summary,
        costYuan,
        polyline: polyPoints.length >= 2 ? polyPoints : [origin, destination],
      };
    }
  } catch {
    // 忽略公交失败
  }

  return {
    durationMin: null,
    walkMeters: null,
    summary: '附近暂无直达地铁，建议直接打车',
    costYuan: 0,
    polyline: [origin, destination],
  };
}

interface RawCandidate {
  id: string;
  name: string;
  address: string;
  location: LatLng;
  kind: SpotKind;
  tags: string[];
  parkingFeeEstimate: number;
}

/**
 * 核心召回：根据锚点同时召回【正规停车场】+【灵活临停参考点（非严管支路/商铺/社区外围）】
 */
async function recallBoundaryCandidates(
  origin: LatLng,
  destination: LatLng,
  preference: TransportPreference,
): Promise<RawCandidate[]> {
  const anchors = computeBoundarySearchAnchors(origin, destination);
  const rawPool = new Map<string, RawCandidate>();

  const pushPoi = (poi: any, kind: SpotKind) => {
    const loc = parseLoc(typeof poi.location === 'string' ? poi.location : '');
    if (!loc) return;
    const name = String(poi.name || '');
    const address = typeof poi.address === 'string' ? poi.address : poi.adname || '';

    // 第一道硬锁：严禁限行区内 + 严禁高架/立交/高速/收费站
    if (isInsideLimitZone(loc)) return;
    if (isElevatedOrDangerousSpot(name, address)) return;

    const distToBoundary = getDistanceToBoundaryMeters(loc);
    // 剔除极度擦边（< 80m）易被路口摄像头误抓拍的点
    if (distToBoundary < 80) return;

    const key = `${Math.round(loc[0] * 1000)}-${Math.round(loc[1] * 1000)}-${kind}`;
    if (rawPool.has(key)) return;

    const tags: string[] = [];
    let fee = kind === 'formal_parking' ? 8 : 0;

    if (kind === 'formal_parking') {
      if (name.includes('P+R') || name.includes('地铁') || name.includes('换乘')) {
        tags.push('地铁P+R');
        fee = 4;
      } else if (name.includes('商场') || name.includes('广场') || name.includes('天街') || name.includes('万达')) {
        tags.push('商场好停');
        fee = 6;
      } else if (name.includes('充电') || name.includes('超充')) {
        tags.push('含充电桩');
      } else {
        tags.push('正规车场');
      }
    } else {
      tags.push('灵活临停');
      tags.push('无道闸/支路参考');
      fee = 0;
    }

    rawPool.set(key, {
      id: poi.id || key,
      name,
      address: address || `${poi.adname || '成都市'}四环外`,
      location: loc,
      kind,
      tags,
      parkingFeeEstimate: fee,
    });
  };

  // 串行小并发请求各锚点，稳控 QPS
  for (const anchor of anchors.slice(0, 2)) {
    const keywordForFormal =
      preference === 'ev'
        ? '充电 停车场'
        : preference === 'metro'
          ? '地铁 停车场'
          : '停车场';

    try {
      // 1) 召回正规停车场（150900）
      const formalData = await fetchAmapApi('/v3/place/around', {
        location: formatLoc(anchor),
        keywords: keywordForFormal,
        types: '150900',
        radius: '2500',
        offset: '8',
        sortrule: 'distance',
      });
      if (formalData.status === '1' && Array.isArray(formalData.pois)) {
        for (const p of formalData.pois) pushPoi(p, 'formal_parking');
      }
    } catch {
      // 单个锚点失败不影响整体
    }

    try {
      // 2) 召回“灵活临停参考点”：社区门口、商业街、产业园区等非主干道地面空地（绝不死脑筋只找道闸车场）
      const flexData = await fetchAmapApi('/v3/place/around', {
        location: formatLoc(anchor),
        keywords: '商业街|生活广场|产业园|小区',
        types: '060100|120300|120200',
        radius: '2000',
        offset: '6',
        sortrule: 'distance',
      });
      if (flexData.status === '1' && Array.isArray(flexData.pois)) {
        for (const p of flexData.pois.slice(0, 4)) {
          pushPoi(
            {
              ...p,
              name: `${p.name}外围支路(灵活临停)`,
            },
            'flexible_curb',
          );
        }
      }
    } catch {
      // 忽略灵活点召回异常
    }
  }

  // 按到终点直线距离粗排，兼顾正规车场与灵活临停点的配比，取前 6 个做精细双段算路
  const all = Array.from(rawPool.values()).sort((a, b) => {
    const da = turf.distance(turf.point(a.location), turf.point(destination));
    const db = turf.distance(turf.point(b.location), turf.point(destination));
    return da - db;
  });

  const formals = all.filter((i) => i.kind === 'formal_parking');
  const flexes = all.filter((i) => i.kind === 'flexible_curb');

  if (preference === 'flexible') {
    return [...flexes.slice(0, 2), ...formals.slice(0, 2)];
  }
  return [...formals.slice(0, 3), ...flexes.slice(0, 1)];
}

/**
 * 为单个候选停靠点（或用户在地图上自由点的位置）执行完整双段算路 + 三道锁安全体检
 */
export async function evaluateSingleSpot(params: {
  id: string;
  name: string;
  address: string;
  location: LatLng;
  kind: SpotKind;
  tags: string[];
  parkingFeeEstimate: number;
  origin: LatLng;
  destination: LatLng;
  preference: TransportPreference;
  avoidLimitZone: boolean;
}): Promise<ParkingCandidate> {
  // 第一段：驾车（起点 -> 停靠点，强制避让成都四环）
  const drive = await planDrivingSegment(params.origin, params.location, params.avoidLimitZone);
  // 第二段（打车）：停靠点 -> 最终目的地（打车不受本车限行约束，直接走最短路）
  const taxiDrive = await planDrivingSegment(params.location, params.destination, false);
  const taxiCostYuan = estimateChengduTaxiCost(taxiDrive.distanceKm, taxiDrive.durationMin);
  // 第二段（地铁/公交）：停靠点 -> 最终目的地
  const metro = await planMetroSegment(params.location, params.destination);

  const originInsideLimitZone = isInsideLimitZone(params.origin);
  const safety = auditSpotSafety({
    name: params.name,
    address: params.address,
    location: params.location,
    kind: params.kind,
    routePolyline: drive.polyline,
    originInsideLimitZone,
  });

  const useMetro =
    params.preference === 'metro' && metro.durationMin !== null;
  const activeHandoffMode: 'taxi' | 'metro' = useMetro ? 'metro' : 'taxi';

  const handoffDuration = useMetro ? (metro.durationMin as number) : taxiDrive.durationMin;
  const handoffCost = useMetro ? metro.costYuan : taxiCostYuan;

  let highlightBadge = '🚕 打车顺路';
  if (params.kind === 'custom_pin') {
    highlightBadge = '📍 地图自选点';
  } else if (params.kind === 'flexible_curb') {
    highlightBadge = '💡 灵活临停';
  } else if (useMetro) {
    highlightBadge = '🚇 地铁直达';
  } else if (params.preference === 'cheap') {
    highlightBadge = '💰 停车省钱';
  } else if (params.preference === 'ev') {
    highlightBadge = '⚡ 充电友好';
  }

  return {
    id: params.id,
    name: params.name,
    address: params.address,
    location: params.location,
    kind: params.kind,
    tags: params.tags,
    driveDurationMin: drive.durationMin,
    driveDistanceKm: drive.distanceKm,
    drivePolyline: drive.polyline,
    taxiDurationMin: taxiDrive.durationMin,
    taxiDistanceKm: taxiDrive.distanceKm,
    taxiCostYuan,
    metroDurationMin: metro.durationMin,
    metroWalkMeters: metro.walkMeters,
    metroSummary: metro.summary,
    metroCostYuan: metro.costYuan,
    transitPolyline: useMetro ? metro.polyline : taxiDrive.polyline,
    parkingFeeEstimate: params.parkingFeeEstimate,
    totalDurationMin: drive.durationMin + handoffDuration,
    totalCostYuan: params.parkingFeeEstimate + handoffCost,
    activeHandoffMode,
    safety,
    highlightBadge,
  };
}

/**
 * 一键规划成都限行边界智停方案（返回排序后的推荐列表）
 */
export async function planLimitFreeOptions(params: {
  origin: LatLng;
  destination: LatLng;
  preference: TransportPreference;
  avoidLimitZone: boolean;
}): Promise<ParkingCandidate[]> {
  const recalled = await recallBoundaryCandidates(
    params.origin,
    params.destination,
    params.preference,
  );

  const evaluated: ParkingCandidate[] = [];
  // 严格串行逐个精细算路，配合全局 260ms 节流队列，彻底避免高德 3 QPS 免费 Key 限流与 EdgeOne 丢包
  for (const item of recalled) {
    const res = await evaluateSingleSpot({
      ...item,
      origin: params.origin,
      destination: params.destination,
      preference: params.preference,
      avoidLimitZone: params.avoidLimitZone,
    });
    evaluated.push(res);
  }

  // 过滤掉明确高危点（区内或高架），按偏好排序
  // 核心排序原则：优先保证 0 穿区，且优先把【下车接驳段（停靠点→目的地）】压到最短最省钱！
  const valid = evaluated.filter((c) => c.safety.level !== 'danger');

  valid.sort((a, b) => {
    // 0 穿区永远优先于擦边路线
    if (a.safety.routeCrossesLimitZone !== b.safety.routeCrossesLimitZone) {
      return a.safety.routeCrossesLimitZone ? 1 : -1;
    }
    if (params.preference === 'flexible') {
      if (a.kind !== b.kind) return a.kind === 'flexible_curb' ? -1 : 1;
      return a.taxiDistanceKm - b.taxiDistanceKm;
    }
    if (params.preference === 'cheap') {
      return a.totalCostYuan - b.totalCostYuan;
    }
    if (params.preference === 'metro') {
      const ma = a.metroDurationMin ?? 999;
      const mb = b.metroDurationMin ?? 999;
      return ma - mb;
    }
    // 默认 taxi 打车优先：重点优化下车后的打车时间与费用（离目的地越近越好）+ 兼顾总耗时
    const scoreA = a.taxiDurationMin * 2.2 + a.taxiCostYuan * 0.8 + a.driveDurationMin * 0.5;
    const scoreB = b.taxiDurationMin * 2.2 + b.taxiCostYuan * 0.8 + b.driveDurationMin * 0.5;
    return scoreA - scoreB;
  });

  return valid;
}
