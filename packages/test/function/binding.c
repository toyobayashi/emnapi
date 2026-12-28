#include <js_native_api.h>
#include "../common.h"
#include "../entry_point.h"

static napi_value TestCreateFunctionParameters(napi_env env,
                                               napi_callback_info info) {
  napi_status status;
  napi_value result, return_value;

  NODE_API_CALL(env, napi_create_object(env, &return_value));

  status = napi_create_function(NULL,
                                "TrackedFunction",
                                NAPI_AUTO_LENGTH,
                                TestCreateFunctionParameters,
                                NULL,
                                &result);

  add_returned_status(env,
                      "envIsNull",
                      return_value,
                      "Invalid argument",
                      napi_invalid_arg,
                      status);

  napi_create_function(env,
                       NULL,
                       NAPI_AUTO_LENGTH,
                       TestCreateFunctionParameters,
                       NULL,
                       &result);

  add_last_status(env, "nameIsNull", return_value);

  napi_create_function(env,
                       "TrackedFunction",
                       NAPI_AUTO_LENGTH,
                       NULL,
                       NULL,
                       &result);

  add_last_status(env, "cbIsNull", return_value);

  napi_create_function(env,
                       "TrackedFunction",
                       NAPI_AUTO_LENGTH,
                       TestCreateFunctionParameters,
                       NULL,
                       NULL);

  add_last_status(env, "resultIsNull", return_value);

  return return_value;
}

static napi_value ReturnThis(napi_env env, napi_callback_info info) {
  napi_value receiver;
  NODE_API_CALL(env, napi_get_cb_info(env, info, NULL, NULL, &receiver, NULL));
  return receiver;
}

static napi_value TestCallFunction(napi_env env, napi_callback_info info) {
  size_t argc = 10;
  napi_value args[10];
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));

  NODE_API_ASSERT(env, argc > 0, "Wrong number of arguments");

  napi_valuetype valuetype0;
  NODE_API_CALL(env, napi_typeof(env, args[0], &valuetype0));

  NODE_API_ASSERT(env, valuetype0 == napi_function,
      "Wrong type of arguments. Expects a function as first argument.");

  napi_value* argv = args + 1;
  argc = argc - 1;

  napi_value global;
  NODE_API_CALL(env, napi_get_global(env, &global));

  napi_value result;
  NODE_API_CALL(env, napi_call_function(env, global, args[0], argc, argv, &result));

  return result;
}

static napi_value TestFunctionName(napi_env env, napi_callback_info info) {
  return NULL;
}

static void finalize_function(napi_env env, void* data, void* hint) {
  napi_ref ref = data;

  // Retrieve the JavaScript undefined value.
  napi_value undefined;
  NODE_API_CALL_RETURN_VOID(env, napi_get_undefined(env, &undefined));

  // Retrieve the JavaScript function we must call.
  napi_value js_function;
  NODE_API_CALL_RETURN_VOID(env, napi_get_reference_value(env, ref, &js_function));

  // Call the JavaScript function to indicate that the generated JavaScript
  // function is about to be gc-ed.
  NODE_API_CALL_RETURN_VOID(env, napi_call_function(env,
                                                undefined,
                                                js_function,
                                                0,
                                                NULL,
                                                NULL));

  // Destroy the persistent reference to the function we just called so as to
  // properly clean up.
  NODE_API_CALL_RETURN_VOID(env, napi_delete_reference(env, ref));
}

static napi_value MakeTrackedFunction(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value js_finalize_cb;
  napi_valuetype arg_type;

  // Retrieve and validate from the arguments the function we will use to
  // indicate to JavaScript that the function we are about to create is about to
  // be gc-ed.
  NODE_API_CALL(env, napi_get_cb_info(env,
                                  info,
                                  &argc,
                                  &js_finalize_cb,
                                  NULL,
                                  NULL));
  NODE_API_ASSERT(env, argc == 1, "Wrong number of arguments");
  NODE_API_CALL(env, napi_typeof(env, js_finalize_cb, &arg_type));
  NODE_API_ASSERT(env, arg_type == napi_function, "Argument must be a function");

  // Dynamically create a function.
  napi_value result;
  NODE_API_CALL(env, napi_create_function(env,
                                      "TrackedFunction",
                                      NAPI_AUTO_LENGTH,
                                      TestFunctionName,
                                      NULL,
                                      &result));

  // Create a strong reference to the function we will call when the tracked
  // function is about to be gc-ed.
  napi_ref js_finalize_cb_ref;
  NODE_API_CALL(env, napi_create_reference(env,
                                       js_finalize_cb,
                                       1,
                                       &js_finalize_cb_ref));

  // Attach a finalizer to the dynamically created function and pass it the
  // strong reference we created in the previous step.
  NODE_API_CALL(env, napi_wrap(env,
                           result,
                           js_finalize_cb_ref,
                           finalize_function,
                           NULL,
                           NULL));

  return result;
}

