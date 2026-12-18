// Copyright Joyent, Inc. and other Node contributors.
//
// Permission is hereby granted, free of charge, to any person obtaining a
// copy of this software and associated documentation files (the
// "Software"), to deal in the Software without restriction, including
// without limitation the rights to use, copy, modify, merge, publish,
// distribute, sublicense, and/or sell copies of the Software, and to permit
// persons to whom the Software is furnished to do so, subject to the
// following conditions:
//
// The above copyright notice and this permission notice shall be included
// in all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
// OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
// MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN
// NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
// DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
// OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
// USE OR OTHER DEALINGS IN THE SOFTWARE.

#ifndef SRC_UTIL_INL_H_
#define SRC_UTIL_INL_H_

#include "util.h"

#if defined(NODE_WANT_INTERNALS) && NODE_WANT_INTERNALS

namespace node {

inline v8::Local<v8::String> OneByteString(
    v8::Isolate* isolate, const char* data, int length, v8::NewStringType type) {
  return v8::String::NewFromOneByte(
      isolate, reinterpret_cast<const uint8_t*>(data), type, length).ToLocalChecked();
}

template <size_t N>
inline v8::Local<v8::String> FIXED_ONE_BYTE_STRING(
    v8::Isolate* isolate, const char (&data)[N]) {
  static_assert(N > 0);
  return OneByteString(isolate, data, N - 1, v8::NewStringType::kInternalized);
}

template <typename T, size_t S>
inline void MaybeStackBuffer<T, S>::AllocateSufficientStorage(size_t storage) {
  if (IsInvalidated()) std::abort();
  if (storage > capacity_) {
    bool allocated = IsAllocated();
    T* next = static_cast<T*>(std::realloc(allocated ? buf_ : nullptr, storage * sizeof(T)));
    if (!next) std::abort();
    if (!allocated && length_) std::memcpy(next, buf_st_, length_ * sizeof(T));
    buf_ = next;
    capacity_ = storage;
  }
  length_ = storage;
}

inline Utf8Value::Utf8Value(v8::Isolate* isolate, v8::Local<v8::Value> value) {
  if (value.IsEmpty()) { Invalidate(); return; }
  v8::String::Utf8Value text(isolate, value);
  if (!*text) { Invalidate(); return; }
  AllocateSufficientStorage(text.length() + 1);
  if (text.length()) std::memcpy(out(), *text, text.length());
  SetLengthAndZeroTerminate(text.length());
}

inline BufferValue::BufferValue(v8::Isolate* isolate, v8::Local<v8::Value> value) {
  if (value.IsEmpty()) { Invalidate(); return; }
  if (value->IsString()) {
    v8::String::Utf8Value text(isolate, value);
    if (!*text) { Invalidate(); return; }
    AllocateSufficientStorage(text.length() + 1);
    if (text.length()) std::memcpy(out(), *text, text.length());
    SetLengthAndZeroTerminate(text.length());
  } else if (value->IsArrayBufferView()) {
    auto view = value.As<v8::ArrayBufferView>();
    size_t length = view->ByteLength();
    AllocateSufficientStorage(length + 1);
    length = view->CopyContents(out(), length);
    SetLengthAndZeroTerminate(length);
  } else {
    Invalidate();
  }
}

template <typename Fn>
inline OnScopeLeaveImpl<Fn> OnScopeLeave(Fn&& fn) {
  return OnScopeLeaveImpl<Fn>{std::forward<Fn>(fn)};
}

inline v8::Local<v8::FunctionTemplate> NewFunctionTemplate(
    v8::Isolate* isolate, v8::FunctionCallback callback,
    v8::Local<v8::Signature> signature, v8::ConstructorBehavior behavior,
    v8::SideEffectType side_effect, const v8::CFunction* c_function) {
  return v8::FunctionTemplate::New(isolate, callback, v8::Local<v8::Value>(),
      signature, 0, behavior, side_effect, c_function);
}

inline void SetProtoMethod(v8::Isolate* isolate,
    v8::Local<v8::FunctionTemplate> that, std::string_view name,
    v8::FunctionCallback callback) {
  auto signature = v8::Signature::New(isolate, that);
  auto fn = NewFunctionTemplate(isolate, callback, signature,
      v8::ConstructorBehavior::kThrow, v8::SideEffectType::kHasSideEffect);
  auto key = v8::String::NewFromUtf8(isolate, name.data(),
      v8::NewStringType::kInternalized, name.size()).ToLocalChecked();
  that->PrototypeTemplate()->Set(key, fn);
  fn->SetClassName(key);
}

inline void SetProtoMethodNoSideEffect(v8::Isolate* isolate,
    v8::Local<v8::FunctionTemplate> that, std::string_view name,
    v8::FunctionCallback callback) {
  auto signature = v8::Signature::New(isolate, that);
  auto fn = NewFunctionTemplate(isolate, callback, signature,
      v8::ConstructorBehavior::kThrow, v8::SideEffectType::kHasNoSideEffect);
  auto key = v8::String::NewFromUtf8(isolate, name.data(),
      v8::NewStringType::kInternalized, name.size()).ToLocalChecked();
  that->PrototypeTemplate()->Set(key, fn);
  fn->SetClassName(key);
}

inline void SetProtoDispose(v8::Isolate* isolate,
    v8::Local<v8::FunctionTemplate> that, v8::FunctionCallback callback) {
  auto fn = NewFunctionTemplate(isolate, callback, v8::Signature::New(isolate, that),
      v8::ConstructorBehavior::kThrow, v8::SideEffectType::kHasSideEffect);
  that->PrototypeTemplate()->Set(v8::Symbol::GetDispose(isolate), fn);
}

inline void SetConstructorFunction(v8::Local<v8::Context> context,
    v8::Local<v8::Object> target, v8::Local<v8::String> name,
    v8::Local<v8::FunctionTemplate> tmpl, SetConstructorFunctionFlag flag) {
  if (flag == SetConstructorFunctionFlag::SET_CLASS_NAME) tmpl->SetClassName(name);
  target->Set(context, name, tmpl->GetFunction(context).ToLocalChecked()).Check();
}

inline void SetConstructorFunction(v8::Local<v8::Context> context,
    v8::Local<v8::Object> target, const char* name,
    v8::Local<v8::FunctionTemplate> tmpl, SetConstructorFunctionFlag flag) {
  SetConstructorFunction(context, target,
      OneByteString(context->GetIsolate(), name), tmpl, flag);
}

inline v8::MaybeLocal<v8::Object> NewDictionaryInstance(
    v8::Local<v8::Context> context, v8::Local<v8::DictionaryTemplate> tmpl,
    v8::MemorySpan<v8::MaybeLocal<v8::Value>> values) {
  for (auto& value : values) if (value.IsEmpty()) return {};
  return tmpl->NewInstance(context, values);
}

inline v8::MaybeLocal<v8::Object> NewDictionaryInstanceNullProto(
    v8::Local<v8::Context> context, v8::Local<v8::DictionaryTemplate> tmpl,
    v8::MemorySpan<v8::MaybeLocal<v8::Value>> values) {
  v8::Local<v8::Object> obj;
  if (!NewDictionaryInstance(context, tmpl, values).ToLocal(&obj)) return {};
  if (obj->SetPrototypeV2(context, v8::Null(context->GetIsolate())).IsNothing()) return {};
  return obj;
}

inline v8::MaybeLocal<v8::Value> ToV8Value(
    v8::Local<v8::Context> context, std::string_view value, v8::Isolate* isolate) {
  if (!isolate) isolate = context->GetIsolate();
  return v8::String::NewFromUtf8(isolate, value.data(),
      v8::NewStringType::kNormal, value.size());
}

}  // namespace node
#endif  // NODE_WANT_INTERNALS
#endif  // SRC_UTIL_INL_H_
