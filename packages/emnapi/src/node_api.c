#include "node_api.h"
#include "node_api_internals.h"

struct uv_loop_s* uv_default_loop(void);

EXTERN_C_START

static node_api_base_env__* node_api_env__cdtor(node_api_base_env__* self) {
  node_api_env__* env = (node_api_env__*) self;
  free(env->filename);
  return node_api_base_env__cdtor(self);
}

static void node_api_env__ddtor(node_api_base_env__* self) {
  node_api_env__cdtor(self);
  free(self);
}

static struct node_api_base_env__vtable node_api_env__vtable_instance = {
  .offset_to_top = 0,
  .type_info = NULL,
  .cdtor = node_api_env__cdtor,
  .ddtor = node_api_env__ddtor,
};

// The environment takes ownership of filename.
static inline node_api_env__* node_api_env__ctor(node_api_env__* env,
                                                 char* filename) {
  node_api_base_env__ctor((node_api_base_env__*) env);
  env->vptr = &node_api_env__vtable_instance.cdtor;
  env->filename = filename;
  return env;
}

__attribute__((visibility("default")))
node_api_env__* emnapi_create_env(void) {
  node_api_env__* env = (node_api_env__*) calloc(1, sizeof(node_api_env__));
  if (env == NULL) return NULL;

  return node_api_env__ctor(env, NULL);
}

__attribute__((visibility("default")))
void emnapi_delete_env(node_api_env__* env) {
  node_api_env__ddtor((node_api_base_env__*) env);
}

EMNAPI_INTERNAL_EXTERN void _emnapi_get_node_version(uint32_t* major,
                                     uint32_t* minor,
                                     uint32_t* patch);

napi_status
napi_get_node_version(node_api_basic_env env,
                      const napi_node_version** version) {
  CHECK_ENV(env);
  CHECK_ARG(env, version);
  static napi_node_version node_version = {
    0,
    0,
    0,
    "node"
  };
  _emnapi_get_node_version(&node_version.major,
                           &node_version.minor,
                           &node_version.patch);
  *version = &node_version;
  return napi_clear_last_error(env);
}

napi_status napi_get_uv_event_loop(node_api_basic_env env,
                                   struct uv_loop_s** loop) {
  CHECK_ENV(env);
  CHECK_ARG(env, loop);
  // Though this is fake libuv loop
  *loop = uv_default_loop();
  return napi_clear_last_error(env);
}

napi_status node_api_get_module_file_name(node_api_basic_env env,
                                          const char** result) {
  CHECK_ENV(env);
  CHECK_ARG(env, result);

  const char* filename = node_api_base_env__get_filename(EMNAPI_AS_NODE_API_ENV(env));
  if (filename == NULL) {
    return napi_set_last_error(env, napi_generic_failure, 0, NULL);
  }
  *result = filename;

  return napi_clear_last_error(env);
}

EXTERN_C_END
