#include <js_native_api.h>

#ifdef __wasm__
#include <emnapi.h>
#endif

// #include <string.h>
// #include <stdlib.h>
#include "../common.h"
#include "../entry_point.h"

void* malloc(size_t size);
void free(void* p);

static napi_value Multiply(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value args[2];
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));

  NODE_API_ASSERT(env, argc == 2, "Wrong number of arguments");

  napi_valuetype valuetype0;
  NODE_API_CALL(env, napi_typeof(env, args[0], &valuetype0));

  NODE_API_ASSERT(env, valuetype0 == napi_object,
      "Wrong type of arguments. Expects a typed array as first argument.");

  napi_value input_array = args[0];
  bool is_typedarray;
  NODE_API_CALL(env, napi_is_typedarray(env, input_array, &is_typedarray));

  NODE_API_ASSERT(env, is_typedarray,
      "Wrong type of arguments. Expects a typed array as first argument.");

  napi_valuetype valuetype1;
  NODE_API_CALL(env, napi_typeof(env, args[1], &valuetype1));

  NODE_API_ASSERT(env, valuetype1 == napi_number,
      "Wrong type of arguments. Expects a number as second argument.");

  double multiplier;
  NODE_API_CALL(env, napi_get_value_double(env, args[1], &multiplier));

  napi_typedarray_type type;
  napi_value input_buffer;
  size_t byte_offset;
  size_t i, length;
  NODE_API_CALL(env, napi_get_typedarray_info(
      env, input_array, &type, &length, NULL, &input_buffer, &byte_offset));

  void* data;
  size_t byte_length;
  NODE_API_CALL(env, napi_get_arraybuffer_info(
      env, input_buffer, &data, &byte_length));

  napi_value output_buffer;
  void* output_ptr = NULL;
  NODE_API_CALL(env, napi_create_arraybuffer(
      env, byte_length, &output_ptr, &output_buffer));

#ifdef __wasm__
  int support_weakref = emnapi_is_support_weakref();
  void* address;
  bool runtime_allocated;
  emnapi_ownership ownership;
  emnapi_get_memory_address(env, input_buffer, &address, &ownership, &runtime_allocated);
  NODE_API_ASSERT(env, address == data, "input_buffer wrong address");
  NODE_API_ASSERT(env, ownership == (support_weakref ? emnapi_runtime : emnapi_userland), "input_buffer wrong ownership");
  NODE_API_ASSERT(env, runtime_allocated, "input_buffer wrong runtime_allocated");
  emnapi_get_memory_address(env, output_buffer, &address, &ownership, &runtime_allocated);
  NODE_API_ASSERT(env, address == output_ptr, "output_buffer wrong address");
  NODE_API_ASSERT(env, ownership == (support_weakref ? emnapi_runtime : emnapi_userland), "input_buffer wrong ownership");
  NODE_API_ASSERT(env, runtime_allocated, "output_buffer wrong runtime_allocated");
#endif

  napi_value output_array;
  NODE_API_CALL(env, napi_create_typedarray(
      env, type, length, output_buffer, byte_offset, &output_array));

  if (type == napi_uint8_array) {
    uint8_t* input_bytes = (uint8_t*)(data) + byte_offset;
    uint8_t* output_bytes = (uint8_t*)(output_ptr);
    for (i = 0; i < length; i++) {
      output_bytes[i] = (uint8_t)(input_bytes[i] * multiplier);
    }
#ifdef __wasm__
    emnapi_sync_memory(env, false, &output_buffer, 0, NAPI_AUTO_LENGTH);
#endif
  } else if (type == napi_float64_array) {
    double* input_doubles = (double*)((uint8_t*)(data) + byte_offset);
    double* output_doubles = (double*)(output_ptr);
    for (i = 0; i < length; i++) {
      output_doubles[i] = input_doubles[i] * multiplier;
    }
#ifdef __wasm__
    emnapi_sync_memory(env, false, &output_buffer, 0, NAPI_AUTO_LENGTH);
#endif
  } else {
    napi_throw_error(env, NULL,
        "Typed array was of a type not expected by test.");
#ifdef __wasm__
    if (!support_weakref) {
      free(data);
      free(output_ptr);
    }
#endif
    return NULL;
  }