static napi_value TestCreateFunctionKeyword(napi_env env, napi_callback_info info) {
  napi_value result;
  NODE_API_CALL(env, napi_create_function(env,
                                      "catch",
                                      NAPI_AUTO_LENGTH,
                                      TestFunctionName,
                                      NULL,
                                      &result));
  return result;
}

static char function_data;
static char constructor_data;

static napi_value NamedCallback(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value arg, receiver, new_target;
  void* data;
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, &arg, &receiver, &data));
  NODE_API_CALL(env, napi_get_new_target(env, info, &new_target));
  NODE_API_ASSERT(env, argc == 1, "Expected a callback argument");

  if (new_target != NULL) {
    NODE_API_ASSERT(env, data == &constructor_data, "Unexpected constructor data");
    NODE_API_CALL(env, napi_set_named_property(env, receiver, "value", arg));
    return NULL;
  }

  NODE_API_ASSERT(env, data == &function_data, "Unexpected function data");
  return arg;
}

static napi_value CreateNamedCallable(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value args[2], result;
  char name[128];
  size_t length;
  bool is_class;
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));
  NODE_API_ASSERT(env, argc == 2, "Expected a name and a class flag");
  NODE_API_CALL(env, napi_get_value_string_utf8(env, args[0], name, sizeof(name), &length));
  NODE_API_CALL(env, napi_get_value_bool(env, args[1], &is_class));

  if (is_class) {
    NODE_API_CALL(env, napi_define_class(env, name, length, NamedCallback,
                                         &constructor_data, 0, NULL, &result));
  } else {
    NODE_API_CALL(env, napi_create_function(env, name, length, NamedCallback,
                                            &function_data, &result));
  }
  return result;
}

EXTERN_C_START
napi_value Init(napi_env env, napi_value exports) {
  napi_value fn1;
  NODE_API_CALL(env, napi_create_function(
      env, NULL, NAPI_AUTO_LENGTH, TestCallFunction, NULL, &fn1));

  napi_value fn2;
  NODE_API_CALL(env, napi_create_function(
      env, "Name", NAPI_AUTO_LENGTH, TestFunctionName, NULL, &fn2));

  napi_value fn3;
  NODE_API_CALL(env, napi_create_function(
      env, "Name_extra", 5, TestFunctionName, NULL, &fn3));

  napi_value fn4;
  NODE_API_CALL(env, napi_create_function(env,
                                      "MakeTrackedFunction",
                                      NAPI_AUTO_LENGTH,
                                      MakeTrackedFunction,
                                      NULL,
                                      &fn4));

  napi_value fn5;
  NODE_API_CALL(env, napi_create_function(env,
                                      "TestCreateFunctionParameters",
                                      NAPI_AUTO_LENGTH,
                                      TestCreateFunctionParameters,
                                      NULL,
                                      &fn5));

  napi_value fn6;
  NODE_API_CALL(env, napi_create_function(env,
                                      "TestCreateFunctionKeyword",
                                      NAPI_AUTO_LENGTH,
                                      TestCreateFunctionKeyword,
                                      NULL,
                                      &fn6));

  napi_value anonymous;
  NODE_API_CALL(env,
      napi_create_function(env, NULL, 0, ReturnThis, NULL, &anonymous));
  NODE_API_CALL(env,
      napi_set_named_property(env, exports, "AnonymousReturnThis", anonymous));

  NODE_API_CALL(env, napi_set_named_property(env, exports, "TestCall", fn1));
  NODE_API_CALL(env, napi_set_named_property(env, exports, "TestName", fn2));
  NODE_API_CALL(env, napi_set_named_property(env, exports, "TestNameShort", fn3));
  NODE_API_CALL(env, napi_set_named_property(env,
                                         exports,
                                         "MakeTrackedFunction",
                                         fn4));

  NODE_API_CALL(env, napi_set_named_property(env,
                                         exports,
                                         "TestCreateFunctionParameters",
                                         fn5));

  NODE_API_CALL(env, napi_set_named_property(env,
                                         exports,
                                         "TestCreateFunctionKeyword",
                                         fn6));

  napi_value create_named_callable;
  NODE_API_CALL(env, napi_create_function(env, "createNamedCallable",
                                          NAPI_AUTO_LENGTH, CreateNamedCallable,
                                          NULL, &create_named_callable));
  NODE_API_CALL(env, napi_set_named_property(env, exports, "createNamedCallable",
                                             create_named_callable));

  return exports;
}
EXTERN_C_END
