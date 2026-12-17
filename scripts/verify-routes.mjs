/**
 * Limit-Free Nav（限行智停）自动化质量与避限回归测试脚本
 * 用法：
 *   node scripts/verify-routes.mjs          # 使用本地 .env.local 密钥直连高德验证算法与避限算路
 *   node scripts/verify-routes.mjs --prod   # 直打线上 https://nav.l1hang.top/api/amap 回归验证边缘代理
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as turf from '@turf/turf';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const useProd = process.argv.includes('--prod');

// 成都四环（G4202）精准闭合多边形（与 src/data/chengdu-limit-zone.ts 保持一致）
const CHENGDU_FOURTH_RING_POLYGON = [
  [104.07628, 30.78447], [104.10467, 30.78563], [104.12974, 30.77624], [104.16104, 30.76210],
  [104.19899, 30.72814], [104.20583, 30.67226], [104.20761, 30.65989], [104.20531, 30.62930],
  [104.20602, 30.61583], [104.18219, 30.59345], [104.16650, 30.57595], [104.14145, 30.56994],
  [104.11006, 30.56812], [104.09365, 30.56866], [104.07228, 30.56963], [104.05628, 30.57190],
  [104.04579, 30.57200], [104.03121, 30.57375], [104.01293, 30.58438], [103.99302, 30.58613],
  [103.97461, 30.59554], [103.95133, 30.60801], [103.94735, 30.61465], [103.93943, 30.64822],
  [103.93352, 30.67727], [103.93283, 30.69156], [103.93466, 30.71777], [103.93900, 30.74370],
  [103.94340, 30.75129], [103.96373, 30.77291], [104.00890, 30.78057], [104.05097, 30.78165],
  [104.05880, 30.78467], [104.07628, 30.78447],
];

const CHENGDU_AVOID_POLYGON_16 = [
  [104.0763, 30.7700], [104.1260, 30.7610], [104.1550, 30.7470], [104.1860, 30.7180],
  [104.1920, 30.6720], [104.1920, 30.6190], [104.1580, 30.5860], [104.1100, 30.5810],
  [104.0723, 30.5820], [104.0458, 30.5840], [103.9970, 30.5970], [103.9630, 30.6160],
  [103.9470, 30.6770], [103.9470, 30.7160], [103.9560, 30.7430], [104.0110, 30.7680],
];

const limitPolygon = turf.polygon([CHENGDU_FOURTH_RING_POLYGON]);
const limitRingLine = turf.lineString(CHENGDU_FOURTH_RING_POLYGON);
const strictInnerPolygon = turf.buffer(limitPolygon, -0.35, { units: 'kilometers' }) || limitPolygon;
const AVOID_PARAM = CHENGDU_AVOID_POLYGON_16.map(([lng, lat]) => `${lng},${lat}`).join(';');

const isInsideLimitZone = (pt) => turf.booleanPointInPolygon(turf.point(pt), limitPolygon);
const doesRouteCrossLimitZone = (pts) => pts.length < 2 || turf.booleanIntersects(turf.lineString(pts), strictInnerPolygon);

function computeRingBypassWaypoints(origin, target) {
  const ring = CHENGDU_FOURTH_RING_POLYGON.slice(0, -1);
  const center = turf.centerOfMass(limitPolygon);
  const findNearestIdx = (pt) => {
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

  return midIndices
    .map((idx) => {
      const basePt = ring[idx];
      const bearingOut = turf.bearing(center, turf.point(basePt));
      return turf.destination(turf.point(basePt), 0.25, bearingOut, { units: 'kilometers' }).geometry.coordinates;
    })
    .filter((pt) => !isInsideLimitZone(pt));
}

function getApiKey() {
  if (useProd) return '';
  const envPath = path.join(rootDir, '.env.local');
  if (!fs.existsSync(envPath)) {
    throw new Error('未找到 .env.local，请配置 AMAP_WEB_SERVICE_KEY 或使用 --prod 模式');
  }
  const content = fs.readFileSync(envPath, 'utf8');
  const match = content.match(/AMAP_WEB_SERVICE_KEY=(.+)/);
  if (!match) throw new Error('.env.local 中未找到 AMAP_WEB_SERVICE_KEY');
  return match[1].trim();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callAmap(apiPath, params, apiKey) {
  const sp = new URLSearchParams(params);
  if (!useProd) sp.set('key', apiKey);
  const base = useProd ? 'https://nav.l1hang.top/api/amap' : 'https://restapi.amap.com';
  const url = `${base}${apiPath}?${sp.toString()}`;

  for (let attempt = 1; attempt <= 3; attempt++) {
    await sleep(300);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.status === '0' && String(json.info || '').includes('CUQPS')) {
        throw new Error(`QPS限流: ${json.info}`);
      }
      return json;
    } catch (e) {
      if (attempt === 3) throw e;
      await sleep(500 * attempt);
    }
  }
}

let passed = 0;
let failed = 0;

function assert(cond, label, detail = '') {
  if (cond) {
    passed++;
    console.log(`  ✅ ${label}${detail ? ` (${detail})` : ''}`);
  } else {
    failed++;
    console.error(`  ❌ ${label}${detail ? ` (${detail})` : ''}`);
  }
}

async function main() {
  console.log(`\n🧪 Limit-Free Nav 自动化质量回归测试 [${useProd ? '线上 EdgeOne 代理模式' : '本地直连高德模式'}]\n`);

  // 1. 地理围栏单元测试
  console.log('1️⃣ 地理围栏边界校验');
  const insidePoints = [
    ['成都太古里', [104.0815, 30.6512]],
    ['高新区金融城', [104.0695, 30.5818]],
    ['天府广场', [104.0658, 30.6574]],
    ['宽窄巷子', [104.0538, 30.6635]],
  ];
  for (const [name, pt] of insidePoints) {
    assert(isInsideLimitZone(pt) === true, `${name} 位于四环限行区内`);
  }

  const outsidePoints = [
    ['郫都·犀浦（绕城外）', [103.9025, 30.7288]],
    ['天府新区·华阳（绕城外）', [104.0682, 30.4525]],
    ['温江·光华新城（绕城外）', [103.8615, 30.6785]],
    ['龙泉驿·大面（绕城外）', [104.2485, 30.5765]],
  ];
  for (const [name, pt] of outsidePoints) {
    assert(isInsideLimitZone(pt) === false, `${name} 位于四环限行区外`);
  }

  // 2. 穿区直线拦截校验
  console.log('\n2️⃣ 穿区直线拦截校验');
  assert(
    doesRouteCrossLimitZone([[104.0682, 30.4525], [104.0762, 30.7950]]) === true,
    '南北直穿限行区两点直线必须被检测为穿区',
  );
  assert(
    doesRouteCrossLimitZone([]) === true,
    '空轨迹必须被判定为不安全（防止静默放行）',
  );

  // 3. 工程安全与合规静态检查
  console.log('\n3️⃣ 工程规范与部署避坑静态检查');
  assert(!fs.existsSync(path.join(rootDir, '.nvmrc')), '根目录不存在精确小版本 .nvmrc（防 EdgeOne 构建报错）');
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  assert(pkg.author === '我一枪不开 (l1hang)', 'package.json 作者署名符合作品集规范');
  const cssContent = fs.readFileSync(path.join(rootDir, 'src/index.css'), 'utf8');
  assert(
    cssContent.includes('safe-area-inset-top') &&
      cssContent.includes('safe-area-inset-bottom') &&
      cssContent.includes('100dvh'),
    '已配置 iOS 刘海屏/灵动岛与底部小黑条安全区适配 (safe-area-inset + 100dvh)',
  );

  // 4. 真实多方向高德避限算路回归测试（含对角线四环外直达 + 绕城外锚点泊车）
  console.log('\n4️⃣ 真实多方向高德避限算路回归（要求 100% 成功且 0 穿区）');
  const apiKey = getApiKey();
  const routeCases = [
    { name: '南(华阳) → 北(三河场外侧泊车)', o: [104.0682, 30.4525], d: [104.1350, 30.7900] },
    { name: '西南(双流) → 东北(青龙场外侧泊车)', o: [103.9800, 30.5600], d: [104.2150, 30.7350] },
    { name: '西(犀浦) → 东(龙泉大面外侧)', o: [103.9025, 30.7288], d: [104.2485, 30.5765] },
    { name: '西(温江) → 南(天府收费站外侧)', o: [103.8615, 30.6785], d: [104.0723, 30.5560] },
    { name: '东(龙泉) → 西北(犀浦外侧)', o: [104.2485, 30.5765], d: [103.9300, 30.7550] },
    { name: '北(新都外) → 南(华阳外侧对角线直达)', o: [104.1100, 30.8150], d: [104.0682, 30.4525] },
  ];

  for (const c of routeCases) {
    let data = await callAmap(
      '/v3/direction/driving',
      {
        origin: c.o.join(','),
        destination: c.d.join(','),
        strategy: '0',
        extensions: 'base',
        avoidpolygons: AVOID_PARAM,
      },
      apiKey,
    );
    let pathObj = data?.route?.paths?.[0];
    let pts = pathObj
      ? pathObj.steps.flatMap((s) => s.polyline.split(';').map((p) => p.split(',').map(Number)))
      : [];
    let usedBypass = false;

    if (!pathObj || doesRouteCrossLimitZone(pts)) {
      const wps = computeRingBypassWaypoints(c.o, c.d);
      if (wps.length > 0) {
        usedBypass = true;
        data = await callAmap(
          '/v3/direction/driving',
          {
            origin: c.o.join(','),
            destination: c.d.join(','),
            strategy: '0',
            extensions: 'base',
            avoidpolygons: AVOID_PARAM,
            waypoints: wps.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join(';'),
          },
          apiKey,
        );
        pathObj = data?.route?.paths?.[0];
        pts = pathObj
          ? pathObj.steps.flatMap((s) => s.polyline.split(';').map((p) => p.split(',').map(Number)))
          : [];
      }
    }

    const ok = data?.status === '1' && pts.length >= 2 && !doesRouteCrossLimitZone(pts);
    const km = pathObj ? `${(Number(pathObj.distance) / 1000).toFixed(1)}km` : '无路线';
    assert(ok, `${c.name} 0穿区`, `${km}${usedBypass ? ' · 触发绕城途经点兜底' : ''}`);
  }

  console.log(`\n📊 测试汇总：通过 ${passed} 项，失败 ${failed} 项\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('❌ 测试执行异常:', err);
  process.exit(1);
});
