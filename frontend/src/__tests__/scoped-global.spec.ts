// @vitest-environment node
// Reads source files off disk rather than importing them, like import-cycles.spec.ts.
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { compileStyle, parse } from '@vue/compiler-sfc'
import postcss from 'postcss'
import { describe, expect, it } from 'vitest'
import { SRC, sourceFiles } from './imports'

/**
 * In a scoped style, Vue's compiler keeps only what is inside `:global(…)` and drops the
 * rest of the selector. `:global([data-motion]) .lab-packet` shipped as
 * `[data-motion] { display: none }`, which hid `<html>` itself at *calm* and *paused*:
 * /lab went white, and so did every page after it until a reload, because the chunk's
 * CSS stays on the page. Nothing failed, because the result is a valid rule.
 *
 * So every rule here that uses `:global(` goes through the compiler on its own and has
 * to come out with each part of its selector still in it. A scoped rule that needs an
 * ancestor on the root doesn't need `:global` at all: scoping marks the last compound
 * only, so `[data-motion] .x` already reads as "an .x of mine under [data-motion]".
 */

const vueFiles = sourceFiles(SRC).filter((path) => path.endsWith('.vue'))

/** What the selector should still say once compiled: the `:global()` wrappers unwrapped. */
function unwrapped(selector: string): string {
  return selector.replace(/:global\(([^()]*)\)/g, '$1').replace(/\s+/g, ' ').trim()
}

/** The compiled selector with the scope attribute taken back out. */
function descoped(selector: string, id: string): string {
  return selector.replaceAll(`[${id}]`, '').replace(/\s+/g, ' ').trim()
}

const cases = vueFiles.flatMap((path) => {
  const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
  return descriptor.styles
    .filter((style) => style.scoped)
    .flatMap((style) => {
      const rules: string[] = []
      postcss.parse(style.content).walkRules((rule) => {
        if (rule.selector.includes(':global(')) rules.push(rule.selector)
      })
      return rules.map((selector) => ({ file: relative(SRC, path).replaceAll('\\', '/'), selector }))
    })
})

describe('scoped styles keep the whole of a :global() selector', () => {
  it('finds the files it reads', () => {
    expect(vueFiles.length).toBeGreaterThan(20)
  })

  it.each(cases)('$file: $selector', ({ selector }) => {
    const id = 'data-v-spec'
    const { code, errors } = compileStyle({
      source: `${selector} { color: red; }`,
      filename: 'spec.vue',
      id,
      scoped: true,
    })
    expect(errors).toEqual([])
    const compiled = postcss.parse(code).first as postcss.Rule
    expect(descoped(compiled.selector, id)).toBe(unwrapped(selector))
  })
})
