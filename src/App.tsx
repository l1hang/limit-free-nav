import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Car,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Crosshair,
  Loader2,
  LocateFixed,
  MapPin,
  Moon,
  Navigation,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { AmapCanvas } from './components/AmapCanvas';
import { TwoStepExecutionView } from './components/TwoStepExecutionView';
import { VehicleSettingsModal } from './components/VehicleSettingsModal';
import {
  DEFAULT_CHENGDU_ORIGINS,
  HOT_CHENGDU_DESTINATIONS,
} from './data/chengdu-limit-zone';
import {
  convertGpsToGcj02,
  evaluateSingleSpot,
  locateByAmapIp,
  planDirectAvoidLimitRoute,
  planLimitFreeOptions,
  reverseGeocodePoint,
  searchChengduPlaces,
} from './engine/amapService';
import { openAmapDriveNavigation } from './engine/carplayLinks';
import { extractSafeWaypointsForCarPlay, isInsideLimitZone } from './engine/geoSafety';
import { evaluateChengduLimitStatus } from './engine/limitRules';
import type {
  LatLng,
  ParkingCandidate,
  PlacePoint,
  SavedParkingMemo,
  TransportPreference,
  VehicleConfig,
} from './types/nav';

const STORAGE_KEYS = {
  vehicle: 'lfn_vehicle_v1',
  origin: 'lfn_origin_v1',
  preference: 'lfn_pref_v1',
  memo: 'lfn_memo_v1',
  theme: 'lfn_theme_v1',
  recentDests: 'lfn_recent_dests_v1',
  savedOrigins: 'lfn_saved_origins_v1',
};

