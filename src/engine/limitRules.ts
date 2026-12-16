import { CHENGDU_HOLIDAYS_2026 } from '../data/chengdu-limit-zone';
import type { LimitStatus, VehicleConfig } from '../types/nav';

/**
 * 从车牌号中提取最后一位阿拉伯数字作为限行尾号
 * 例如："川A8887A" -> 7（符合成都交警规则：车牌最后一位为字母时，按最后一位数字计算）
 */
export function extractTailDigit(plate: string): number | null {
  const cleaned = plate.trim().toUpperCase();
  const digits = cleaned.match(/\d/g);
  if (!digits || digits.length === 0) return null;
  return Number(digits[digits.length - 1]);
}

/**
 * 判断是否为新能源绿牌（中国新能源车牌通常为 8 位，如 川AD12345）
 */
export function detectNewEnergyPlate(plate: string): boolean {
  const cleaned = plate.replace(/[\s·-]/g, '').toUpperCase();
  return cleaned.length >= 8;
}

/**
 * 成都工作日尾号限行映射（1=周一 ... 5=周五）
 */
const WEEKDAY_LIMIT_MAP: Record<number, [number, number]> = {
  1: [1, 6],
  2: [2, 7],
  3: [3, 8],
  4: [4, 9],
  5: [5, 0],
};

function formatDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 计算当前成都限行状态与 20:00 解禁倒计时
 */
export function evaluateChengduLimitStatus(
  vehicle: VehicleConfig,
  now: Date = new Date(),
): LimitStatus {
  const plate = vehicle.plate.trim().toUpperCase() || '川A·88887';
  const tailDigit = extractTailDigit(plate);
  const day = now.getDay(); // 0=周日, 1=周一 ... 6=周六
  const dateKey = formatDateKey(now);
  const isHoliday = CHENGDU_HOLIDAYS_2026.has(dateKey);
  const isWeekend = day === 0 || day === 6;

  const todayRestrictedDigits = !isHoliday && !isWeekend ? WEEKDAY_LIMIT_MAP[day] ?? null : null;

  // 限行时段：07:30 - 20:00
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const startMinutes = 7 * 60 + 30;
  const endMinutes = 20 * 60;
  const isInRestrictedHours = currentMinutes >= startMinutes && currentMinutes < endMinutes;
  const minutesToUnlock = isInRestrictedHours ? endMinutes - currentMinutes : null;

  const isNaturalRestrictedToday =
    !vehicle.isNewEnergy &&
    tailDigit !== null &&
    todayRestrictedDigits !== null &&
    todayRestrictedDigits.includes(tailDigit);

  // 开启“模拟限行”时，强制进入限行保护演示状态（方便非限行日或晚间测试路线）
  const isSimulated = vehicle.simulateRestricted && !(isNaturalRestrictedToday && isInRestrictedHours);
  const isActiveNow = (isNaturalRestrictedToday && isInRestrictedHours) || vehicle.simulateRestricted;

  let statusLabel = '';
  let detailText = '';

  if (vehicle.isNewEnergy) {
    statusLabel = `${plate} · 新能源不限行`;
    detailText = '绿牌不受成都工作日尾号限行限制，可正常驶入四环内';
  } else if (isSimulated) {
    statusLabel = `模拟限行 · 尾号 ${tailDigit ?? '-'}`;
    detailText = '已开启限行模拟模式，正在按成都四环（绕城内）07:30-20:00 避限规则规划';
  } else if (isNaturalRestrictedToday && isInRestrictedHours) {
    const h = Math.floor((minutesToUnlock || 0) / 60);
    const m = (minutesToUnlock || 0) % 60;
    const countdown = h > 0 ? `${h}小时${m}分` : `${m}分钟`;
    statusLabel = `今日限行 ${todayRestrictedDigits?.join('/')} · 距解禁 ${countdown}`;
    detailText =
      minutesToUnlock !== null && minutesToUnlock <= 25
        ? `仅剩 ${minutesToUnlock} 分钟即 20:00 解禁，可在四环外稍等直接驶入`
        : `尾号 ${tailDigit} 今日受限（07:30-20:00），已自动锁定四环外合法停靠点`;
  } else if (isNaturalRestrictedToday && !isInRestrictedHours) {
    statusLabel = `今日尾号 ${tailDigit} 限行 · 当前非限行时段`;
    detailText =
      currentMinutes < startMinutes
        ? '07:30 后开始限行，建议提前开启“模拟限行”规划避限停靠点'
        : '已过 20:00 解禁时间，当前可直接驶入；可开启“模拟限行”提前演练';
  } else {
    const todayTip = todayRestrictedDigits
      ? `今日限 ${todayRestrictedDigits.join('/')}`
      : isHoliday
        ? '法定节假日不限行'
        : '周末不限行';
    statusLabel = `${plate} 尾号${tailDigit ?? '-'} · ${todayTip}`;
    detailText = '今天你可以畅行四环内！如需提前规划限行日路线，点此开启“模拟限行”';
  }

  return {
    plate,
    tailDigit,
    todayRestrictedDigits,
    isRestrictedToday: isNaturalRestrictedToday || vehicle.simulateRestricted,
    isInRestrictedHours,
    isActiveNow,
    isSimulated,
    minutesToUnlock: isSimulated ? 135 : minutesToUnlock,
    statusLabel,
    detailText,
  };
}

/**
 * 获取尾号对应的限行星期文案
 */
export function getRestrictedWeekdayText(tailDigit: number | null): string {
  if (tailDigit === null) return '未识别尾号';
  if (tailDigit === 1 || tailDigit === 6) return '每周一限行';
  if (tailDigit === 2 || tailDigit === 7) return '每周二限行';
  if (tailDigit === 3 || tailDigit === 8) return '每周三限行';
  if (tailDigit === 4 || tailDigit === 9) return '每周四限行';
  return '每周五限行';
}
