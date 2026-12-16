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

#ifndef SRC_UTIL_H_
#define SRC_UTIL_H_

#if defined(NODE_WANT_INTERNALS) && NODE_WANT_INTERNALS

#include "node.h"

#include <cstdint>
#include <cstdlib>
#include <cstddef>
#include <cstring>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace node {

constexpr int64_t kMaxSafeJsInteger = 9007199254740991;

inline v8::Local<v8::String> OneByteString(
    v8::Isolate* isolate, const char* data, int length = -1,
    v8::NewStringType type = v8::NewStringType::kNormal);

template <size_t N>
inline v8::Local<v8::String> FIXED_ONE_BYTE_STRING(
    v8::Isolate* isolate, const char (&data)[N]);

template <typename T, size_t kStackStorageSize = 1024>
class MaybeStackBuffer {
 public:
  // Disallow copy constructor
  MaybeStackBuffer(const MaybeStackBuffer&) = delete;
  // Disallow copy assignment operator
  MaybeStackBuffer& operator=(const MaybeStackBuffer& other) = delete;

  const T* out() const {
    return buf_;
  }

  T* out() {
    return buf_;
  }

  // operator* for compatibility with `v8::String::(Utf8)Value`
  T* operator*() {
    return buf_;
  }

  const T* operator*() const {
    return buf_;
  }

  T& operator[](size_t index) {
    if (index >= length()) std::abort();
    return buf_[index];
  }

  const T& operator[](size_t index) const {
    if (index >= length()) std::abort();
    return buf_[index];
  }

  size_t length() const {
    return length_;
  }

  // Current maximum capacity of the buffer with which SetLength() can be used
  // without first calling AllocateSufficientStorage().
  size_t capacity() const {
    return capacity_;
  }

  // Make sure enough space for `storage` entries is available.
  // This method can be called multiple times throughout the lifetime of the
  // buffer, but once this has been called Invalidate() cannot be used.
  // Content of the buffer in the range [0, length()) is preserved.
  void AllocateSufficientStorage(size_t storage);

  void SetLength(size_t length) {
    // capacity() returns how much memory is actually available.
    if (length > capacity()) std::abort();
    length_ = length;
  }

  void SetLengthAndZeroTerminate(size_t length) {
    // capacity() returns how much memory is actually available.
    if (length >= capacity()) std::abort();
    SetLength(length);

    // T() is 0 for integer types, nullptr for pointers, etc.
    buf_[length] = T();
  }

  // Make dereferencing this object return nullptr.
  // This method can be called multiple times throughout the lifetime of the
  // buffer, but once this has been called AllocateSufficientStorage() cannot
  // be used.
  void Invalidate() {
    if (IsAllocated()) std::abort();
    capacity_ = 0;
    length_ = 0;
    buf_ = nullptr;
  }

  // If the buffer is stored in the heap rather than on the stack.
  bool IsAllocated() const {
    return !IsInvalidated() && buf_ != buf_st_;
  }

  // If Invalidate() has been called.
  bool IsInvalidated() const {
    return buf_ == nullptr;
  }

  // Release ownership of the malloc'd buffer.
  // Note: This does not free the buffer.
  void Release() {
    if (!IsAllocated()) std::abort();
    buf_ = buf_st_;
    length_ = 0;
    capacity_ = (sizeof(buf_st_) / sizeof(T));
  }

  MaybeStackBuffer()
      : length_(0), capacity_((sizeof(buf_st_) / sizeof(T))), buf_(buf_st_) {
    // Default to a zero-length, null-terminated buffer.
    buf_[0] = T();
  }

  explicit MaybeStackBuffer(size_t storage) : MaybeStackBuffer() {
    AllocateSufficientStorage(storage);
  }

  ~MaybeStackBuffer() {
    if (IsAllocated())
      free(buf_);
  }

  template <typename U = T>
  inline std::basic_string<U> ToString() const {
    return {out(), length()};
  }
  template <typename U = T>
  inline std::basic_string_view<U> ToStringView() const {
    return {out(), length()};
  }

 private:
  size_t length_;
  // capacity of the malloc'ed buf_
  size_t capacity_;
  T* buf_;
  T buf_st_[kStackStorageSize];
};

