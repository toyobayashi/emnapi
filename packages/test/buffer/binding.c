#include <node_api.h>

#ifdef __wasm__
#include <emnapi.h>
#endif

#include "../common.h"

void* malloc(size_t size);
void free(void* p);
void* memcpy(void* dst, const void* src, size_t n);

#if !defined(__wasm__) || (defined(__EMSCRIPTEN__) || defined(__wasi__))
#include <string.h>
#else
int strcmp(const char *l, const char *r) {
	for (; *l==*r && *l; l++, r++);
	return *(unsigned char *)l - *(unsigned char *)r;
}

size_t strlen(const char *s) {
	const char *a = s;
	for (; *s; s++);
	return s-a;
}

char *strdup(const char *s) {
	size_t l = strlen(s);
	char *d = malloc(l+1);
	if (!d) return NULL;
	return memcpy(d, s, l+1);
}
#endif

static const char theText[] =
    "Lorem ipsum dolor sit amet, consectetur adipiscing elit.";

const unsigned int theTextSize = sizeof(theText);

static int deleterCallCount = 0;

static void deleteTheText(node_api_basic_env env,
                          void* data,
                          void* finalize_hint) {
  NODE_API_BASIC_ASSERT_RETURN_VOID(data != NULL && strcmp(data, theText) == 0,
                                    "invalid data");

  (void)finalize_hint;
  free(data);
  deleterCallCount++;
}

static void noopDeleter(node_api_basic_env env,
                        void* data,
                        void* finalize_hint) {
  NODE_API_BASIC_ASSERT_RETURN_VOID(data != NULL && strcmp(data, theText) == 0,
                                    "invalid data");
  (void)finalize_hint;
  deleterCallCount++;
}

static napi_value newBuffer(napi_env env, napi_callback_info info) {
  napi_value theBuffer;
  char* theCopy;

  NODE_API_CALL(env,
      napi_create_buffer(
          env, theTextSize, (void**)(&theCopy), &theBuffer));
  NODE_API_ASSERT(env, theCopy, "Failed to copy static text for newBuffer");
  memcpy(theCopy, theText, theTextSize);
// #ifdef __EMSCRIPTEN__
//   emnapi_sync_memory(env, false, &theBuffer, 0, NAPI_AUTO_LENGTH);
// #endif

  return theBuffer;
}

static napi_value newExternalBuffer(napi_env env, napi_callback_info info) {
  napi_value theBuffer;
  char* theCopy = strdup(theText);
  NODE_API_ASSERT(
      env, theCopy, "Failed to copy static text for newExternalBuffer");
  NODE_API_CALL(env,
                napi_create_external_buffer(env,
                                            sizeof(theText),
                                            theCopy,
                                            deleteTheText,
                                            NULL /* finalize_hint */,
                                            &theBuffer));

  return theBuffer;
}

static napi_value getDeleterCallCount(napi_env env, napi_callback_info info) {
  napi_value callCount;
  NODE_API_CALL(env, napi_create_int32(env, deleterCallCount, &callCount));
  return callCount;
}

static napi_value copyBuffer(napi_env env, napi_callback_info info) {
  napi_value theBuffer;
  NODE_API_CALL(env, napi_create_buffer_copy(
      env, theTextSize, theText, NULL, &theBuffer));
#ifdef __wasm__
  void* address = (void*)1;
  bool runtime_allocated = true;
  NODE_API_CALL(env, emnapi_get_memory_address(
      env, theBuffer, &address, NULL, &runtime_allocated));
  NODE_API_ASSERT(env, address == NULL && !runtime_allocated,
      "napi_create_buffer_copy with NULL result_data must not allocate a wasm mirror");
#endif
  return theBuffer;
}

