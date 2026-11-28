import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export async function resolve(specifier, context, nextResolve) {
  if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    !specifier.endsWith('.ts') &&
    !specifier.endsWith('.js') &&
    !specifier.endsWith('.mjs') &&
    !specifier.endsWith('.cjs') &&
    !specifier.endsWith('.json')
  ) {
    const candidate = `${specifier}.ts`
    if (context.parentURL) {
      try {
        const resolvedUrl = new URL(candidate, context.parentURL)
        if (existsSync(fileURLToPath(resolvedUrl))) {
          return nextResolve(candidate, context)
        }
      } catch {
        // Fall through to default resolution.
      }
    }
  }
  return nextResolve(specifier, context)
}