class Utf8Value : public MaybeStackBuffer<char> {
 public:
  inline Utf8Value(v8::Isolate* isolate, v8::Local<v8::Value> value);
};

class BufferValue : public MaybeStackBuffer<char> {
 public:
  inline BufferValue(v8::Isolate* isolate, v8::Local<v8::Value> value);
};

template <typename T>
class ArrayBufferViewContents {
 public:
  explicit ArrayBufferViewContents(v8::Local<v8::Value> value) {
    static_assert(sizeof(T) == 1);
    auto view = value.As<v8::ArrayBufferView>();
    data_.resize(view->ByteLength());
    data_.resize(view->CopyContents(data_.data(), data_.size()));
  }
  const T* data() const { return data_.empty() ? &empty_ : data_.data(); }
  size_t length() const { return data_.size(); }

 private:
  std::vector<T> data_;
  T empty_{};
};

template <typename Fn>
struct OnScopeLeaveImpl {
  explicit OnScopeLeaveImpl(Fn&& fn) : fn_(std::move(fn)) {}
  ~OnScopeLeaveImpl() { if (active_) fn_(); }
  OnScopeLeaveImpl(const OnScopeLeaveImpl&) = delete;
  OnScopeLeaveImpl& operator=(const OnScopeLeaveImpl&) = delete;
  OnScopeLeaveImpl(OnScopeLeaveImpl&& other)
      : fn_(std::move(other.fn_)), active_(std::exchange(other.active_, false)) {}
 private:
  Fn fn_;
  bool active_ = true;
};

template <typename Fn>
inline OnScopeLeaveImpl<Fn> OnScopeLeave(Fn&& fn);

inline v8::Local<v8::FunctionTemplate> NewFunctionTemplate(
    v8::Isolate* isolate, v8::FunctionCallback callback,
    v8::Local<v8::Signature> signature = v8::Local<v8::Signature>(),
    v8::ConstructorBehavior behavior = v8::ConstructorBehavior::kAllow,
    v8::SideEffectType side_effect = v8::SideEffectType::kHasSideEffect,
    const v8::CFunction* c_function = nullptr);
inline void SetProtoMethod(v8::Isolate* isolate,
                           v8::Local<v8::FunctionTemplate> that,
                           std::string_view name, v8::FunctionCallback callback);
inline void SetProtoMethodNoSideEffect(v8::Isolate* isolate,
    v8::Local<v8::FunctionTemplate> that, std::string_view name,
    v8::FunctionCallback callback);
inline void SetProtoDispose(v8::Isolate* isolate,
                            v8::Local<v8::FunctionTemplate> that,
                            v8::FunctionCallback callback);

enum class SetConstructorFunctionFlag { NONE, SET_CLASS_NAME };
inline void SetConstructorFunction(v8::Local<v8::Context> context,
    v8::Local<v8::Object> target, const char* name,
    v8::Local<v8::FunctionTemplate> tmpl,
    SetConstructorFunctionFlag flag = SetConstructorFunctionFlag::SET_CLASS_NAME);
inline void SetConstructorFunction(v8::Local<v8::Context> context,
    v8::Local<v8::Object> target, v8::Local<v8::String> name,
    v8::Local<v8::FunctionTemplate> tmpl,
    SetConstructorFunctionFlag flag = SetConstructorFunctionFlag::SET_CLASS_NAME);

inline v8::MaybeLocal<v8::Object> NewDictionaryInstance(
    v8::Local<v8::Context> context, v8::Local<v8::DictionaryTemplate> tmpl,
    v8::MemorySpan<v8::MaybeLocal<v8::Value>> values);
inline v8::MaybeLocal<v8::Object> NewDictionaryInstanceNullProto(
    v8::Local<v8::Context> context, v8::Local<v8::DictionaryTemplate> tmpl,
    v8::MemorySpan<v8::MaybeLocal<v8::Value>> values);
inline v8::MaybeLocal<v8::Value> ToV8Value(
    v8::Local<v8::Context> context, std::string_view value,
    v8::Isolate* isolate = nullptr);

}  // namespace node
#endif  // NODE_WANT_INTERNALS
#endif  // SRC_UTIL_H_
