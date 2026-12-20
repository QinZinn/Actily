export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

export function createFixedClock(isoOrDate: string | Date): Clock {
  let current = typeof isoOrDate === "string" ? new Date(isoOrDate) : new Date(isoOrDate.getTime());
  return {
    now: () => new Date(current.getTime()),
  };
}

export function createMutableClock(start: Date): Clock & {
  advanceByDays(days: number): void;
  advanceByHours(hours: number): void;
  set(next: Date): void;
} {
  let currentMs = start.getTime();
  return {
    now: () => new Date(currentMs),
    advanceByDays(days: number) {
      currentMs += days * 24 * 60 * 60 * 1000;
    },
    advanceByHours(hours: number) {
      currentMs += hours * 60 * 60 * 1000;
    },
    set(next: Date) {
      currentMs = next.getTime();
    },
  };
}

export function resolveRequestClock(req?: Request): Clock {
  if (
    req &&
    process.env.ENABLE_TEST_CLOCK === "true" &&
    process.env.NODE_ENV !== "production"
  ) {
    const headerVal = req.headers.get("x-actily-test-now");
    if (headerVal) {
      const parsed = new Date(headerVal);
      if (!Number.isNaN(parsed.getTime())) {
        return createFixedClock(parsed);
      }
    }
  }
  return systemClock;
}
