export interface Logger {
    info(message: string): void;
    warn(message: string): void;
    error(message: string): void;
    /** Only emitted when the `aiUsage.debug` setting is on. */
    debug(message: string): void;
}

export const nullLogger: Logger = {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
};

const REDACTIONS: readonly [RegExp, string][] = [
    [/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]'],
    [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[redacted-jwt]'],
    [/\b(sk|rt|at)-[A-Za-z0-9_-]{16,}/g, '[redacted-key]'],
    [
        /((?:access|refresh|id)[_-]?token|api[_-]?key|authorization)(["']?\s*[:=]\s*["']?)[^\s"',}]+/gi,
        '$1$2[redacted]',
    ],
];

/** First line of tool output, stripped of anything that looks like a credential, and shortened. */
export function sanitizeToolOutput(text: string, maxLength = 200): string {
    const firstLine =
        text
            .split(/\r?\n/)
            .map((line) => line.trim())
            .find((line) => line.length > 0) ?? '';
    let result = firstLine;
    for (const [pattern, replacement] of REDACTIONS) {
        result = result.replace(pattern, replacement);
    }
    return result.length > maxLength ? `${result.slice(0, maxLength - 1)}…` : result;
}