static napi_value copyBufferWithResultData(napi_env env, napi_callback_info info) {
  napi_value theBuffer;
  void* resultData = NULL;
  NODE_API_CALL(env, napi_create_buffer_copy(
      env, theTextSize, theText, &resultData, &theBuffer));
  NODE_API_ASSERT(env, resultData != NULL,
      "napi_create_buffer_copy must populate result_data");
  NODE_API_ASSERT(env, strcmp((const char*)resultData, theText) == 0,
      "napi_create_buffer_copy result_data must immediately contain copied bytes");
  ((char*)resultData)[0] = 'X';
#ifdef __wasm__
  NODE_API_CALL(env, emnapi_sync_memory(
      env, false, &theBuffer, 0, NAPI_AUTO_LENGTH));
#endif
  return theBuffer;
}

static napi_value copyBufferEdgeCases(napi_env env, napi_callback_info info) {
  napi_value emptyBuffer;
  void* resultData = (void*)1;
  NODE_API_CALL(env, napi_create_buffer_copy(
      env, 0, NULL, &resultData, &emptyBuffer));

#ifdef __wasm__
  napi_value unused = NULL;
  napi_status status = napi_create_buffer_copy(env, 4, NULL, NULL, &unused);
  NODE_API_ASSERT(env, status == napi_invalid_arg,
      "napi_create_buffer_copy with NULL data and non-zero length must fail with napi_invalid_arg");
#endif

  return emptyBuffer;
}

static napi_value bufferHasInstance(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1];
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));
  NODE_API_ASSERT(env, argc == 1, "Wrong number of arguments");
  napi_value theBuffer = args[0];
  bool hasInstance;
  napi_valuetype theType;
  NODE_API_CALL(env, napi_typeof(env, theBuffer, &theType));
  NODE_API_ASSERT(env,
      theType == napi_object, "bufferHasInstance: instance is not an object");
  NODE_API_CALL(env, napi_is_buffer(env, theBuffer, &hasInstance));
  NODE_API_ASSERT(env, hasInstance, "bufferHasInstance: instance is not a buffer");
  napi_value returnValue;
  NODE_API_CALL(env, napi_get_boolean(env, hasInstance, &returnValue));
  return returnValue;
}

static napi_value bufferInfo(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1];
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));
  NODE_API_ASSERT(env, argc == 1, "Wrong number of arguments");
  napi_value theBuffer = args[0];
  char *bufferData;
  napi_value returnValue;
  size_t bufferLength;
  NODE_API_CALL(env,
      napi_get_buffer_info(
          env, theBuffer, (void**)(&bufferData), &bufferLength));
  NODE_API_CALL(env, napi_get_boolean(env,
      !strcmp(bufferData, theText) && bufferLength == sizeof(theText),
      &returnValue));
  return returnValue;
}

static napi_value staticBuffer(napi_env env, napi_callback_info info) {
  napi_value theBuffer;
  NODE_API_CALL(env,
                napi_create_external_buffer(env,
                                            sizeof(theText),
                                            (void*)theText,
                                            noopDeleter,
                                            NULL /* finalize_hint */,
                                            &theBuffer));
  return theBuffer;
}

static napi_value invalidObjectAsBuffer(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1];
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));
  NODE_API_ASSERT(env, argc == 1, "Wrong number of arguments");

  napi_value notTheBuffer = args[0];
  napi_status status = napi_get_buffer_info(env, notTheBuffer, NULL, NULL);
  NODE_API_ASSERT(env,
                  status == napi_invalid_arg,
                  "napi_get_buffer_info: should fail with napi_invalid_arg "
                  "when passed non buffer");

  return notTheBuffer;
}