#ifdef __wasm__
    if (!support_weakref) {
      free(data);
      free(output_ptr);
    }
#endif
  return output_array;
}

static void FinalizeCallback(node_api_basic_env env,
                             void* finalize_data,
                             void* finalize_hint) {
  free(finalize_data);
}

static napi_value External(napi_env env, napi_callback_info info) {
  const uint8_t nElem = 3;
  int8_t* externalData = malloc(nElem*sizeof(int8_t));
  externalData[0] = 0;
  externalData[1] = 1;
  externalData[2] = 2;

  napi_value output_buffer;
  NODE_API_CALL(env, napi_create_external_arraybuffer(
      env,
      externalData,
      nElem*sizeof(int8_t),
      FinalizeCallback,
      NULL,  // finalize_hint
      &output_buffer));

  napi_value output_array;
  NODE_API_CALL(env, napi_create_typedarray(env,
      napi_int8_array,
      nElem,
      output_buffer,
      0,
      &output_array));

  return output_array;
}


static napi_value EmptyExternalArrayBuffer(napi_env env, napi_callback_info info) {
  static unsigned char data;
  napi_value arraybuffer;
  NODE_API_CALL(env,
      napi_create_external_arraybuffer(env, &data, 0, NULL, NULL, &arraybuffer));
  return arraybuffer;
}

static napi_value NullArrayBuffer(napi_env env, napi_callback_info info) {
  static void* data = NULL;
  napi_value arraybuffer;
  NODE_API_CALL(env,
      napi_create_external_arraybuffer(env, data, 0, NULL, NULL, &arraybuffer));
  return arraybuffer;
}

static napi_value CreateTypedArray(napi_env env, napi_callback_info info) {
  size_t argc = 4;
  napi_value args[4];
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));

  NODE_API_ASSERT(env, argc == 2 || argc == 4, "Wrong number of arguments");

  napi_value input_array = args[0];
  napi_valuetype valuetype0;
  NODE_API_CALL(env, napi_typeof(env, input_array, &valuetype0));

  NODE_API_ASSERT(env, valuetype0 == napi_object,
      "Wrong type of arguments. Expects a typed array as first argument.");

  bool is_typedarray;
  NODE_API_CALL(env, napi_is_typedarray(env, input_array, &is_typedarray));

  NODE_API_ASSERT(env, is_typedarray,
      "Wrong type of arguments. Expects a typed array as first argument.");

  napi_valuetype valuetype1;
  napi_value input_buffer = args[1];
  NODE_API_CALL(env, napi_typeof(env, input_buffer, &valuetype1));

  NODE_API_ASSERT(env, valuetype1 == napi_object,
      "Wrong type of arguments. Expects an array buffer as second argument.");

  bool is_arraybuffer;
  NODE_API_CALL(env, napi_is_arraybuffer(env, input_buffer, &is_arraybuffer));

  NODE_API_ASSERT(env, is_arraybuffer,
      "Wrong type of arguments. Expects an array buffer as second argument.");

  napi_typedarray_type type;
  napi_value in_array_buffer;
  size_t byte_offset;
  size_t length;
  NODE_API_CALL(env, napi_get_typedarray_info(
      env, input_array, &type, &length, NULL, &in_array_buffer, &byte_offset));

  if (argc == 4) {
    napi_valuetype valuetype2;
    NODE_API_CALL(env, napi_typeof(env, args[2], &valuetype2));

    NODE_API_ASSERT(env, valuetype2 == napi_number,
        "Wrong type of arguments. Expects a number as third argument.");

    uint32_t uint32_length;
    NODE_API_CALL(env, napi_get_value_uint32(env, args[2], &uint32_length));
    length = uint32_length;

    napi_valuetype valuetype3;
    NODE_API_CALL(env, napi_typeof(env, args[3], &valuetype3));

    NODE_API_ASSERT(env, valuetype3 == napi_number,
        "Wrong type of arguments. Expects a number as third argument.");

    uint32_t uint32_byte_offset;
    NODE_API_CALL(env, napi_get_value_uint32(env, args[3], &uint32_byte_offset));
    byte_offset = uint32_byte_offset;
  }

  napi_value output_array;
  NODE_API_CALL(env, napi_create_typedarray(
      env, type, length, input_buffer, byte_offset, &output_array));

  return output_array;
}

