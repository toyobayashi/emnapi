#include <node_api.h>
#include "../common.h"

#define MAX_ARGUMENTS 10
#define RESERVED_ARGS 3

static napi_value CaptureCallbackException(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value callback;
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, &callback, NULL, NULL));

  napi_value resource_name;
  napi_value receiver;
  napi_async_context context;
  NODE_API_CALL(env, napi_create_string_utf8(
      env, "test", NAPI_AUTO_LENGTH, &resource_name));
  NODE_API_CALL(env, napi_get_global(env, &receiver));
  NODE_API_CALL(env, napi_async_init(env, NULL, resource_name, &context));

  napi_status status = napi_make_callback(
      env, context, receiver, callback, 0, NULL, NULL);
  NODE_API_CALL(env, napi_async_destroy(env, context));
  NODE_API_ASSERT(env, status == napi_pending_exception,
                  "Expected pending exception status");

  bool pending;
  NODE_API_CALL(env, napi_is_exception_pending(env, &pending));
  NODE_API_ASSERT(env, pending, "Expected a pending exception");

  napi_value error;
  NODE_API_CALL(env, napi_get_and_clear_last_exception(env, &error));
  return error;
}

static napi_value MakeCallbackWithoutContext(napi_env env, napi_callback_info info) {
  size_t argc = 3;
  napi_value args[3];
  napi_value result;
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));
  NODE_API_ASSERT(env, argc == 3, "Wrong number of arguments");
  NODE_API_CALL(env,
      napi_make_callback(env, NULL, args[0], args[1], 1, &args[2], &result));
  return result;
}

static napi_value MakeCallback(napi_env env, napi_callback_info info) {
  size_t argc = MAX_ARGUMENTS;
  size_t n;
  napi_value args[MAX_ARGUMENTS];
  // NOLINTNEXTLINE (readability/null_usage)
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));

  NODE_API_ASSERT(env, argc > 0, "Wrong number of arguments");

  napi_value resource = args[0];
  napi_value recv = args[1];
  napi_value func = args[2];

  napi_value argv[MAX_ARGUMENTS - RESERVED_ARGS];
  for (n = RESERVED_ARGS; n < argc; n += 1) {
    argv[n - RESERVED_ARGS] = args[n];
  }

  napi_valuetype func_type;

  NODE_API_CALL(env, napi_typeof(env, func, &func_type));

  napi_value resource_name;
  NODE_API_CALL(env, napi_create_string_utf8(
      env, "test", NAPI_AUTO_LENGTH, &resource_name));

  napi_async_context context;
  NODE_API_CALL(env, napi_async_init(env, resource, resource_name, &context));

  napi_value result;
  if (func_type == napi_function) {
    NODE_API_CALL(env, napi_make_callback(
        env, context, recv, func, argc - RESERVED_ARGS, argv, &result));
  } else {
    NODE_API_ASSERT(env, false, "Unexpected argument type");
  }

  NODE_API_CALL(env, napi_async_destroy(env, context));

  return result;
}

static
napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor extra_tests[] = {
    DECLARE_NODE_API_PROPERTY("captureCallbackException", CaptureCallbackException),
    DECLARE_NODE_API_PROPERTY("makeCallbackWithoutContext", MakeCallbackWithoutContext),
  };
  NODE_API_CALL(env, napi_define_properties(env, exports, 2, extra_tests));
  napi_value fn;
  NODE_API_CALL(env, napi_create_function(
      // NOLINTNEXTLINE (readability/null_usage)
      env, NULL, NAPI_AUTO_LENGTH, MakeCallback, NULL, &fn));
  NODE_API_CALL(env, napi_set_named_property(env, exports, "makeCallback", fn));
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