static napi_value getMemoryDataAsArray(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1];
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));
  NODE_API_ASSERT(env, argc == 1, "Wrong number of arguments");
  void* data;
  size_t size;
  napi_value ret;
  bool is_arraybuffer, is_typedarray, is_dataview, is_buffer;
  NODE_API_CALL(env, napi_is_arraybuffer(env, args[0], &is_arraybuffer));
  NODE_API_CALL(env, napi_is_typedarray(env, args[0], &is_typedarray));
  NODE_API_CALL(env, napi_is_dataview(env, args[0], &is_dataview));
  NODE_API_CALL(env, napi_is_buffer(env, args[0], &is_buffer));
  if (is_arraybuffer) {
    NODE_API_CALL(env, napi_get_arraybuffer_info(env, args[0], &data, &size));
  } else if (is_buffer) {
    NODE_API_CALL(env, napi_get_buffer_info(env, args[0], &data, &size));
  } else if (is_typedarray) {
    NODE_API_CALL(env, napi_get_typedarray_info(env, args[0], NULL, &size, &data, NULL, NULL));
  } else if (is_dataview) {
    NODE_API_CALL(env, napi_get_dataview_info(env, args[0], &size, &data, NULL, NULL));
  } else {
    NODE_API_ASSERT(env, 0, "Invalid argument type");
  }
  NODE_API_CALL(env, napi_create_array_with_length(env, size, &ret));
  size_t i;
  napi_value el;
  for (i = 0; i < size; ++i) {
    NODE_API_CALL(env, napi_create_uint32(env, *((uint8_t*)data + i), &el));
    NODE_API_CALL(env, napi_set_element(env, ret, i, el));
  }
  return ret;
}

static napi_value getMemoryFirstByte(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1];
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));
  NODE_API_ASSERT(env, argc == 1, "Wrong number of arguments");
  uint8_t* data;
  size_t size;
  bool is_arraybuffer, is_dataview;
  NODE_API_CALL(env, napi_is_arraybuffer(env, args[0], &is_arraybuffer));
  NODE_API_CALL(env, napi_is_dataview(env, args[0], &is_dataview));
  if (is_arraybuffer) {
    NODE_API_CALL(env,
        napi_get_arraybuffer_info(env, args[0], (void**)(&data), &size));
  } else if (is_dataview) {
    NODE_API_CALL(env,
        napi_get_dataview_info(
            env, args[0], &size, (void**)(&data), NULL, NULL));
  } else {
    NODE_API_CALL(env,
        napi_get_buffer_info(env, args[0], (void**)(&data), &size));
  }
  NODE_API_ASSERT(env, size > 0, "Expected non-empty data");

  napi_value returnValue;
  NODE_API_CALL(env, napi_create_uint32(env, data[0], &returnValue));
  return returnValue;
}

static napi_value getBufferInfoOutputs(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value view, result, value;
  size_t length, length_only;
  void* data;
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, &view, NULL, NULL));
  NODE_API_ASSERT(env, argc == 1, "Expected an ArrayBufferView");
  NODE_API_CALL(env, napi_get_buffer_info(env, view, NULL, &length_only));
  NODE_API_CALL(env, napi_get_buffer_info(env, view, &data, &length));
  NODE_API_ASSERT(env, length == length_only, "Buffer lengths differ");
  NODE_API_CALL(env, napi_create_object(env, &result));
  NODE_API_CALL(env, napi_create_double(env, (double)length, &value));
  NODE_API_CALL(env, napi_set_named_property(env, result, "length", value));
  NODE_API_CALL(env, napi_create_double(env, (double)(size_t)data, &value));
  NODE_API_CALL(env, napi_set_named_property(env, result, "data", value));
  return result;
}

static void noop_view_finalizer(napi_env env, void* data, void* hint) {}

