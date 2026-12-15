declare function constexpr (condition: string): boolean

export function definedName () {
  if (constexpr('defined(MISSING)')) return 1
  return 0
}
