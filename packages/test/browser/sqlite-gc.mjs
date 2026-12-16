export async function gcUntil (name, condition) {
  for (let i = 0; i < 50; i++) {
    if (condition()) return
    globalThis.gc?.()
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  throw new Error('Test ' + name + ' failed')
}