static napi_value exerciseBufferWrap(napi_env env, napi_callback_info info) {
  static int native_object;
  size_t argc = 3;
  napi_value args[3], receiver, updated, referent;
  napi_ref wrap_ref, finalizer_ref;
  bool with_references, equal;
  void* data;
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, &receiver, NULL));
  NODE_API_ASSERT(env, argc == 3, "Expected a view, a callback, and a flag");
  NODE_API_CALL(env, napi_get_value_bool(env, args[2], &with_references));
  NODE_API_CALL(env, napi_wrap(env, args[0], &native_object,
      with_references ? noop_view_finalizer : NULL, NULL,
      with_references ? &wrap_ref : NULL));
  if (with_references) {
    NODE_API_CALL(env, napi_add_finalizer(
        env, args[0], NULL, noop_view_finalizer, NULL, &finalizer_ref));
  }

  NODE_API_CALL(env, napi_call_function(env, receiver, args[1], 1, args, &updated));
  NODE_API_ASSERT(env, napi_wrap(env, updated, &native_object, NULL, NULL,
      NULL) == napi_invalid_arg, "Duplicate wrap should fail");
  NODE_API_CALL(env, napi_unwrap(env, args[0], &data));
  NODE_API_ASSERT(env, data == &native_object, "Original view lost its wrap");
  NODE_API_CALL(env, napi_unwrap(env, updated, &data));
  NODE_API_ASSERT(env, data == &native_object, "Updated view lost its wrap");
  NODE_API_CALL(env, napi_remove_wrap(env, updated, &data));
  NODE_API_ASSERT(env, data == &native_object, "Wrong data from remove_wrap");
  NODE_API_ASSERT(env, napi_unwrap(env, args[0], &data) == napi_invalid_arg,
      "Wrap was not removed from the original view");

  if (with_references) {
    napi_ref refs[] = { wrap_ref, finalizer_ref };
    for (size_t i = 0; i < sizeof(refs) / sizeof(*refs); i++) {
      NODE_API_CALL(env, napi_get_reference_value(env, refs[i], &referent));
      NODE_API_CALL(env, napi_strict_equals(env, args[0], referent, &equal));
      NODE_API_ASSERT(env, equal, "Reference must resolve to the original view");
      NODE_API_CALL(env, napi_delete_reference(env, refs[i]));
    }
  }
  return updated;
}

static napi_value getInfoOutputs(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value args[2];
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));
  NODE_API_ASSERT(env, argc >= 1, "Wrong number of arguments");
  bool with_type = false;
  if (argc > 1) {
    NODE_API_CALL(env, napi_get_value_bool(env, args[1], &with_type));
  }
  bool is_dataview;
  NODE_API_CALL(env, napi_is_dataview(env, args[0], &is_dataview));
  void* data = NULL;
  napi_value arraybuffer = NULL;
  size_t byte_offset = (size_t)-1;
  size_t length = 0;
  napi_typedarray_type type = (napi_typedarray_type)-1;
  if (is_dataview) {
    NODE_API_CALL(env,
        napi_get_dataview_info(
            env, args[0], &length, &data, &arraybuffer, &byte_offset));
  } else {
    NODE_API_CALL(env,
        napi_get_typedarray_info(
            env, args[0], with_type ? &type : NULL, &length, &data,
            &arraybuffer, &byte_offset));
  }

  napi_value ret, data_value, length_value, byte_offset_value;
  NODE_API_CALL(env, napi_create_object(env, &ret));
  NODE_API_CALL(env,
      napi_create_double(env, (double)(size_t)data, &data_value));
  NODE_API_CALL(env, napi_create_double(env, (double)length, &length_value));
  NODE_API_CALL(env,
      napi_create_double(env, (double)byte_offset, &byte_offset_value));
  NODE_API_CALL(env, napi_set_named_property(env, ret, "data", data_value));
  NODE_API_CALL(env, napi_set_named_property(env, ret, "length", length_value));
  NODE_API_CALL(env,
      napi_set_named_property(env, ret, "byteOffset", byte_offset_value));
  NODE_API_CALL(env,
      napi_set_named_property(env, ret, "arraybuffer", arraybuffer));
  if (with_type && !is_dataview) {
    napi_value type_value;
    NODE_API_CALL(env, napi_create_int32(env, (int32_t)type, &type_value));
    NODE_API_CALL(env, napi_set_named_property(env, ret, "type", type_value));
  }
  return ret;
}

