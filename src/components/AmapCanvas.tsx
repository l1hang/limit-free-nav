import { useEffect, useRef, useState } from 'react';
import { CHENGDU_FOURTH_RING_POLYGON } from '../data/chengdu-limit-zone';
import type { LatLng, ParkingCandidate, PlacePoint } from '../types/nav';

declare global {
  interface Window {
    _AMapSecurityConfig?: {
      securityJsCode: string;
    };
    AMap?: any;
  }
}

interface AmapCanvasProps {
  theme: 'light' | 'dark';
  origin: PlacePoint;
  destination: PlacePoint | null;
  candidates: ParkingCandidate[];
  selectedId: string | null;
  directRoutePolyline?: LatLng[];
  pickMode: boolean;
  onSelectCandidate: (id: string) => void;
  onMapPickLocation: (loc: LatLng) => void;
}

let amapLoaderPromise: Promise<any> | null = null;

function loadAmapScript(): Promise<any> {
  if (window.AMap) return Promise.resolve(window.AMap);
  if (amapLoaderPromise) return amapLoaderPromise;

  const key = import.meta.env.VITE_AMAP_JS_KEY;
  const securityJsCode = import.meta.env.VITE_AMAP_SECURITY_CODE;

  amapLoaderPromise = new Promise((resolve, reject) => {
    if (!key) {
      reject(new Error('未配置 VITE_AMAP_JS_KEY'));
      return;
    }
    window._AMapSecurityConfig = {
      securityJsCode: securityJsCode || '',
    };
    const script = document.createElement('script');
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${key}`;
    script.async = true;
    script.onload = () => {
      if (window.AMap) resolve(window.AMap);
      else reject(new Error('AMap 脚本加载后未挂载'));
    };
    script.onerror = () => reject(new Error('高德地图 JS API 加载失败，请检查网络'));
    document.head.appendChild(script);
  });

  return amapLoaderPromise;
}

export function AmapCanvas({
  theme,
  origin,
  destination,
  candidates,
  selectedId,
  directRoutePolyline = [],
  pickMode,
  onSelectCandidate,
  onMapPickLocation,
}: AmapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const overlaysRef = useRef<any[]>([]);
  const polygonRef = useRef<any>(null);
  const pickModeRef = useRef(pickMode);
  const onMapPickRef = useRef(onMapPickLocation);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);

  pickModeRef.current = pickMode;
  onMapPickRef.current = onMapPickLocation;

  // 初始化地图实例
  useEffect(() => {
    let destroyed = false;
    loadAmapScript()
      .then((AMap) => {
        if (destroyed || !containerRef.current) return;
        const map = new AMap.Map(containerRef.current, {
          zoom: 11.4,
          center: [104.0658, 30.642],
          mapStyle: theme === 'dark' ? 'amap://styles/darkblue' : 'amap://styles/whitesmoke',
          viewMode: '2D',
          pitch: 0,
        });

        // 绘制成都四环路限行红线多边形
        const polygon = new AMap.Polygon({
          path: CHENGDU_FOURTH_RING_POLYGON,
          strokeColor: '#ef4444',
          strokeWeight: 3,
          strokeOpacity: 0.9,
          strokeStyle: 'solid',
          fillColor: '#ef4444',
          fillOpacity: theme === 'dark' ? 0.14 : 0.08,
          zIndex: 10,
          bubble: true, // 允许点击事件穿透到地图以支持自由选点
        });
        map.add(polygon);
        polygonRef.current = polygon;

        map.on('click', (e: any) => {
          if (!pickModeRef.current || !e?.lnglat) return;
          onMapPickRef.current([e.lnglat.getLng(), e.lnglat.getLat()]);
        });

        mapRef.current = map;
        setMapReady(true);
      })
      .catch((err) => {
        if (!destroyed) setLoadError(err instanceof Error ? err.message : '地图加载失败');
      });

    return () => {
      destroyed = true;
      if (mapRef.current) {
        mapRef.current.destroy();
        mapRef.current = null;
      }
    };
  }, []);

  // 响应日/夜主题切换
  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    mapRef.current.setMapStyle(
      theme === 'dark' ? 'amap://styles/darkblue' : 'amap://styles/whitesmoke',
    );
    if (polygonRef.current) {
      polygonRef.current.setOptions({
        strokeColor: theme === 'dark' ? '#fb7185' : '#ef4444',
        fillOpacity: theme === 'dark' ? 0.15 : 0.08,
      });
    }
  }, [theme, mapReady]);

  // 绘制起点、终点、候选点、驾车与接驳路线
  useEffect(() => {
    if (!mapReady || !mapRef.current || !window.AMap) return;
    const AMap = window.AMap;
    const map = mapRef.current;

    if (overlaysRef.current.length > 0) {
      map.remove(overlaysRef.current);
      overlaysRef.current = [];
    }

    const newOverlays: any[] = [];

    // 起点标注
    const originMarker = new AMap.Marker({
      position: origin.location,
      anchor: 'bottom-center',
      content: `<div style="display:flex;align-items:center;gap:4px;padding:4px 9px;border-radius:999px;background:#2563eb;color:#fff;font-size:11px;font-weight:700;box-shadow:0 4px 12px rgba(37,99,235,0.45);white-space:nowrap;border:2px solid #fff;">🚗 起点</div>`,
      zIndex: 80,
    });
    newOverlays.push(originMarker);

    // 终点标注
    if (destination) {
      const destMarker = new AMap.Marker({
        position: destination.location,
        anchor: 'bottom-center',
        content: `<div style="display:flex;align-items:center;gap:4px;padding:4px 10px;border-radius:999px;background:#e11d48;color:#fff;font-size:11px;font-weight:700;box-shadow:0 4px 12px rgba(225,29,72,0.45);white-space:nowrap;border:2px solid #fff;">📍 ${destination.name}</div>`,
        zIndex: 90,
      });
      newOverlays.push(destMarker);
    }

    const selectedCandidate = candidates.find((c) => c.id === selectedId) || candidates[0] || null;

    // 若目的地也在四环外，绘制 0 穿区的绕城直达驾车路线
    if (!selectedCandidate && directRoutePolyline.length >= 2) {
      const directLine = new AMap.Polyline({
        path: directRoutePolyline,
        strokeColor: theme === 'dark' ? '#38bdf8' : '#2563eb',
        strokeWeight: 6,
        strokeOpacity: 0.95,
        lineJoin: 'round',
        lineCap: 'round',
        zIndex: 50,
      });
      newOverlays.push(directLine);
    }

    // 绘制选中方案的两段路线
    if (selectedCandidate) {
      if (selectedCandidate.drivePolyline.length >= 2) {
        const driveLine = new AMap.Polyline({
          path: selectedCandidate.drivePolyline,
          strokeColor: theme === 'dark' ? '#38bdf8' : '#2563eb',
          strokeWeight: 6,
          strokeOpacity: 0.95,
          lineJoin: 'round',
          lineCap: 'round',
          zIndex: 50,
        });
        newOverlays.push(driveLine);
      }

      if (selectedCandidate.transitPolyline.length >= 2) {
        const handoffColor =
          selectedCandidate.activeHandoffMode === 'metro' ? '#10b981' : '#f59e0b';
        const transitLine = new AMap.Polyline({
          path: selectedCandidate.transitPolyline,
          strokeColor: handoffColor,
          strokeWeight: 5,
          strokeOpacity: 0.92,
          strokeStyle: 'dashed',
          strokeDasharray: [10, 6],
          lineJoin: 'round',
          zIndex: 52,
        });
        newOverlays.push(transitLine);
      }
    }

    // 绘制候选停靠点气泡
    candidates.forEach((cand) => {
      const isSelected = selectedCandidate?.id === cand.id;
      const bg =
        cand.kind === 'custom_pin'
          ? '#7c3aed'
          : cand.kind === 'flexible_curb'
            ? '#d97706'
            : '#059669';
      const icon =
        cand.kind === 'custom_pin' ? '📍' : cand.kind === 'flexible_curb' ? '💡' : '🅿️';
      const shortName = cand.name.length > 9 ? `${cand.name.slice(0, 9)}…` : cand.name;

      const marker = new AMap.Marker({
        position: cand.location,
        anchor: 'bottom-center',
        zIndex: isSelected ? 110 : 75,
        content: `<div style="cursor:pointer;display:flex;align-items:center;gap:4px;padding:${
          isSelected ? '6px 11px' : '4px 8px'
        };border-radius:999px;background:${bg};color:#fff;font-size:${
          isSelected ? '12px' : '11px'
        };font-weight:700;box-shadow:0 6px 16px rgba(0,0,0,0.28);white-space:nowrap;border:${
          isSelected ? '2.5px solid #ffffff' : '1.5px solid rgba(255,255,255,0.85)'
        };transform:${isSelected ? 'scale(1.06)' : 'scale(0.95)'};transition:all 0.2s;">
          <span>${icon}</span>
          <span>${shortName}</span>
          <span style="opacity:0.9;font-size:10px;background:rgba(0,0,0,0.2);padding:1px 5px;border-radius:99px;">${cand.totalDurationMin}分</span>
        </div>`,
      });
      marker.on('click', () => onSelectCandidate(cand.id));
      newOverlays.push(marker);
    });

    map.add(newOverlays);
    overlaysRef.current = newOverlays;

    // 自动适配视野（留出底部抽屉空间）
    if (destination && newOverlays.length > 1) {
      map.setFitView(newOverlays, false, [90, 340, 36, 36], 15);
    } else if (origin) {
      map.setCenter(origin.location);
    }
  }, [mapReady, origin, destination, candidates, selectedId, directRoutePolyline, theme, onSelectCandidate]);

  if (loadError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-slate-900 text-slate-200 p-6 text-center">
        <p className="text-base font-semibold mb-2">地图加载遇到问题</p>
        <p className="text-xs text-slate-400 max-w-xs">{loadError}</p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full" />
      {pickMode && (
        <div className="safe-pick-banner pointer-events-none absolute left-1/2 -translate-x-1/2 z-20 px-4 py-2 rounded-full bg-violet-600/95 text-white text-xs font-semibold shadow-lg backdrop-blur-md whitespace-nowrap">
          👆 点击地图四环红线外任意位置，立即生成灵活停靠方案
        </div>
      )}
    </div>
  );
}