const PREFERENCE_TABS: { id: TransportPreference; label: string }[] = [
  { id: 'taxi', label: '🚕 打车优先' },
  { id: 'flexible', label: '💡 灵活临停' },
  { id: 'metro', label: '🚇 地铁优先' },
  { id: 'cheap', label: '💰 便宜好停' },
  { id: 'ev', label: '⚡ 快充' },
];

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  // 主题（支持日间苹果毛玻璃 / 夜间深空 HUD 双态切换，晚上默认深色更护眼）
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    loadJson<'light' | 'dark'>(
      STORAGE_KEYS.theme,
      new Date().getHours() >= 19 || new Date().getHours() < 7 ? 'dark' : 'light',
    ),
  );

  // 默认脱敏示例车牌（实际个人车牌仅保存在浏览器本地 localStorage，不会写入代码）
  const [vehicle, setVehicle] = useState<VehicleConfig>(() =>
    loadJson<VehicleConfig>(STORAGE_KEYS.vehicle, {
      plate: '川A·88887',
      isNewEnergy: false,
      simulateRestricted: true,
    }),
  );

  const [origin, setOrigin] = useState<PlacePoint>(() =>
    loadJson<PlacePoint>(STORAGE_KEYS.origin, DEFAULT_CHENGDU_ORIGINS[0]),
  );

  const [preference, setPreference] = useState<TransportPreference>(() =>
    loadJson<TransportPreference>(STORAGE_KEYS.preference, 'taxi'),
  );

  const [memo, setMemo] = useState<SavedParkingMemo | null>(() =>
    loadJson<SavedParkingMemo | null>(STORAGE_KEYS.memo, null),
  );

  // 常搜目的地（默认先给热门兜底，搜过新地点自动置顶记住，支持删除）
  const [recentDests, setRecentDests] = useState<PlacePoint[]>(() =>
    loadJson<PlacePoint[]>(STORAGE_KEYS.recentDests, HOT_CHENGDU_DESTINATIONS),
  );

  // 常用出发起点（支持自定义搜索添加、自动记忆、支持删除）
  const [savedOrigins, setSavedOrigins] = useState<PlacePoint[]>(() =>
    loadJson<PlacePoint[]>(STORAGE_KEYS.savedOrigins, DEFAULT_CHENGDU_ORIGINS),
  );

  // 搜索与目的地状态
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlacePoint[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [destination, setDestination] = useState<PlacePoint | null>(null);

  // 规划结果与视图状态
  const [candidates, setCandidates] = useState<ParkingCandidate[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [directRoutePolyline, setDirectRoutePolyline] = useState<LatLng[]>([]);
  const [planning, setPlanning] = useState(false);
  const [planMessage, setPlanMessage] = useState<string | null>(null);
  const [executionMode, setExecutionMode] = useState(false);

  // 地图自由选点、抽屉收起态 & 弹窗
  const [pickMode, setPickMode] = useState(false);
  const [sheetCollapsed, setSheetCollapsed] = useState(false);
  const [dragStartY, setDragStartY] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [locating, setLocating] = useState(false);

  const handleTogglePickMode = () => {
    setPickMode((prev) => {
      const next = !prev;
      if (next) setSheetCollapsed(true); // 开启自由选点时自动收起抽屉，方便看全图选点
      return next;
    });
  };

  const handleSheetPointerDown = (e: React.PointerEvent) => {
    setDragStartY(e.clientY);
  };

  const handleSheetPointerUp = (e: React.PointerEvent) => {
    if (dragStartY === null) return;
    const deltaY = e.clientY - dragStartY;
    setDragStartY(null);
    if (deltaY > 28) {
      setSheetCollapsed(true);
    } else if (deltaY < -28) {
      setSheetCollapsed(false);
    } else {
      setSheetCollapsed((v) => !v);
    }
  };

  const dark = theme === 'dark';

  // 持久化配置
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.vehicle, JSON.stringify(vehicle));
  }, [vehicle]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.origin, JSON.stringify(origin));
  }, [origin]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.preference, JSON.stringify(preference));
  }, [preference]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.theme, JSON.stringify(theme));
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#0f172a' : '#f8fafc');
    }
  }, [theme]);
  useEffect(() => {
    if (memo) localStorage.setItem(STORAGE_KEYS.memo, JSON.stringify(memo));
  }, [memo]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.recentDests, JSON.stringify(recentDests));
  }, [recentDests]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.savedOrigins, JSON.stringify(savedOrigins));
  }, [savedOrigins]);

  const limitStatus = useMemo(() => evaluateChengduLimitStatus(vehicle), [vehicle]);

  const selectedCandidate = useMemo(
    () => candidates.find((c) => c.id === selectedId) || candidates[0] || null,
    [candidates, selectedId],
  );

  // 关键词联想防抖搜索
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q || (destination && q === destination.name)) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const list = await searchChengduPlaces(q);
        setSearchResults(list);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 320);
    return () => clearTimeout(timer);
  }, [searchQuery, destination]);

  // 触发智能避限规划
  const runPlanning = useCallback(
    async (dest: PlacePoint, pref: TransportPreference) => {
      setPlanning(true);
      setPlanMessage(null);
      setExecutionMode(false);
      setDirectRoutePolyline([]);
      try {
        const destInside = isInsideLimitZone(dest.location);
        if (!destInside) {
          setCandidates([]);
          setSelectedId(null);
          if (limitStatus.isActiveNow) {
            // 目的地也在四环外，但若两地在对角线仍可能穿城：必须强制走绕城避限算路并校验 0 穿区！
            const direct = await planDirectAvoidLimitRoute(origin.location, dest.location);
            if (direct.ok && direct.polyline.length >= 2) {
              setDirectRoutePolyline(direct.polyline);
              setPlanMessage(
                direct.originInsideLimitZone
                  ? `⚠️ 该目的地在四环外，但你当前起点位于四环限行区内。已规划参考路线（约 ${direct.durationMin} 分 / ${direct.distanceKm} km），建议待非限行时段驶出。`
                  : `🛡️ 目的地在四环外，已为你规划【0 穿区】绕城避限直达路线（约 ${direct.durationMin} 分 · ${direct.distanceKm} km），点击下方按钮将自动附带四环外绕行途经点唤起高德导航。`,
              );
            } else {
              setPlanMessage(
                '⚠️ 目的地在四环外，但当前网络未能获取已验证 0 穿区的绕城轨迹，请稍后重试或在高德内手动确认开启“避开限行”。',
              );
            }
          } else {
            setPlanMessage('🎉 该目的地本身就在四环限行区外，且当前非限行状态，可直接导航前往！');
          }
          return;
        }
        if (!limitStatus.isActiveNow) {
          setCandidates([]);
          setSelectedId(null);
          setPlanMessage('✅ 当前非限行状态，可直接驾车驶入四环内（如需提前演练限行日，点击顶部胶囊开启“模拟限行”）。');
          return;
        }

        const list = await planLimitFreeOptions({
          origin: origin.location,
          destination: dest.location,
          preference: pref,
          avoidLimitZone: true,
        });

        setCandidates(list);
        setSelectedId(list[0]?.id ?? null);
        if (list.length === 0) {
          setPlanMessage(
            '🛡️ 未匹配到满足“0 穿区 + 非高架”条件的自动停靠点（穿区路线均已自动拦截），你可以稍后重试或点右侧「📍自由选点」在四环外选点。',
          );
        }
      } catch (err) {
        setPlanMessage(err instanceof Error ? err.message : '路线规划失败，请稍后重试');
      } finally {
        setPlanning(false);
      }
    },
    [origin.location, limitStatus.isActiveNow],
  );

  // 选定目的地或切换偏好时自动重算，并自动记入“常搜目的地”置顶
  const handleChooseDestination = (pt: PlacePoint) => {
    setDestination(pt);
    setSearchQuery(pt.name);
    setSearchResults([]);
    setSearchFocused(false);
    setSheetCollapsed(false);
    setRecentDests((prev) => {
      const deduped = prev.filter((item) => item.name !== pt.name && item.id !== pt.id);
      return [pt, ...deduped].slice(0, 6);
    });
    void runPlanning(pt, preference);
  };

  const handleRemoveRecentDest = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setRecentDests((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSelectOrAddOrigin = (pt: PlacePoint) => {
    setOrigin(pt);
    setSavedOrigins((prev) => {
      const deduped = prev.filter((item) => item.name !== pt.name && item.id !== pt.id);
      return [pt, ...deduped].slice(0, 6);
    });
  };

  const handleRemoveSavedOrigin = (id: string) => {
    setSavedOrigins((prev) => prev.filter((item) => item.id !== id));
  };

  const handlePreferenceChange = (nextPref: TransportPreference) => {
    setPreference(nextPref);
    if (destination) {
      void runPlanning(destination, nextPref);
    }
  };

  // 获取实时位置作为起点：优先浏览器 GPS 授权 + GCJ-02 纠偏，非 HTTPS/未授权自动降级高德 IP 定位
  const handleLocateGPS = useCallback((silent = false) => {
    setLocating(true);
    const fallbackToIp = async (reason?: string) => {
      const ipPoint = await locateByAmapIp();
      if (ipPoint) {
        setOrigin(ipPoint);
        if (!silent && reason) {
          setPlanMessage(`${reason}，已自动切换为网络大致定位；上线 HTTPS 后将直接启用精准 GPS。`);
        }
      } else if (!silent && reason) {
        setPlanMessage(`${reason}，可点击左上角起点手动选择常用位置。`);
      }
      setLocating(false);
    };

    if (!navigator.geolocation) {
      void fallbackToIp('当前浏览器不支持 GPS 定位');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const gcj02 = await convertGpsToGcj02([pos.coords.longitude, pos.coords.latitude]);
          const geo = await reverseGeocodePoint(gcj02);
          const nextOrigin: PlacePoint = {
            id: `gps-${Date.now()}`,
            name: geo.name,
            address: geo.address,
            location: gcj02,
          };
          setOrigin(nextOrigin);
          if (!silent) setPlanMessage(null);
        } finally {
          setLocating(false);
        }
      },
      (err) => {
        const reason =
          err.code === 1
            ? '未授予位置权限（局域网非 HTTPS 下手机浏览器可能拦截定位）'
            : 'GPS 定位超时';
        void fallbackToIp(reason);
      },
      { enableHighAccuracy: true, timeout: 6500, maximumAge: 15000 },
    );
  }, []);

  // 刚进入应用时自动请求实时定位
  useEffect(() => {
    handleLocateGPS(true);
  }, [handleLocateGPS]);

  // 地图自由点选任意停靠位置（不死脑筋：用户想停哪就测哪）
  const handleMapPickLocation = useCallback(
    async (loc: LatLng) => {
      setPickMode(false);
      setSheetCollapsed(false);
      const targetDest = destination || HOT_CHENGDU_DESTINATIONS[0];
      if (!destination) {
        setDestination(targetDest);
        setSearchQuery(targetDest.name);
      }

      if (isInsideLimitZone(loc)) {
        setPlanMessage('⚠️ 你刚才点的位置还在成都四环红线内部，请点选红线外侧区域！');
        return;
      }

      setPlanning(true);
      setPlanMessage(null);
      try {
        const geo = await reverseGeocodePoint(loc);
        const customCandidate = await evaluateSingleSpot({
          id: `custom-${Date.now()}`,
          name: geo.name,
          address: geo.address,
          location: loc,
          kind: 'custom_pin',
          tags: ['地图自选', '灵活停靠'],
          parkingFeeEstimate: 0,
          origin: origin.location,
          destination: targetDest.location,
          preference,
          avoidLimitZone: true,
        });

        setCandidates((prev) => [customCandidate, ...prev.filter((i) => i.kind !== 'custom_pin')]);
        setSelectedId(customCandidate.id);
      } catch {
        setPlanMessage('自选点算路失败，请重试');
      } finally {
        setPlanning(false);
      }
    },
    [destination, origin.location, preference],
  );

  return (
    <div className={`relative w-full h-full overflow-hidden ${dark ? 'bg-slate-950' : 'bg-slate-100'}`}>
      {/* 底层全屏高德地图 */}
      <AmapCanvas
        theme={theme}
        origin={origin}
        destination={destination}
        candidates={candidates}
        selectedId={selectedId}
        directRoutePolyline={directRoutePolyline}
        pickMode={pickMode}
        onSelectCandidate={(id) => setSelectedId(id)}
        onMapPickLocation={handleMapPickLocation}
      />

      {/* 顶部悬浮：限行状态灵动胶囊（自动避让 iPhone 刘海屏 / 灵动岛安全区） */}
      <div className="safe-top-bar absolute inset-x-0 z-30 flex items-center justify-center pointer-events-none">
        <button
          onClick={() => setSettingsOpen(true)}
          className={`pointer-events-auto flex items-center gap-2 px-3.5 py-2 rounded-full border shadow-lg backdrop-blur-xl transition active:scale-95 ${
            dark
              ? 'bg-slate-900/85 border-slate-700/80 text-slate-100'
              : 'bg-white/88 border-white/90 text-slate-900'
          }`}
        >
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              limitStatus.isActiveNow ? 'bg-rose-500 animate-pulse' : 'bg-emerald-500'
            }`}
          />
          <span className="text-xs font-bold tracking-tight truncate max-w-[260px]">
            {limitStatus.statusLabel}
          </span>
          <span
            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
              dark ? 'bg-slate-800 text-blue-400' : 'bg-blue-50 text-blue-600'
            }`}
          >
            {vehicle.plate}
          </span>
        </button>
      </div>

      {/* 右侧悬浮功能按钮组：日夜切换 + 自由选点 + 定位（适配顶部安全区） */}
      <div className="safe-right-controls absolute z-20 flex flex-col gap-2">
        <button
          onClick={() => setTheme(dark ? 'light' : 'dark')}
          title="切换日间/夜间 HUD 模式"
          className={`w-10 h-10 rounded-2xl flex items-center justify-center shadow-lg border backdrop-blur-xl active:scale-95 ${
            dark
              ? 'bg-slate-900/85 border-slate-700/80 text-amber-400'
              : 'bg-white/90 border-white text-slate-700'
          }`}
        >
          {dark ? <Sun className="w-4.5 h-4.5" /> : <Moon className="w-4.5 h-4.5" />}
        </button>

        <button
          onClick={handleTogglePickMode}
          title="在地图四环外自由点选停靠点"
          className={`w-10 h-10 rounded-2xl flex flex-col items-center justify-center shadow-lg border backdrop-blur-xl active:scale-95 transition ${
            pickMode
              ? 'bg-violet-600 border-violet-400 text-white ring-2 ring-violet-400/50'
              : dark
                ? 'bg-slate-900/85 border-slate-700/80 text-violet-400'
                : 'bg-white/90 border-white text-violet-600'
          }`}
        >
          <Crosshair className="w-4.5 h-4.5" />
        </button>

        <button
          onClick={() => handleLocateGPS(false)}
          title="重新获取当前实时位置作为起点"
          className={`w-10 h-10 rounded-2xl flex items-center justify-center shadow-lg border backdrop-blur-xl active:scale-95 ${
            dark
              ? 'bg-slate-900/85 border-slate-700/80 text-blue-400'
              : 'bg-white/90 border-white text-blue-600'
          }`}
        >
          {locating ? <Loader2 className="w-4.5 h-4.5 animate-spin" /> : <LocateFixed className="w-4.5 h-4.5" />}
        </button>
      </div>

      {/* 底部主抽屉 / 两步执行屏 */}
      <div className="absolute bottom-0 inset-x-0 z-30 max-w-lg mx-auto">
        {executionMode && selectedCandidate && destination ? (
          <TwoStepExecutionView
            dark={dark}
            candidate={selectedCandidate}
            destination={destination}
            memo={memo}
            collapsed={sheetCollapsed}
            onToggleCollapse={() => setSheetCollapsed((v) => !v)}
            onSaveMemo={(m) => setMemo(m)}
            onBack={() => setExecutionMode(false)}
          />
        ) : (
          <div
            className={`rounded-t-3xl px-4 pt-1.5 shadow-2xl border-t backdrop-blur-2xl transition-all duration-300 flex flex-col ${
              sheetCollapsed
                ? 'safe-bottom-sheet-collapsed max-h-[120px]'
                : 'safe-bottom-sheet max-h-[64dvh]'
            } ${
              dark
                ? 'bg-slate-900/90 border-slate-700/80 text-slate-100'
                : 'bg-white/92 border-slate-200/90 text-slate-900'
            }`}
          >
            {/* 可点击 & 可上下拖拽的收起/展开手柄 */}
            <div
              onPointerDown={handleSheetPointerDown}
              onPointerUp={handleSheetPointerUp}
              className="w-full py-1.5 flex flex-col items-center justify-center cursor-pointer select-none touch-none shrink-0 group"
              title={sheetCollapsed ? '点击或上滑展开面板' : '点击或下滑收起看全图'}
            >
              <div className="w-11 h-1.5 rounded-full bg-slate-400/50 group-hover:bg-blue-500/70 transition" />
              <div className="mt-1 flex items-center gap-1 text-[10px] font-semibold opacity-60">
                {sheetCollapsed ? (
                  <>
                    <ChevronUp className="w-3 h-3" />
                    <span>
                      {selectedCandidate
                        ? `展开方案 · ${selectedCandidate.name.slice(0, 12)} (${selectedCandidate.totalDurationMin}分)`
                        : destination
                          ? `展开面板 · 前往 ${destination.name}`
                          : '点击或上滑展开搜索面板'}
                    </span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3 h-3" />
                    <span>下滑或点击收起，查看全屏地图路线</span>
                  </>
                )}
              </div>
            </div>

            {!sheetCollapsed && (
              <>
            {/* 起点简要提示 + 目的地搜索框 */}
            <div className="shrink-0">
              <div className="flex items-center justify-between text-[11px] mb-1.5 px-1">
                <button
                  onClick={() => setSettingsOpen(true)}
                  className="flex items-center gap-1 opacity-80 hover:opacity-100 truncate"
                >
                  <span className="text-blue-500 font-bold shrink-0">
                    {locating ? '定位中:' : '起点:'}
                  </span>
                  <span className="truncate max-w-[190px]">
                    {locating ? '正在获取实时位置...' : origin.name}
                  </span>
                  <ChevronRight className="w-3 h-3 shrink-0" />
                </button>
                <button
                  onClick={handleTogglePickMode}
                  className="text-violet-500 font-semibold flex items-center gap-0.5 shrink-0"
                >
                  <Crosshair className="w-3 h-3" />
                  {pickMode ? '取消点选' : '地图自由选点'}
                </button>
              </div>

              <div
                className={`relative flex items-center gap-2 px-3.5 py-2.5 rounded-2xl border ${
                  dark
                    ? 'bg-slate-800/90 border-slate-700 focus-within:border-blue-500'
                    : 'bg-slate-100/90 border-slate-200 focus-within:border-blue-500'
                }`}
              >
                <Search className="w-4 h-4 opacity-55 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setSearchFocused(true)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="去哪？输入成都目的地（如：太古里、金融城）"
                  className="flex-1 bg-transparent text-sm font-medium outline-none placeholder:opacity-55"
                />
                {searching && <Loader2 className="w-4 h-4 animate-spin opacity-60 shrink-0" />}
                {searchQuery && !searching && (
                  <button
                    onClick={() => {
                      setSearchQuery('');
                      setDestination(null);
                      setCandidates([]);
                      setDirectRoutePolyline([]);
                      setPlanMessage(null);
                    }}
                    className="p-0.5 rounded-full opacity-60 hover:opacity-100"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* 搜索联想结果下拉 */}
              {searchFocused && searchResults.length > 0 && (
                <div
                  className={`mt-2 rounded-2xl border overflow-hidden max-h-44 overflow-y-auto divide-y ${
                    dark
                      ? 'bg-slate-800 border-slate-700 divide-slate-700/70'
                      : 'bg-white border-slate-200 divide-slate-100'
                  }`}
                >
                  {searchResults.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => handleChooseDestination(item)}
                      className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 ${
                        dark ? 'hover:bg-slate-700/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{item.name}</div>
                        <div className="text-[11px] opacity-60 truncate">{item.address}</div>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
                          isInsideLimitZone(item.location)
                            ? 'bg-rose-500/15 text-rose-500'
                            : 'bg-emerald-500/15 text-emerald-500'
                        }`}
                      >
                        {isInsideLimitZone(item.location) ? '限行区内' : '区外直达'}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* 快捷偏好筛选胶囊 */}
              <div className="flex items-center gap-1.5 mt-2.5 overflow-x-auto no-scrollbar pb-0.5">
                {PREFERENCE_TABS.map((tab) => {
                  const active = preference === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => handlePreferenceChange(tab.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition shrink-0 ${
                        active
                          ? dark
                            ? 'bg-blue-500 text-white shadow-md shadow-blue-500/30'
                            : 'bg-slate-900 text-white shadow-sm'
                          : dark
                            ? 'bg-slate-800/90 text-slate-300 border border-slate-700/70'
                            : 'bg-slate-100 text-slate-700 border border-slate-200/70'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 下方内容区：热门快捷入口 OR 算路中 OR 推荐方案列表 */}
            <div className="mt-3 overflow-y-auto no-scrollbar space-y-2.5 flex-1">
              {/* 解禁卡点提醒（距 20:00 <= 25分钟时触发） */}
              {limitStatus.minutesToUnlock !== null &&
                limitStatus.minutesToUnlock <= 25 &&
                !limitStatus.isSimulated && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-500 text-xs font-semibold">
                    <Clock className="w-4 h-4 shrink-0" />
                    <span>
                      距 20:00 解禁仅剩 {limitStatus.minutesToUnlock} 分钟，可在四环外稍等片刻直接开进市区！
                    </span>
                  </div>
                )}

              {/* 未选目的地时：展示“常搜 / 常用目的地”快捷卡片（自动记录搜过的位置，支持删除） */}
              {!destination && !planning && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-semibold opacity-65">
                      常搜 / 常用目的地（一键直达）
                    </span>
                    {recentDests.length > 0 ? (
                      <button
                        onClick={() => setRecentDests(HOT_CHENGDU_DESTINATIONS)}
                        className="text-[10px] opacity-55 hover:opacity-100"
                      >
                        重置默认
                      </button>
                    ) : (
                      <span className="text-[11px] text-blue-500 font-semibold flex items-center gap-1">
                        <Sparkles className="w-3 h-3" />
                        搜索后自动记住常去地点
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {recentDests.map((pt) => {
                      const inside = isInsideLimitZone(pt.location);
                      return (
                        <div
                          key={pt.id}
                          onClick={() => handleChooseDestination(pt)}
                          className={`group relative flex items-center gap-2 px-3 py-2.5 rounded-2xl border text-left transition cursor-pointer active:scale-98 ${
                            dark
                              ? 'bg-slate-800/70 border-slate-700/70 hover:border-blue-500/60'
                              : 'bg-slate-50 border-slate-200/80 hover:border-blue-400'
                          }`}
                        >
                          <MapPin
                            className={`w-4 h-4 shrink-0 ${inside ? 'text-rose-500' : 'text-emerald-500'}`}
                          />
                          <div className="min-w-0 pr-3">
                            <div className="text-xs font-bold truncate">{pt.name}</div>
                            <div className="text-[10px] opacity-55 truncate">
                              {pt.district || pt.address} · {inside ? '限行区内' : '区外直达'}
                            </div>
                          </div>
                          <button
                            onClick={(e) => handleRemoveRecentDest(pt.id, e)}
                            title="移除此常搜地点"
                            className="absolute top-1.5 right-1.5 p-0.5 rounded-full opacity-35 hover:opacity-100 hover:bg-slate-500/20 transition"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 规划加载状态 */}
              {planning && (
                <div className="py-8 flex flex-col items-center justify-center gap-2 opacity-80">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
                  <p className="text-xs font-semibold">
                    正在扫描四环外正规车场与灵活临停点，执行防高架 & 0穿区校验...
                  </p>
                </div>
              )}

              {/* 提示信息（如区外直达） */}
              {!planning && planMessage && (
                <div
                  className={`p-3.5 rounded-2xl border text-xs leading-relaxed ${
                    dark
                      ? 'bg-slate-800/80 border-slate-700 text-slate-200'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <p>{planMessage}</p>
                  {destination && (
                    <button
                      onClick={() =>
                        openAmapDriveNavigation(
                          destination.location,
                          destination.name,
                          extractSafeWaypointsForCarPlay(directRoutePolyline),
                        )
                      }
                      className="mt-2.5 w-full py-2.5 rounded-xl bg-blue-600 text-white font-bold flex items-center justify-center gap-1.5"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      {directRoutePolyline.length >= 2
                        ? `高德避限绕城导航前往 ${destination.name} (CarPlay)`
                        : `直接高德导航前往 ${destination.name} (CarPlay)`}
                    </button>
                  )}
                </div>
              )}

              {/* 推荐方案卡片列表 */}
              {!planning &&
                candidates.map((cand) => {
                  const isSelected = selectedCandidate?.id === cand.id;
                  const drivePct = Math.max(
                    22,
                    Math.min(78, Math.round((cand.driveDurationMin / cand.totalDurationMin) * 100)),
                  );
                  const handoffPct = 100 - drivePct;

                  return (
                    <div
                      key={cand.id}
                      onClick={() => setSelectedId(cand.id)}
                      className={`rounded-2xl p-3.5 border transition cursor-pointer ${
                        isSelected
                          ? dark
                            ? 'bg-slate-800/95 border-blue-500/80 shadow-lg shadow-blue-500/10'
                            : 'bg-white border-blue-500 shadow-md shadow-blue-500/10'
                          : dark
                            ? 'bg-slate-800/50 border-slate-700/70 opacity-85'
                            : 'bg-slate-50/80 border-slate-200/80 opacity-90'
                      }`}
                    >
                      {/* 顶部：🛡️ 安全盾牌防坑校验徽章 + 推荐标签 */}
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            cand.safety.level === 'safe'
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : 'bg-amber-500/15 text-amber-500'
                          }`}
                        >
                          {cand.safety.level === 'safe' ? (
                            <ShieldCheck className="w-3 h-3" />
                          ) : (
                            <ShieldAlert className="w-3 h-3" />
                          )}
                          <span>{cand.safety.badges.join(' · ')}</span>
                        </div>
                        <span className="text-[10px] font-bold opacity-75 shrink-0">
                          {cand.highlightBadge}
                        </span>
                      </div>

                      {/* 名称与总耗时/总费用 */}
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="min-w-0">
                          <div className="text-sm font-bold leading-snug truncate">{cand.name}</div>
                          <div className="text-[11px] opacity-60 truncate">{cand.address}</div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-extrabold text-blue-500">
                            {cand.totalDurationMin} 分钟
                          </div>
                          <div className="text-[10px] opacity-65">
                            预估总费 ¥{cand.totalCostYuan}
                          </div>
                        </div>
                      </div>

                      {/* 双色接驳时间轴条（方案 A 核心亮点） */}
                      <div className="w-full h-5 rounded-full overflow-hidden flex text-[10px] font-bold text-white mb-2.5">
                        <div
                          style={{ width: `${drivePct}%` }}
                          className="bg-blue-600 flex items-center justify-center px-1.5 truncate"
                        >
                          驾车 {cand.driveDurationMin}分
                        </div>
                        <div
                          style={{ width: `${handoffPct}%` }}
                          className={`${
                            cand.activeHandoffMode === 'metro' ? 'bg-emerald-600' : 'bg-amber-500 text-slate-950'
                          } flex items-center justify-center px-1.5 truncate`}
                        >
                          {cand.activeHandoffMode === 'metro'
                            ? `地铁 ${cand.metroDurationMin}分`
                            : `打车 ${cand.taxiDurationMin}分 · ¥${cand.taxiCostYuan}`}
                        </div>
                      </div>

                      {/* 选中态展开操作按钮 */}
                      {isSelected && (
                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setExecutionMode(true);
                            }}
                            className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md shadow-blue-600/25 active:scale-98"
                          >
                            <Car className="w-3.5 h-3.5" />
                            一键发车 · CarPlay & 两步接驳
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* 车辆、模拟限行与默认起点设置弹窗 */}
      <VehicleSettingsModal
        open={settingsOpen}
        dark={dark}
        vehicle={vehicle}
        origin={origin}
        savedOrigins={savedOrigins}
        locating={locating}
        onClose={() => {
          setSettingsOpen(false);
          if (destination) {
            void runPlanning(destination, preference);
          }
        }}
        onChangeVehicle={setVehicle}
        onSelectOrigin={handleSelectOrAddOrigin}
        onRemoveOrigin={handleRemoveSavedOrigin}
        onLocateGPS={() => handleLocateGPS(false)}
      />
    </div>
  );
}
