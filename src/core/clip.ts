/**
 * Компактный вывод команды для контекста и терминала: начало (что запускалось)
 * и конец (почему упало) вместо первых N строк, где причина часто отрезана.
 */
export function headTailLines(text: string, limit = 12): string[] {
    const lines = String(text ?? '').split('\n');
    if (lines.length <= limit) return lines;
    const head = Math.max(1, Math.ceil(limit / 3));
    const tail = Math.max(1, limit - head - 1);
    return [...lines.slice(0, head), '…', ...lines.slice(-tail)];
}
