declare function constexpr (condition: string): boolean

export function invalidSyntax () {
  if (constexpr('MEMORY64 ==')) return 1
  return 0
}