// Calls napi_get_dataview_info UNCONDITIONALLY (no realm-local napi_is_dataview
// dispatch), so a cross-realm DataView actually exercises that entry point.
// Returns the raw status plus the four outputs.
static napi_value getDataViewInfoOutputs(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1];
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));
  NODE_API_ASSERT(env, argc == 1, "Wrong number of arguments");
  void* data = NULL;
  napi_value arraybuffer = NULL;
  size_t byte_offset = (size_t)-1;
  size_t length = 0;
  napi_status status = napi_get_dataview_info(
      env, args[0], &length, &data, &arraybuffer, &byte_offset);

  napi_value ret, status_value, data_value, length_value, byte_offset_value;
  NODE_API_CALL(env, napi_create_object(env, &ret));
  NODE_API_CALL(env, napi_create_int32(env, (int32_t)status, &status_value));
  NODE_API_CALL(env, napi_set_named_property(env, ret, "status", status_value));
  if (status == napi_ok) {
    NODE_API_CALL(env,
        napi_create_double(env, (double)(size_t)data, &data_value));
    NODE_API_CALL(env, napi_create_double(env, (double)length, &length_value));
    NODE_API_CALL(env,
        napi_create_double(env, (double)byte_offset, &byte_offset_value));
    NODE_API_CALL(env, napi_set_named_property(env, ret, "data", data_value));
    NODE_API_CALL(env,
        napi_set_named_property(env, ret, "length", length_value));
    NODE_API_CALL(env,
        napi_set_named_property(env, ret, "byteOffset", byte_offset_value));
    NODE_API_CALL(env,
        napi_set_named_property(env, ret, "arraybuffer", arraybuffer));
  }
  return ret;
}

static napi_value getArrayBufferInfoOutputs(napi_env env,
                                            napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1];
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));
  NODE_API_ASSERT(env, argc == 1, "Wrong number of arguments");
  void* data = NULL;
  size_t byte_length = 0;
  napi_status status =
      napi_get_arraybuffer_info(env, args[0], &data, &byte_length);

  napi_value ret, status_value, byte_length_value;
  NODE_API_CALL(env, napi_create_object(env, &ret));
  NODE_API_CALL(env, napi_create_int32(env, (int32_t)status, &status_value));
  NODE_API_CALL(env, napi_set_named_property(env, ret, "status", status_value));
  if (status == napi_ok) {
    NODE_API_CALL(env,
        napi_create_double(env, (double)byte_length, &byte_length_value));
    NODE_API_CALL(env,
        napi_set_named_property(env, ret, "byteLength", byte_length_value));
  }
  return ret;
}

#ifdef __wasm__
// emnapi_sync_memory(env, jsToWasm, &value, 0, length); a negative length
// means NAPI_AUTO_LENGTH. Returns the (maybe updated) value.
static napi_value syncMemory(napi_env env, napi_callback_info info) {
  size_t argc = 3;
  napi_value args[3];
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));
  NODE_API_ASSERT(env, argc == 3, "Wrong number of arguments");
  bool js_to_wasm;
  int64_t length;
  NODE_API_CALL(env, napi_get_value_bool(env, args[0], &js_to_wasm));
  NODE_API_CALL(env, napi_get_value_int64(env, args[2], &length));
  NODE_API_CALL(env, emnapi_sync_memory(env, js_to_wasm, &args[1], 0,
      length < 0 ? NAPI_AUTO_LENGTH : (size_t)length));
  return args[1];
}

static napi_value copyBufferAt(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value args[2];
  NODE_API_CALL(env, napi_get_cb_info(env, info, &argc, args, NULL, NULL));
  NODE_API_ASSERT(env, argc == 2, "Wrong number of arguments");
  double offset_d = 0;
  double length_d = 0;
  NODE_API_CALL(env, napi_get_value_double(env, args[0], &offset_d));
  NODE_API_CALL(env, napi_get_value_double(env, args[1], &length_d));
  napi_value buf = NULL;
  NODE_API_CALL(env, napi_create_buffer_copy(
      env, (size_t)(uint64_t)length_d, (const void*)(uintptr_t)(uint64_t)offset_d, NULL, &buf));
  return buf;
}
#endif

