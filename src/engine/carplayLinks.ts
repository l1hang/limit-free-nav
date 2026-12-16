import type { LatLng } from '../types/nav';

function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent);
}

/**
 * 唤起高德地图驾车导航（iPhone 连接 CarPlay 时自动投屏车机大屏）
 */
export function openAmapDriveNavigation(target: LatLng, name: string): void {
  const [lng, lat] = target;
  const encodedName = encodeURIComponent(name);
  if (isIOSDevice()) {
    window.location.href = `iosamap://path?sourceApplication=limitfreenav&dlat=${lat}&dlon=${lng}&dname=${encodedName}&dev=0&t=0`;
    return;
  }
  // Android 或桌面端降级打开高德网页导航
  const androidScheme = `amapuri://route/plan/?sourceApplication=limitfreenav&dlat=${lat}&dlon=${lng}&dname=${encodedName}&dev=0&t=0`;
  const webFallback = `https://uri.amap.com/navigation?to=${lng},${lat},${encodedName}&mode=car&policy=1&src=limitfreenav&callnative=1`;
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
