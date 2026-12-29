#ifndef SRC_NODE_API_INTERNALS_H_
#define SRC_NODE_API_INTERNALS_H_

#include "emnapi_internal.h"

typedef struct node_api_env__ {
  // Match the C++ base layout, including reuse of its tail padding on wasm32.
  EMNAPI_NODE_API_BASE_ENV_FIELDS
  char* filename;
} node_api_env__;

#define EMNAPI_AS_NODE_API_ENV(env) \
  ((node_api_env__*)((char*)(env) - offsetof(node_api_env__, sentinel)))

EXTERN_C_START

node_api_env__* emnapi_create_env(void);
void emnapi_delete_env(node_api_env__* env);

EMNAPI_INTERNAL_EXTERN int _emnapi_get_filename(node_api_basic_env env,
                                                char* buf,
                                                int len);

static inline const char* node_api_base_env__get_filename(node_api_env__* env) {
  if (env->filename != NULL) return env->filename;

  node_api_basic_env basic_env = (node_api_basic_env) &env->sentinel;
  int len = _emnapi_get_filename(basic_env, NULL, 0);
  if (len == 0) return "";

  char* filename = (char*) malloc((size_t) len + 1);
  if (filename == NULL) return NULL;

  len = _emnapi_get_filename(basic_env, filename, len + 1);
  filename[len] = '\0';
  env->filename = filename;
  return filename;
}

EXTERN_C_END

#endif  // SRC_NODE_API_INTERNALS_H_
