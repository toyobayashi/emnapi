#include <nan.h>
#include <cerrno>

#include "uv.h"

using namespace Nan;

NAN_METHOD(CreateErrnoException) {
  // Node takes a system errno, while the emnapi fixture uses the libuv code.
#ifdef EMNAPI_UNMODIFIED_NATIVE_TEST
  info.GetReturnValue().Set(ErrnoException(ENOENT, "open", nullptr, "/tmp/missing"));
#else
  info.GetReturnValue().Set(ErrnoException(-2, "open", nullptr, "/tmp/missing"));
#endif
}

NAN_MODULE_INIT(Init) {
  SetMethod(target, "create", CreateErrnoException);
}

NODE_MODULE(errnoexception, Init)
