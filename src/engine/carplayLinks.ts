import type { LatLng } from '../types/nav';

function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent);
}

/**
 * 唤起高德地图驾车导航（iPhone 连接 CarPlay 时自动投屏车机大屏）
 * 支持自动注入 1~2 个成都四环外安全绕城途经点，防止模拟限行或未开启避限时高德 App 直接穿城
 */
export function openAmapDriveNavigation(
  target: LatLng,
  name: string,
  waypoints: LatLng[] = [],
): void {
  const [lng, lat] = target;
  const encodedName = encodeURIComponent(name);

  // 高德网页 URI 支持 via=lng,lat,名称|lng,lat,名称
  const viaWebParam =
    waypoints.length > 0
      ? `&via=${waypoints
          .slice(0, 2)
          .map(([wlng, wlat], idx) => `${wlng.toFixed(6)},${wlat.toFixed(6)},${encodeURIComponent(`绕城避限点${idx + 1}`)}`)
          .join('|')}`
      : '';

  // 高德 iOS/Android URL Scheme：存在途经点时附加 vian/vialat/vialon（高德标准单途经点参数）
  const firstVia = waypoints[0];
  const viaAppParam = firstVia
    ? `&vian=1&vialat=${firstVia[1].toFixed(6)}&vialon=${firstVia[0].toFixed(6)}&vianame=${encodeURIComponent('四环外避限绕行点')}`
    : '';

  if (isIOSDevice()) {
    window.location.href = `iosamap://path?sourceApplication=limitfreenav&dlat=${lat}&dlon=${lng}&dname=${encodedName}${viaAppParam}&dev=0&t=0`;
    return;
  }
  // Android 或桌面端降级打开高德网页导航
  const androidScheme = `amapuri://route/plan/?sourceApplication=limitfreenav&dlat=${lat}&dlon=${lng}&dname=${encodedName}${viaAppParam}&dev=0&t=0`;
  const webFallback = `https://uri.amap.com/navigation?to=${lng},${lat},${encodedName}${viaWebParam}&mode=car&policy=1&src=limitfreenav&callnative=1`;
  if (/Android/i.test(navigator.userAgent)) {
    window.location.href = androidScheme;
    setTimeout(() => {
      window.open(webFallback, '_blank');
    }, 1200);
  } else {
    window.open(webFallback, '_blank');
  }
}

/**
 * 唤起 Apple 原生地图驾车导航（中国大陆同为 GCJ-02 坐标系，连接 CarPlay 直接接管）
 */
export function openAppleMapsDriveNavigation(target: LatLng, name: string): void {
  const [lng, lat] = target;
  const encodedName = encodeURIComponent(name);
  window.location.href = `maps://?daddr=${lat},${lng}&q=${encodedName}&dirflg=d`;
}

/**
 * 唤起第二段接驳：高德一键打车 / 公共交通指引
 */
export function openAmapHandoff(
  origin: LatLng,
  destination: LatLng,
  destName: string,
  mode: 'taxi' | 'metro',
): void {
  const [slng, slat] = origin;
  const [dlng, dlat] = destination;
  const encodedDest = encodeURIComponent(destName);

  if (mode === 'metro') {
    if (isIOSDevice()) {
      window.location.href = `iosamap://path?sourceApplication=limitfreenav&slat=${slat}&slon=${slng}&dlat=${dlat}&dlon=${dlng}&dname=${encodedDest}&dev=0&t=1`;
      return;
    }
    window.open(
      `https://uri.amap.com/navigation?from=${slng},${slat},停靠点&to=${dlng},${dlat},${encodedDest}&mode=bus&src=limitfreenav&callnative=1`,
      '_blank',
    );
    return;
  }

  // 打车模式：唤起高德打车 / 网页打车入口
  if (isIOSDevice()) {
    window.location.href = `iosamap://ridehailing?sourceApplication=limitfreenav&slat=${slat}&slon=${slng}&dlat=${dlat}&dlon=${dlng}&dname=${encodedDest}&dev=0`;
    return;
  }
  window.open(
    `https://uri.amap.com/navigation?from=${slng},${slat},停靠点&to=${dlng},${dlat},${encodedDest}&mode=car&src=limitfreenav&callnative=1`,
    '_blank',
  );
}
