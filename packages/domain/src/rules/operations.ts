import { z } from 'zod';

export const LEAD_SOURCES = ['WEB', 'PHONE', 'EMAIL', 'PARTNER'] as const;
export const COMPLEXITY_BANDS = ['GREEN', 'YELLOW', 'RED'] as const;
export const SERVICE_TIERS = ['RN', 'LPN', 'CNA'] as const;
export const MAX_COMMERCIAL_CENTS = 2_147_483_647;

export const rateLinesSchema = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  hourly: z.record(z.enum(SERVICE_TIERS), z.number().int().positive().max(MAX_COMMERCIAL_CENTS)),
  meteredUnitCents: z.number().int().positive().max(MAX_COMMERCIAL_CENTS),
});

export type RateLines = z.infer<typeof rateLinesSchema>;

export const estimateSchema = z.object({
  currency: rateLinesSchema.shape.currency,
  tier: z.enum(SERVICE_TIERS),
  weeklyHours: z.number().int().min(1).max(168),
  hourlyCents: z.number().int().positive(),
  meteredUnitCents: z.number().int().positive(),
  meteredQuantity: z.literal(0),
  weeklyCents: z.number().int().positive().max(MAX_COMMERCIAL_CENTS),
});

export function estimateQuote(
  rates: RateLines,
  tier: (typeof SERVICE_TIERS)[number],
  weeklyHours: number,
  cap: number,
) {
  const hourlyCents = rates.hourly[tier];
  const weeklyCents = hourlyCents * weeklyHours;
  if (weeklyCents > cap || cap > MAX_COMMERCIAL_CENTS) return null;
  return estimateSchema.parse({
    currency: rates.currency,
    tier,
    weeklyHours,
    hourlyCents,
    weeklyCents,
    meteredUnitCents: rates.meteredUnitCents,
    meteredQuantity: 0,
  });
}

interface BusinessWindow {
  dayOfWeek: number;
  isOpen: boolean;
  opensAtMin: number | null;
  closesAtMin: number | null;
  timeZone: string;
}

export function callbackDeadline(
  receivedAt: Date,
  minutes: number,
  calendar: readonly BusinessWindow[],
  holidayDates: ReadonlySet<string>,
): Date | null {
  const open = calendar.filter(
    (day) =>
      day.isOpen &&
      day.opensAtMin !== null &&
      day.closesAtMin !== null &&
      day.opensAtMin >= 0 &&
      day.closesAtMin <= 1440 &&
      day.closesAtMin > day.opensAtMin,
  );
  const timeZone = open[0]?.timeZone;
  if (!timeZone || open.some((day) => day.timeZone !== timeZone)) return null;
  const calendarDate = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const minuteMs = 60_000;
  let remaining = minutes * minuteMs;
  const end = +receivedAt + 366 * 24 * 60 * minuteMs;
  for (let stamp = +receivedAt; stamp < end;) {
    const at = new Date(stamp);
    const date = calendarDate.format(at);
    const weekday = new Date(date + 'T00:00:00Z').getUTCDay() || 7;
    const window = open.find((day) => day.dayOfWeek === weekday);
    const [hour, minute] = clock.format(at).split(':').map(Number);
    const localMinute = hour! * 60 + minute!;
    const next = stamp + (minuteMs - (stamp % minuteMs));
    if (
      window &&
      !holidayDates.has(date) &&
      localMinute >= window.opensAtMin! &&
      localMinute < window.closesAtMin!
    ) {
      remaining -= next - stamp;
      if (remaining <= 0) return new Date(next + remaining);
    }
    stamp = next;
  }
  return null;
}
