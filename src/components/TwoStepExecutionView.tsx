import { useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Navigation,
  ShieldCheck,
  TrainFront,
} from 'lucide-react';
import {
  openAmapDriveNavigation,
  openAmapHandoff,
  openAppleMapsDriveNavigation,
} from '../engine/carplayLinks';
import { extractSafeWaypointsForCarPlay } from '../engine/geoSafety';
import type { ParkingCandidate, PlacePoint, SavedParkingMemo } from '../types/nav';

interface TwoStepExecutionViewProps {
  dark: boolean;
  candidate: ParkingCandidate;
  destination: PlacePoint;
  memo: SavedParkingMemo | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSaveMemo: (memo: SavedParkingMemo) => void;
  onBack: () => void;
}

export function TwoStepExecutionView({
  dark,
  candidate,
  destination,
  memo,
  collapsed,
  onToggleCollapse,
  onSaveMemo,
  onBack,
}: TwoStepExecutionViewProps) {
  const [showMemoInput, setShowMemoInput] = useState(false);
  const [noteInput, setNoteInput] = useState(memo?.note || '');
  const [parkedConfirmed, setParkedConfirmed] = useState(
    Boolean(memo && memo.spotName === candidate.name),
  );

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : undefined;
      onSaveMemo({
        spotName: candidate.name,
        location: candidate.location,
        note: noteInput || '已拍照记录车位',
        photoDataUrl: dataUrl,
        savedAt: Date.now(),
      });
      setParkedConfirmed(true);
      setShowMemoInput(false);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveTextMemo = () => {
    onSaveMemo({
      spotName: candidate.name,
      location: candidate.location,
      note: noteInput.trim() || '已停靠在红线外',
      photoDataUrl: memo?.photoDataUrl,
      savedAt: Date.now(),
    });
    setParkedConfirmed(true);
    setShowMemoInput(false);
  };

  return (
    <div
      className={`rounded-t-3xl px-4 pt-1.5 shadow-2xl border-t backdrop-blur-2xl transition-all duration-300 ${
        collapsed
          ? 'safe-bottom-sheet-collapsed'
          : 'safe-bottom-sheet max-h-[76dvh] overflow-y-auto no-scrollbar'
      } ${
        dark
          ? 'bg-slate-900/92 border-slate-700/80 text-slate-100'
          : 'bg-white/94 border-slate-200/90 text-slate-900'
      }`}
    >
      {/* 可点击收起/展开手柄 */}
      <button
        onClick={onToggleCollapse}
        className="w-full py-1.5 flex flex-col items-center justify-center cursor-pointer select-none mb-1"
      >
        <div className="w-11 h-1.5 rounded-full bg-slate-400/50" />
        <div className="mt-1 flex items-center gap-1 text-[10px] font-semibold opacity-65">
          {collapsed ? (
            <>
              <ChevronUp className="w-3 h-3" />
              <span>展开两步执行单 · {candidate.name.slice(0, 12)}</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3 h-3" />
              <span>点击收起看全屏路线</span>
            </>
          )}
        </div>
      </button>

      {!collapsed && (
        <>
      {/* 顶部栏 */}
      <div className="flex items-center justify-between mb-3">
        <button
          onClick={onBack}
          className={`flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-full ${
            dark ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700'
          }`}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          换个停靠点
        </button>

        <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-500 bg-emerald-500/12 px-2.5 py-1 rounded-full">
          <ShieldCheck className="w-3.5 h-3.5" />
          行程保护 · 总计 {candidate.totalDurationMin} 分
        </div>
      </div>

      {/* Step 1：驾车至限行外停靠点 */}
      <div
        className={`rounded-2xl p-3.5 border transition ${
          !parkedConfirmed
            ? dark
              ? 'border-cyan-500/70 bg-slate-800/90 shadow-lg shadow-cyan-500/10'
              : 'border-blue-500/60 bg-blue-50/60 shadow-sm'
            : dark
              ? 'border-slate-700/80 bg-slate-800/40 opacity-85'
              : 'border-slate-200 bg-slate-50/70 opacity-85'
        }`}
      >
        <div className="flex items-center justify-between mb-1">
          <span className="text-[11px] font-bold tracking-wide uppercase text-blue-500">
            STEP 1 · 驾车至限行外停靠点
          </span>
          <span className="text-[11px] font-semibold opacity-70">
            {candidate.driveDurationMin}分 · {candidate.driveDistanceKm}km
          </span>
        </div>

        <div className="text-sm font-bold leading-snug mb-0.5">{candidate.name}</div>
        <div className="text-[11px] opacity-65 mb-3">
          距四环红线 {candidate.safety.distanceToBoundaryMeters}m · {candidate.safety.badges.join(' · ')}
        </div>

        {candidate.safety.warningText && (
          <div className="mb-3 px-2.5 py-1.5 rounded-xl bg-amber-500/12 text-amber-500 text-[11px] leading-snug">
            💡 {candidate.safety.warningText}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() =>
              openAmapDriveNavigation(
                candidate.location,
                candidate.name,
                extractSafeWaypointsForCarPlay(candidate.drivePolyline),
              )
            }
            className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md shadow-blue-600/25 active:scale-98"
          >
            <Navigation className="w-3.5 h-3.5" />
            高德导航 (CarPlay)
          </button>
          <button
            onClick={() => openAppleMapsDriveNavigation(candidate.location, candidate.name)}
            className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold border active:scale-98 ${
              dark
                ? 'bg-slate-700/80 border-slate-600 text-slate-100'
                : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            苹果地图 (CarPlay)
          </button>
        </div>

        {/* 停好记车位 */}
        <div className="mt-2.5 pt-2.5 border-t border-dashed border-slate-500/20">
          {!showMemoInput ? (
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] flex items-center gap-1.5 truncate">
                {parkedConfirmed ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span className="text-emerald-500 font-semibold truncate">
                      已记车位：{memo?.note || '已停稳'}
                    </span>
                  </>
                ) : (
                  <span className="opacity-65">到达停稳后点右侧记录车位，返程不迷路</span>
                )}
              </div>
              <button
                onClick={() => setShowMemoInput(true)}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 ${
                  dark ? 'bg-slate-700 text-slate-200' : 'bg-slate-200/80 text-slate-700'
                }`}
              >
                <Camera className="w-3 h-3" />
                {parkedConfirmed ? '修改车位' : '停好记车位'}
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="例：B2层C区088 / 华联门口白线"
                  className={`flex-1 px-2.5 py-1.5 rounded-xl text-xs outline-none border ${
                    dark
                      ? 'bg-slate-900 border-slate-700 text-white'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
                <button
                  onClick={handleSaveTextMemo}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                >
                  保存
                </button>
              </div>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-blue-500 font-semibold cursor-pointer">
                <Camera className="w-3.5 h-3.5" />
                <span>顺手拍张周边标志物照片（仅存本机）</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
            </div>
          )}
          {memo?.photoDataUrl && parkedConfirmed && (
            <img
              src={memo.photoDataUrl}
              alt="车位照片"
              className="mt-2 h-16 w-24 object-cover rounded-xl border border-slate-500/30"
            />
          )}
        </div>
      </div>

      {/* 竖向虚线连接 */}
      <div className="flex justify-center my-1">
        <div className="h-3 border-l-2 border-dashed border-slate-400/50" />
      </div>

      {/* Step 2：下车接驳至最终目的地 */}
      <div
        className={`rounded-2xl p-3.5 border transition ${
          parkedConfirmed
            ? dark
              ? 'border-emerald-500/70 bg-slate-800/90 shadow-lg shadow-emerald-500/10'
              : 'border-emerald-500/60 bg-emerald-50/50'
            : dark
              ? 'border-slate-700/80 bg-slate-800/60'
              : 'border-slate-200 bg-slate-50/70'
        }`}
      >
        <div className="flex items-center justify-between mb-1">
          <span className="text-[11px] font-bold tracking-wide uppercase text-amber-500">
            STEP 2 · 下车接驳至 {destination.name}
          </span>
          <span className="text-[11px] font-semibold opacity-70">
            打车 {candidate.taxiDurationMin}分 · 约¥{candidate.taxiCostYuan}
          </span>
        </div>

        <div className="text-xs opacity-75 mb-3">
          {candidate.metroDurationMin !== null
            ? `备选地铁：${candidate.metroSummary}（${candidate.metroDurationMin}分 · ¥${candidate.metroCostYuan}）`
            : candidate.metroSummary}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() =>
              openAmapHandoff(candidate.location, destination.location, destination.name, 'taxi')
            }
            className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold shadow-md shadow-amber-500/20 active:scale-98"
          >
            <Car className="w-3.5 h-3.5" />
            高德一键打车
          </button>
          <button
            onClick={() =>
              openAmapHandoff(candidate.location, destination.location, destination.name, 'metro')
            }
            className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold active:scale-98"
          >
            <TrainFront className="w-3.5 h-3.5" />
            地铁/步行指引
          </button>
        </div>
      </div>

      {/* 底部：办完事一键返程寻车 */}
      <button
        onClick={() => openAmapDriveNavigation(candidate.location, `返程寻车：${candidate.name}`)}
        className={`mt-3 w-full py-2.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
          dark
            ? 'border-slate-700 bg-slate-800/70 text-slate-200 hover:bg-slate-800'
            : 'border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200/70'
        }`}
      >
        🅿️ 办完事后 · 一键导航回停靠点取车
      </button>
        </>
      )}
    </div>
  );
}
