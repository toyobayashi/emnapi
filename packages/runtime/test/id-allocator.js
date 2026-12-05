import assert from 'node:assert/strict'
import { CountIdReuseAllocator } from '@emnapi/runtime'

// Runs `rounds` of: acquire `batch` ids, then release them in acquire order.
// Every acquired id is checked against a plain FIFO model, so reuse order must
// not change. With `warmup` free ids left over, the free list never fully
// drains, which used to keep every consumed entry in the backing array.
function churn ({ warmup, batch, rounds }) {
  const allocator = new CountIdReuseAllocator(1)
  const model = []
  let nextId = 1
  const acquire = () => {
    const id = allocator.aquire()
    assert.strictEqual(id, model.length ? model.shift() : nextId++)
    return id
  }
  const release = (id) => {
    allocator.release(id)
    model.push(id)
  }

  const initial = Array.from({ length: warmup }, acquire)
  initial.forEach(release)
  let maxLength = 0
  for (let r = 0; r < rounds; r++) {
    const ids = Array.from({ length: batch }, acquire)
    ids.forEach(release)
    maxLength = Math.max(maxLength, allocator._freeList.length)
  }
  assert.strictEqual(allocator.next, nextId)
  return maxLength
}

// One free id stays behind on every acquire/release pair.
let length = churn({ warmup: 2, batch: 1, rounds: 100000 })
assert.ok(length <= 2048, `free list must not grow under interleaved acquire/release (length ${length})`)

// A big burst, then smaller batches that never use every free id.
length = churn({ warmup: 5000, batch: 3000, rounds: 200 })
assert.ok(length <= 2 * 5000 + 1024, `free list must stay bounded by about twice the free ids (length ${length})`)

console.log('ok - CountIdReuseAllocator reuses ids in FIFO order with a bounded free list')
