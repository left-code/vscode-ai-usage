export interface FormatOptions {
    /** BCP 47 locale; defaults to the host locale. */
    locale?: string;
    /** IANA zone; defaults to the host zone. */
    timeZone?: string;
}

function dayKey(date: Date, options: FormatOptions): string {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: options.timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(date);
}

function clock(date: Date, options: FormatOptions): string {
    return new Intl.DateTimeFormat(options.locale, {
        timeZone: options.timeZone,
        hour: '2-digit',
        minute: '2-digit',
        // Always 24 h ("13:12"), whatever the locale would otherwise pick (e.g. en-US: PM).
        hourCycle: 'h23',
    }).format(date);
}

function weekday(date: Date, options: FormatOptions): string {
    return new Intl.DateTimeFormat(options.locale, {
        timeZone: options.timeZone,
        weekday: 'long',
    }).format(date);
}

export function isValidDate(value: unknown): value is Date {
    return value instanceof Date && !Number.isNaN(value.getTime());
}

/** Parses an ISO-8601 string; anything else is `undefined`. */
export function parseIsoDate(value: unknown): Date | undefined {
    if (typeof value !== 'string' || value.trim() === '') {
        return undefined;
    }
    const date = new Date(value);
    return isValidDate(date) ? date : undefined;
}

/** `13:12`, or `Monday 13:12` when the moment is not today. */
export function formatClock(date: Date, now: Date, options: FormatOptions = {}): string {
    const time = clock(date, options);
    return dayKey(date, options) === dayKey(now, options)
        ? time
        : `${weekday(date, options)} ${time}`;
}

/** Reset label for a short window: `14:20` (weekday prefixed when not today). */
export function formatShortReset(date: Date | undefined, now: Date, options?: FormatOptions) {
    return date ? formatClock(date, now, options) : 'unknown';
}

/** Reset label for a weekly window: `Friday 11:47`. */
export function formatWeeklyReset(date: Date | undefined, options: FormatOptions = {}) {
    return date ? `${weekday(date, options)} ${clock(date, options)}` : 'unknown';
}

/** `just now`, `5 min ago`, `2 h ago`, `3 d ago`. */
export function formatAge(ageMs: number): string {
    const minutes = Math.floor(Math.max(0, ageMs) / 60_000);
    if (minutes < 1) {
        return 'just now';
    }
    if (minutes < 60) {
        return `${minutes} min ago`;
    }
    const hours = Math.floor(minutes / 60);
    return hours < 48 ? `${hours} h ago` : `${Math.floor(hours / 24)} d ago`;
}
