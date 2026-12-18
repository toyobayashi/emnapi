#include "v8_impl.h"

namespace v8 {

extern "C" {
  V8_EXTERN internal::Address _v8_array_new(Isolate* isolate, int length);
  V8_EXTERN uint32_t _v8_array_length(const Array* array);
}

Local<Array> Array::New(Isolate* isolate, int length) {
  auto n = _v8_array_new(isolate, length);
  return v8impl::V8LocalValueFromAddress(n).As<Array>();
}

Local<Array> Array::New(Isolate* isolate, Local<Value>* elements, size_t length) {
  auto array = New(isolate, static_cast<int>(length));
  auto context = isolate->GetCurrentContext();
  for (size_t n = 0; n < length; ++n)
    array->Set(context, static_cast<uint32_t>(n), elements[n]).Check();
  return array;
}

uint32_t Array::Length() const {
  return _v8_array_length(v8impl::HandleValuePointer(this));
}

}
