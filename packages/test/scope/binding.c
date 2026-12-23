#include <js_native_api.h>
#include "../common.h"
#include "../entry_point.h"
// #include <string.h>

// these tests validate the handle scope functions in the normal
// flow.  Forcing gc behavior to fully validate they are doing
// the right right thing would be quite hard so we keep it
// simple for now.

static napi_value NewScope(napi_env env, napi_callback_info info) {
  napi_handle_scope scope;
  napi_value output = NULL;

  NODE_API_CALL(env, napi_open_handle_scope(env, &scope));
  NODE_API_CALL(env, napi_create_object(env, &output));
  NODE_API_CALL(env, napi_close_handle_scope(env, scope));
  return NULL;
}

static napi_value NewScopeEscape(napi_env env, napi_callback_info info) {
  napi_escapable_handle_scope scope;
  napi_value output = NULL;
  napi_value escapee = NULL;

  NODE_API_CALL(env, napi_open_escapable_handle_scope(env, &scope));
  NODE_API_CALL(env, napi_create_object(env, &output));
  NODE_API_CALL(env, napi_escape_handle(env, scope, output, &escapee));
  NODE_API_CALL(env, napi_close_escapable_handle_scope(env, scope));
  return escapee;
}

static napi_value NewScopeEscapeTwice(napi_env env, napi_callback_info info) {
  napi_escapable_handle_scope scope;
  napi_value output = NULL;
  napi_value escapee = NULL;
  napi_status status;

  NODE_API_CALL(env, napi_open_escapable_handle_scope(env, &scope));
  NODE_API_CALL(env, napi_create_object(env, &output));
  NODE_API_CALL(env, napi_escape_handle(env, scope, output, &escapee));
  status = napi_escape_handle(env, scope, output, &escapee);
  NODE_API_ASSERT(env, status == napi_escape_called_twice, "Escaping twice fails");
  NODE_API_CALL(env, napi_close_escapable_handle_scope(env, scope));
  return NULL;
}

// Escaping a handle must not change what the other handles of the scope, or the
// escaped handle itself, refer to.
static napi_value NewScopeEscapeKeepsHandles(napi_env env,
                                             napi_callback_info info) {
  napi_escapable_handle_scope scope;
  napi_value first, second, third, escapee, inner;
  napi_handle_scope inner_scope;
  int32_t value;

  NODE_API_CALL(env, napi_open_escapable_handle_scope(env, &scope));
  NODE_API_CALL(env, napi_create_int32(env, 1, &first));
  NODE_API_CALL(env, napi_create_int32(env, 2, &second));
  NODE_API_CALL(env, napi_open_handle_scope(env, &inner_scope));
  NODE_API_CALL(env, napi_create_int32(env, 3, &inner));
  NODE_API_CALL(env, napi_escape_handle(env, scope, second, &escapee));
  NODE_API_CALL(env, napi_get_value_int32(env, inner, &value));
  NODE_API_ASSERT(env, value == 3, "handle of the inner scope is unchanged");
  NODE_API_CALL(env, napi_close_handle_scope(env, inner_scope));
  NODE_API_CALL(env, napi_create_int32(env, 4, &third));

  NODE_API_CALL(env, napi_get_value_int32(env, first, &value));
  NODE_API_ASSERT(env, value == 1, "first handle is unchanged");
  NODE_API_CALL(env, napi_get_value_int32(env, second, &value));
  NODE_API_ASSERT(env, value == 2, "escaped handle is unchanged");
  NODE_API_CALL(env, napi_get_value_int32(env, third, &value));
  NODE_API_ASSERT(env, value == 4, "third handle is unchanged");
  NODE_API_CALL(env, napi_close_escapable_handle_scope(env, scope));

  // A new handle must not reuse the slot of the escaped one.
  NODE_API_CALL(env, napi_create_int32(env, 5, &third));
  return escapee;
}

// A handle that already belongs to an outer scope can be escaped as well, and
// it uses up the one allowed escape.
static napi_value NewScopeEscapeOuterHandle(napi_env env,
                                            napi_callback_info info) {
  napi_escapable_handle_scope scope;
  napi_value outer, output, escapee, unused;
  napi_status status;

  NODE_API_CALL(env, napi_create_int32(env, 1, &outer));
  NODE_API_CALL(env, napi_open_escapable_handle_scope(env, &scope));
  NODE_API_CALL(env, napi_create_int32(env, 2, &output));
  NODE_API_CALL(env, napi_escape_handle(env, scope, outer, &escapee));
  status = napi_escape_handle(env, scope, output, &unused);
  NODE_API_ASSERT(env, status == napi_escape_called_twice, "Escaping twice fails");
  NODE_API_CALL(env, napi_close_escapable_handle_scope(env, scope));
  return escapee;
}

static napi_value NewScopeWithException(napi_env env, napi_callback_info info) {
  napi_handle_scope scope;
  size_t argc;
  napi_value exception_function;
  napi_status status;
  napi_value output = NULL;

  NODE_API_CALL(env, napi_open_handle_scope(env, &scope));
  NODE_API_CALL(env, napi_create_object(env, &output));

  argc = 1;
  NODE_API_CALL(env, napi_get_cb_info(
      env, info, &argc, &exception_function, NULL, NULL));

  status = napi_call_function(
      env, output, exception_function, 0, NULL, NULL);
  NODE_API_ASSERT(env, status == napi_pending_exception,
      "Function should have thrown.");

  // Closing a handle scope should still work while an exception is pending.
  NODE_API_CALL(env, napi_close_handle_scope(env, scope));
  return NULL;
}

EXTERN_C_START
napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor properties[] = {
    DECLARE_NODE_API_PROPERTY("NewScope", NewScope),
    DECLARE_NODE_API_PROPERTY("NewScopeEscape", NewScopeEscape),
    DECLARE_NODE_API_PROPERTY("NewScopeEscapeTwice", NewScopeEscapeTwice),
    DECLARE_NODE_API_PROPERTY("NewScopeEscapeKeepsHandles", NewScopeEscapeKeepsHandles),
    DECLARE_NODE_API_PROPERTY("NewScopeEscapeOuterHandle", NewScopeEscapeOuterHandle),
    DECLARE_NODE_API_PROPERTY("NewScopeWithException", NewScopeWithException),
  };

  NODE_API_CALL(env, napi_define_properties(
      env, exports, sizeof(properties) / sizeof(*properties), properties));

  return exports;
}
EXTERN_C_END