static napi_value bufferFromArrayBuffer(napi_env env,
                                        napi_callback_info info) {
  napi_status status;
  napi_value arraybuffer;
  napi_value buffer;
  size_t byte_length = 1024;
  void* data = NULL;
  size_t buffer_length = 0;
  void* buffer_data = NULL;

  status = napi_create_arraybuffer(env, byte_length, &data, &arraybuffer);
  NODE_API_ASSERT(env, status == napi_ok, "Failed to create arraybuffer");

  status = node_api_create_buffer_from_arraybuffer(
      env, arraybuffer, 0, byte_length, &buffer);
  NODE_API_ASSERT(
      env, status == napi_ok, "Failed to create buffer from arraybuffer");

  status = napi_get_buffer_info(env, buffer, &buffer_data, &buffer_length);
  NODE_API_ASSERT(env, status == napi_ok, "Failed to get buffer info");

  NODE_API_ASSERT(env, buffer_length == byte_length, "Buffer length mismatch");

  return buffer;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_value theValue;

  NODE_API_CALL(env,
      napi_create_string_utf8(env, theText, sizeof(theText), &theValue));
  NODE_API_CALL(env,
      napi_set_named_property(env, exports, "theText", theValue));

  napi_property_descriptor methods[] = {
    DECLARE_NODE_API_PROPERTY("newBuffer", newBuffer),
    DECLARE_NODE_API_PROPERTY("newExternalBuffer", newExternalBuffer),
    DECLARE_NODE_API_PROPERTY("getDeleterCallCount", getDeleterCallCount),
    DECLARE_NODE_API_PROPERTY("copyBuffer", copyBuffer),
    DECLARE_NODE_API_PROPERTY("copyBufferWithResultData", copyBufferWithResultData),
    DECLARE_NODE_API_PROPERTY("copyBufferEdgeCases", copyBufferEdgeCases),
    DECLARE_NODE_API_PROPERTY("bufferHasInstance", bufferHasInstance),
    DECLARE_NODE_API_PROPERTY("bufferInfo", bufferInfo),
    DECLARE_NODE_API_PROPERTY("staticBuffer", staticBuffer),
    DECLARE_NODE_API_PROPERTY("invalidObjectAsBuffer", invalidObjectAsBuffer),
    DECLARE_NODE_API_PROPERTY("getMemoryDataAsArray", getMemoryDataAsArray),
    DECLARE_NODE_API_PROPERTY("getMemoryFirstByte", getMemoryFirstByte),
    DECLARE_NODE_API_PROPERTY("getBufferInfoOutputs", getBufferInfoOutputs),
    DECLARE_NODE_API_PROPERTY("exerciseBufferWrap", exerciseBufferWrap),
    DECLARE_NODE_API_PROPERTY("getInfoOutputs", getInfoOutputs),
    DECLARE_NODE_API_PROPERTY("getDataViewInfoOutputs", getDataViewInfoOutputs),
    DECLARE_NODE_API_PROPERTY("getArrayBufferInfoOutputs", getArrayBufferInfoOutputs),
    DECLARE_NODE_API_PROPERTY("bufferFromArrayBuffer", bufferFromArrayBuffer),
#ifdef __wasm__
    DECLARE_NODE_API_PROPERTY("syncMemory", syncMemory),
    DECLARE_NODE_API_PROPERTY("copyBufferAt", copyBufferAt),
#endif
  };

  NODE_API_CALL(env, napi_define_properties(
      env, exports, sizeof(methods) / sizeof(methods[0]), methods));

  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
