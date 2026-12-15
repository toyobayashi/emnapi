declare function constexpr (condition: string): boolean

export function unknownName () {
  if (constexpr('MEMMORY64 == 1')) return 1
  return 0
}
