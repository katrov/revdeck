/**
 * Авто-выбор линз по составу diff. Правила консервативны: подключают только
 * линзы, чей домен явно затронут путями файлов, чтобы не раздувать план на
 * каждом ревью. Результат добавляется к `review.roles` из конфига, а не
 * подменяет его.
 */
const LENS_PATH_RULES: Array<{ roles: string[]; pattern: RegExp }> = [
    { roles: ['data'], pattern: /(^|\/)(migrations?|database|db|schema)(\/|\.|$)/i },
    { roles: ['security'], pattern: /(^|\/)(auth|security|crypto|permissions?|payments?|billing)(\/|\.|$)/i },
    { roles: ['api', 'compatibility'], pattern: /(^|\/)(openapi|swagger|proto)(\/|\.|$)/i },
    { roles: ['dependencies'], pattern: /(^|\/)(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|go\.sum|composer\.lock|Gemfile\.lock|poetry\.lock|uv\.lock)$/i },
    { roles: ['build'], pattern: /(^|\/)(\.github\/workflows\/|\.gitlab-ci\.yml|circleci|buildkite|Dockerfile|Jenkinsfile)/i },
    { roles: ['ux'], pattern: /(^|\/)ui\/|\.(svelte|vue)$|(^|\/)(i18n|locales?|translations?)\//i },
];

export function detectLenses(files: readonly { path: string }[]): string[] {
    const found: string[] = [];
    for (const file of files) {
        for (const rule of LENS_PATH_RULES) {
            if (rule.pattern.test(file.path)) {
                for (const role of rule.roles) if (!found.includes(role)) found.push(role);
            }
        }
    }
    return found;
}

/** Роли конфига + обнаруженные по diff, без дублей и с сохранением порядка конфига. */
export function withDetectedLenses(configured: readonly string[], files: readonly { path: string }[]): string[] {
    return [...configured, ...detectLenses(files).filter((role) => !configured.includes(role))];
}
