#include <nan.h>

using namespace Nan;
using namespace v8;

NAN_METHOD(EscapeTwice) {
  Nan::EscapableHandleScope scope;
  Local<Object> first = New<Object>();
  Local<Object> second = New<Object>();
  Local<Object> escaped = scope.Escape(first);
  Local<Object> rejected = scope.Escape(second);
  Local<Object> result = New<Object>();
  Nan::Set(result, New("firstEmpty").ToLocalChecked(), New(escaped.IsEmpty())).Check();
  Nan::Set(result, New("secondEmpty").ToLocalChecked(), New(rejected.IsEmpty())).Check();
  info.GetReturnValue().Set(result);
}

NAN_METHOD(EscapeThroughCaughtException) {
  Nan::EscapableHandleScope scope;
  Local<Object> escaped;
  {
    Nan::EscapableHandleScope child;
    Local<Object> value = New<Object>();
    Nan::Set(value, New("answer").ToLocalChecked(), New(42)).Check();
    escaped = child.Escape(value);
    Nan::TryCatch tryCatch;
    ThrowError("child scope failure");
    if (!tryCatch.HasCaught()) return;
  }
  info.GetReturnValue().Set(escaped);
}

NAN_METHOD(EscapeKeepsHandles) {
  Nan::EscapableHandleScope scope;
  Local<Object> first = New<Object>();
  Local<Object> second = New<Object>();
  Nan::Set(first, 0, New(1)).Check();
  Nan::Set(second, 0, New(2)).Check();
  Local<Object> escaped = scope.Escape(second);
  Local<Array> result = New<Array>();
  Nan::Set(result, 0, Nan::Get(first, 0).ToLocalChecked()).Check();
  Nan::Set(result, 1, Nan::Get(second, 0).ToLocalChecked()).Check();
  Nan::Set(result, 2, Nan::Get(escaped, 0).ToLocalChecked()).Check();
  info.GetReturnValue().Set(result);
}

NAN_MODULE_INIT(Init) {
  SetMethod(target, "escapeTwice", EscapeTwice);
  SetMethod(target, "escapeKeepsHandles", EscapeKeepsHandles);
  SetMethod(target, "escapeThroughCaughtException", EscapeThroughCaughtException);
}

NODE_MODULE(handlescope, Init)
