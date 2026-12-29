#include <node_api.h>
#include "../common.h"

static void CallJs(napi_env env, napi_value cb, void* context, void* data) {
  NODE_API_BASIC_ASSERT_RETURN_VOID(false, "The queue stays empty");
}

static napi_value Run(napi_env env, napi_callback_info info) {
  napi_value name;
  napi_threadsafe_function tsfn;
  NODE_API_CALL(env,
      napi_create_string_utf8(env, "tsfn ref", NAPI_AUTO_LENGTH, &name));
  NODE_API_CALL(env, napi_create_threadsafe_function(
      env, NULL, NULL, name, 0, 1, NULL, NULL, NULL, CallJs, &tsfn));
  NODE_API_CALL(env, napi_ref_threadsafe_function(env, tsfn));
  NODE_API_CALL(env, napi_ref_threadsafe_function(env, tsfn));
  NODE_API_CALL(env, napi_unref_threadsafe_function(env, tsfn));
  return NULL;
}

NAPI_MODULE_INIT() {
  napi_value run;
  NODE_API_CALL(env, napi_create_function(env, NULL, 0, Run, NULL, &run));
  return run;
}
