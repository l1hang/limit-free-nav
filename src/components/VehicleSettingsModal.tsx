import { useEffect, useState } from 'react';
import { Car, Check, Loader2, LocateFixed, MapPin, Search, ShieldAlert, X } from 'lucide-react';
import { searchChengduPlaces } from '../engine/amapService';
import {
  detectNewEnergyPlate,
  extractTailDigit,
  getRestrictedWeekdayText,
} from '../engine/limitRules';
import type { PlacePoint, VehicleConfig } from '../types/nav';

interface VehicleSettingsModalProps {
  open: boolean;
  dark: boolean;
  vehicle: VehicleConfig;
  origin: PlacePoint;
  savedOrigins: PlacePoint[];
  locating: boolean;
  onClose: () => void;
  onChangeVehicle: (next: VehicleConfig) => void;
  onSelectOrigin: (pt: PlacePoint) => void;
  onRemoveOrigin: (id: string) => void;
  onLocateGPS: () => void;
}

export function VehicleSettingsModal({
  open,
  dark,
  vehicle,
  origin,
  savedOrigins,
  locating,
  onClose,
  onChangeVehicle,
  onSelectOrigin,
  onRemoveOrigin,
  onLocateGPS,
}: VehicleSettingsModalProps) {
  const [originQuery, setOriginQuery] = useState('');
  const [originHits, setOriginHits] = useState<PlacePoint[]>([]);
  const [searchingOrigin, setSearchingOrigin] = useState(false);

  useEffect(() => {
    const q = originQuery.trim();
    if (!q) {
      setOriginHits([]);
      return;
    }
    const t = setTimeout(async () => {
      setSearchingOrigin(true);
      try {
        const res = await searchChengduPlaces(q);
        setOriginHits(res.slice(0, 5));
      } catch {
        setOriginHits([]);
      } finally {
        setSearchingOrigin(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [originQuery]);

  if (!open) return null;

  const tailDigit = extractTailDigit(vehicle.plate);
  const weekdayRule = getRestrictedWeekdayText(tailDigit);

  return (
    <div className="safe-modal-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs">
      <div
        className={`w-full max-w-md max-h-[86dvh] overflow-y-auto no-scrollbar rounded-3xl p-5 shadow-2xl border transition-all ${
          dark
            ? 'bg-slate-900/95 border-slate-700/80 text-slate-100'
            : 'bg-white/95 border-slate-200 text-slate-900'
        }`}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Car className="w-5 h-5 text-blue-500" />
            <h2 className="text-base font-bold">车辆与默认起点设置</h2>
          </div>
          <button
            onClick={onClose}
            className={`p-1.5 rounded-full ${
              dark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-100 text-slate-500'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 车牌设置 */}
        <div className="space-y-3 mb-5">
          <label className="block text-xs font-semibold opacity-75">当前车牌号（自动识别尾号）</label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={vehicle.plate}
              onChange={(e) => {
                const val = e.target.value.toUpperCase();
                onChangeVehicle({
                  ...vehicle,
                  plate: val,
                  isNewEnergy: detectNewEnergyPlate(val),
                });
              }}
              placeholder="例如 川A8888A"
              className={`flex-1 px-3.5 py-2.5 rounded-2xl text-sm font-bold tracking-wider outline-none border ${
                dark
                  ? 'bg-slate-800 border-slate-700 focus:border-blue-500 text-white'
                  : 'bg-slate-50 border-slate-200 focus:border-blue-500 text-slate-900'
              }`}
            />
            <div
              className={`px-3 py-2.5 rounded-2xl text-xs font-bold whitespace-nowrap ${
                vehicle.isNewEnergy
                  ? 'bg-emerald-500/15 text-emerald-500'
                  : 'bg-rose-500/15 text-rose-500'
              }`}
            >
              {vehicle.isNewEnergy ? '绿牌不限' : `尾号 ${tailDigit ?? '-'} · ${weekdayRule}`}
            </div>
          </div>

          {/* 新能源 & 模拟限行开关 */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              onClick={() =>
                onChangeVehicle({ ...vehicle, isNewEnergy: !vehicle.isNewEnergy })
              }
              className={`flex items-center justify-between px-3 py-2.5 rounded-2xl border text-xs font-semibold ${
                vehicle.isNewEnergy
                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-500'
                  : dark
                    ? 'border-slate-700 bg-slate-800/70 text-slate-300'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              <span>新能源绿牌</span>
              {vehicle.isNewEnergy && <Check className="w-4 h-4" />}
            </button>

            <button
              onClick={() =>
                onChangeVehicle({
                  ...vehicle,
                  simulateRestricted: !vehicle.simulateRestricted,
                })
              }
              className={`flex items-center justify-between px-3 py-2.5 rounded-2xl border text-xs font-semibold ${
                vehicle.simulateRestricted
                  ? 'border-amber-500 bg-amber-500/15 text-amber-500'
                  : dark
                    ? 'border-slate-700 bg-slate-800/70 text-slate-300'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              <span className="flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5" />
                模拟限行演示
              </span>
              {vehicle.simulateRestricted && <Check className="w-4 h-4" />}
            </button>
          </div>
          <p className="text-[11px] opacity-60 leading-relaxed">
            提示：当前为非限行时段或非限行日时，开启「模拟限行演示」即可随时演练和提前规划限行日避让方案。
          </p>
        </div>

        {/* 默认起点设置 */}
        <div className="space-y-2.5 mb-5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold opacity-75">当前出发起点</label>
            <button
              onClick={onLocateGPS}
              disabled={locating}
              className="flex items-center gap-1 text-xs font-semibold text-blue-500 hover:underline disabled:opacity-50"
            >
              <LocateFixed className={`w-3.5 h-3.5 ${locating ? 'animate-spin' : ''}`} />
              {locating ? '正在重新定位...' : '刷新当前 GPS 位置'}
            </button>
          </div>

          {/* 当前已生效起点状态卡（实时定位结果直观可见并高亮） */}
          <div
            className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border transition ${
              origin.id.startsWith('gps-') || origin.id.startsWith('ip-')
                ? 'border-blue-500 bg-blue-500/15 text-blue-400'
                : dark
                  ? 'border-slate-700 bg-slate-800/80 text-slate-200'
                  : 'border-slate-200 bg-slate-100 text-slate-800'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                  locating
                    ? 'bg-amber-400 animate-ping'
                    : origin.id.startsWith('gps-')
                      ? 'bg-emerald-500'
                      : origin.id.startsWith('ip-')
                        ? 'bg-blue-500'
                        : 'bg-slate-400'
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">
                  {locating ? '正在获取最新位置...' : origin.name}
                </div>
                <div className="text-[10px] opacity-70 truncate">
                  {origin.id.startsWith('gps-')
                    ? '✅ 已锁定当前实时 GPS 位置'
                    : origin.id.startsWith('ip-')
                      ? '🌐 当前网络定位（上线 HTTPS 后升级精准 GPS）'
                      : origin.address}
                </div>
              </div>
            </div>
            {(origin.id.startsWith('gps-') || origin.id.startsWith('ip-')) && !locating && (
              <Check className="w-4 h-4 shrink-0 text-blue-500" />
            )}
          </div>

          {/* 搜索并添加自定义常搜起点 */}
          <div className="relative">
            <div
              className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs ${
                dark
                  ? 'bg-slate-800/80 border-slate-700 focus-within:border-blue-500'
                  : 'bg-slate-50 border-slate-200 focus-within:border-blue-500'
              }`}
            >
              <Search className="w-3.5 h-3.5 opacity-55 shrink-0" />
              <input
                type="text"
                value={originQuery}
                onChange={(e) => setOriginQuery(e.target.value)}
                placeholder="搜地点设为起点并存入常用（如：家、公司）"
                className="flex-1 bg-transparent outline-none placeholder:opacity-55"
              />
              {searchingOrigin && <Loader2 className="w-3.5 h-3.5 animate-spin opacity-60" />}
              {originQuery && !searchingOrigin && (
                <button onClick={() => setOriginQuery('')} className="opacity-55 hover:opacity-100">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {originHits.length > 0 && (
              <div
                className={`mt-1.5 rounded-xl border overflow-hidden divide-y max-h-36 overflow-y-auto ${
                  dark
                    ? 'bg-slate-800 border-slate-700 divide-slate-700/70'
                    : 'bg-white border-slate-200 divide-slate-100'
                }`}
              >
                {originHits.map((hit) => (
                  <button
                    key={hit.id}
                    onClick={() => {
                      onSelectOrigin(hit);
                      setOriginQuery('');
                      setOriginHits([]);
                    }}
                    className={`w-full px-3 py-2 text-left text-xs ${
                      dark ? 'hover:bg-slate-700' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-bold truncate">{hit.name}</div>
                    <div className="text-[10px] opacity-60 truncate">{hit.address}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="text-[11px] opacity-55 pt-0.5">常搜 / 常用起点（点选快速切换）：</div>
          <div className="grid grid-cols-2 gap-2">
            {savedOrigins.map((pt) => {
              const active = origin.id === pt.id;
              return (
                <div
                  key={pt.id}
                  onClick={() => onSelectOrigin(pt)}
                  className={`relative flex items-center gap-1.5 px-3 py-2 rounded-xl border text-left text-xs font-medium transition cursor-pointer ${
                    active
                      ? 'border-blue-500 bg-blue-500/15 text-blue-500'
                      : dark
                        ? 'border-slate-700/80 bg-slate-800/60 text-slate-300'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate pr-3">{pt.name}</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveOrigin(pt.id);
                    }}
                    title="移除该常用起点"
                    className="absolute top-1.5 right-1.5 p-0.5 rounded-full opacity-35 hover:opacity-100 hover:bg-slate-500/20"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <button
          onClick={onClose}
          className="w-full py-3 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold shadow-lg shadow-blue-600/25"
        >
          保存并返回地图
        </button>

        <p className="text-center text-[10px] opacity-40 mt-3">
          Crafted with ✨ by 我一枪不开 (@l1hang)
        </p>
      </div>
    </div>
  );
}