static napi_value Detach(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1];
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));
  NODE_API_ASSERT(env, argc == 1, "Wrong number of arguments.");

  bool is_typedarray;
  NODE_API_CALL(env, napi_is_typedarray(env, args[0], &is_typedarray));
  NODE_API_ASSERT(
      env, is_typedarray,
      "Wrong type of arguments. Expects a typedarray as first argument.");

  napi_value arraybuffer;
  NODE_API_CALL(env,
      napi_get_typedarray_info(
          env, args[0], NULL, NULL, NULL, &arraybuffer, NULL));
  NODE_API_CALL(env, napi_detach_arraybuffer(env, arraybuffer));

  return NULL;
}

static napi_value IsDetached(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1];
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));
  NODE_API_ASSERT(env, argc == 1, "Wrong number of arguments.");

  napi_value array_buffer = args[0];
  bool is_arraybuffer;
  NODE_API_CALL(env, napi_is_arraybuffer(env, array_buffer, &is_arraybuffer));
  NODE_API_ASSERT(env, is_arraybuffer,
      "Wrong type of arguments. Expects an array buffer as first argument.");

  bool is_detached;
  NODE_API_CALL(env,
      napi_is_detached_arraybuffer(env, array_buffer, &is_detached));

  napi_value result;
  NODE_API_CALL(env, napi_get_boolean(env, is_detached, &result));

  return result;
}

static napi_value IsDetachedWithPendingException(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value arraybuffer;
  NODE_API_CALL(env,
      napi_get_cb_info(env, info, &argc, &arraybuffer, NULL, NULL));
  NODE_API_CALL(env, napi_throw_error(env, NULL, "sentinel"));

  bool detached;
  napi_status status = napi_is_detached_arraybuffer(env, arraybuffer, &detached);
  bool pending;
  NODE_API_CALL(env, napi_is_exception_pending(env, &pending));
  napi_value error;
  NODE_API_CALL(env, napi_get_and_clear_last_exception(env, &error));
  NODE_API_ASSERT(env, pending, "Expected the original exception");
  NODE_API_ASSERT(env, status == napi_ok, "The query must succeed");

  napi_value result;
  NODE_API_CALL(env, napi_get_boolean(env, detached, &result));
  return result;
}

static napi_value GetTypedArrayLength(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value value;
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, &value, NULL, NULL));
  size_t length;
  NODE_API_CALL(env,
      napi_get_typedarray_info(env, value, NULL, &length, NULL, NULL, NULL));
  NODE_API_CALL(env, napi_create_double(env, (double) length, &value));
  return value;
}

EXTERN_C_START
napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor descriptors[] = {
    DECLARE_NODE_API_PROPERTY("Multiply", Multiply),
    DECLARE_NODE_API_PROPERTY("GetTypedArrayLength", GetTypedArrayLength),
    DECLARE_NODE_API_PROPERTY("External", External),
    DECLARE_NODE_API_PROPERTY("NullArrayBuffer", NullArrayBuffer),
    DECLARE_NODE_API_PROPERTY("EmptyExternalArrayBuffer", EmptyExternalArrayBuffer),
    DECLARE_NODE_API_PROPERTY("CreateTypedArray", CreateTypedArray),
    DECLARE_NODE_API_PROPERTY("Detach", Detach),
    DECLARE_NODE_API_PROPERTY("IsDetached", IsDetached),
    DECLARE_NODE_API_PROPERTY("IsDetachedWithPendingException",
                              IsDetachedWithPendingException),
  };

  NODE_API_CALL(env, napi_define_properties(
      env, exports, sizeof(descriptors) / sizeof(*descriptors), descriptors));

  return exports;
}
EXTERN_C_END
