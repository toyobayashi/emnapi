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

// Takes ownership of filename, including on allocation failure.
node_api_env__* emnapi_create_env(char* filename);
void emnapi_delete_env(node_api_env__* env);

static inline const char* node_api_base_env__get_filename(node_api_env__* env) {
  return env->filename;
}

EXTERN_C_END

#endif  // SRC_NODE_API_INTERNALS_H_
