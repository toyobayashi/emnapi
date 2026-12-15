#include <node_api.h>
#include "../common.h"
#include <wasi/libc.h>
#include <time.h>

// Verifies emnapi's __wasilibc_futex_wait_maybe_busy hook honors wasi-libc's
// documented negative-errno contract. We call __wasilibc_futex_wait directly
// with a relative timeout that always expires (nothing else touches the futex
// word), so the only correct non-zero result is -ETIMEDOUT (-73 on wasi).
// The pre-fix hook returned +ETIMEDOUT; this asserts the sign.
//
// `clock` is unused on the relative-timeout path (wasi-libc futex.c never reads
// it there), so 0 is passed to avoid wasi-libc's pointer-based clockid_t /
// CLOCK_REALTIME header quirks.
static napi_value FutexTimeout(napi_env env, napi_callback_info info) {
  volatile int futex = 0;
  struct timespec at;
  at.tv_sec = 0;
  at.tv_nsec = 50 * 1000 * 1000; // 50 ms
  int r = __wasilibc_futex_wait(&futex, 0, (clockid_t)0, &at, 0);
  napi_value result;
  NODE_API_CALL(env, napi_create_int32(env, r, &result));
  return result;
}

NAPI_MODULE_INIT() {
  napi_property_descriptor desc = DECLARE_NODE_API_PROPERTY("futex_timeout", FutexTimeout);
  NODE_API_CALL(env, napi_define_properties(env, exports, 1, &desc));
  return exports;
}