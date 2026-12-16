// Node internals used by node_sqlite, for the standalone emnapi test.
#ifndef EMNAPI_TEST_NODE_SQLITE_COMPAT_H_
#define EMNAPI_TEST_NODE_SQLITE_COMPAT_H_

#include "node.h"
#include "util-inl.h"
#include "uv.h"
#include <algorithm>
#include <cassert>
#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <functional>
#include <memory>
#include <set>
#include <limits>
#include <type_traits>
#include <cstdint>
#include <cmath>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace simdutf {
inline bool validate_ascii(const char* s, size_t n) {
  for (size_t i = 0; i < n; ++i) if (static_cast<unsigned char>(s[i]) > 127) return false;
  return true;
}
}
namespace ada {
inline bool can_parse(std::string_view s) { return s.find(':') != std::string_view::npos; }
}
#define CHECK(x) assert(x)
#define CHECK_EQ(x, y) assert((x) == (y))
#define DCHECK_EQ(x, y) assert((x) == (y))
#define CHECK_NOT_NULL(x) (assert((x) != nullptr), (x))
#define UNREACHABLE(...) abort()
#define USE(x) static_cast<void>(x)
#define SET_MEMORY_INFO_NAME(T) \
  const char* MemoryInfoName() const { return #T; } \
  static const void* TypeId() { static const char id = 0; return &id; } \
  const void* TypeTag() const override { return T::TypeId(); }
#define SET_SELF_SIZE(T) size_t SelfSize() const { return sizeof(T); }

namespace node {
class MemoryTracker {
 public:
  template <typename... T> void TrackField(T&&...) {}
  template <typename... T> void TrackFieldWithSize(T&&...) {}
};

class Environment {
 public:
  static Environment* GetCurrent(v8::Isolate* isolate) {
    static thread_local Environment env;
    env.isolate_ = isolate;
    return &env;
  }
  static Environment* GetCurrent(v8::Local<v8::Context> context) {
    return GetCurrent(context->GetIsolate());
  }
  template <class T> static Environment* GetCurrent(const T& args) {
    return GetCurrent(args.GetIsolate());
  }
  struct Permission { bool enabled() const { return false; } };
  Permission* permission() { return &permission_; }
  v8::Isolate* isolate() const { return isolate_; }
  v8::Local<v8::Context> context() const { return isolate_->GetCurrentContext(); }
#define STRING_ACCESSOR(name, value) \
  v8::Local<v8::String> name##_string() const { return FIXED_ONE_BYTE_STRING(isolate_, value); }
  STRING_ACCESSOR(allow_bare_named_params, "allowBareNamedParameters")
  STRING_ACCESSOR(allow_unknown_named_params, "allowUnknownNamedParameters")
  STRING_ACCESSOR(backup, "backup")
  STRING_ACCESSOR(code, "code")
  STRING_ACCESSOR(constants, "constants")
  STRING_ACCESSOR(defensive, "defensive")
  STRING_ACCESSOR(err_sqlite_error, "ERR_SQLITE_ERROR")
  STRING_ACCESSOR(errcode, "errcode")
  STRING_ACCESSOR(errstr, "errstr")
  STRING_ACCESSOR(filter, "filter")
  STRING_ACCESSOR(href, "href")
  STRING_ACCESSOR(inverse, "inverse")
  STRING_ACCESSOR(iterator, "Iterator")
  STRING_ACCESSOR(length, "length")
  STRING_ACCESSOR(limits, "limits")
  STRING_ACCESSOR(onconflict, "onConflict")
  STRING_ACCESSOR(progress, "progress")
  STRING_ACCESSOR(prototype, "prototype")
  STRING_ACCESSOR(rate, "rate")
  STRING_ACCESSOR(read_bigints, "readBigInts")
  STRING_ACCESSOR(result, "result")
  STRING_ACCESSOR(return_arrays, "returnArrays")
  STRING_ACCESSOR(size, "size")
  STRING_ACCESSOR(source, "source")
  STRING_ACCESSOR(start, "start")
  STRING_ACCESSOR(step, "step")
  STRING_ACCESSOR(table, "table")
  STRING_ACCESSOR(target, "target")
  STRING_ACCESSOR(timeout, "timeout")
  STRING_ACCESSOR(total_pages, "totalPages")
  STRING_ACCESSOR(remaining_pages, "remainingPages")
#undef STRING_ACCESSOR
#define TEMPLATE_ACCESSOR(name, type) \
  v8::Local<v8::type> name() { return name##_.Get(isolate_); } \
  void set_##name(v8::Local<v8::type> value) { name##_.Reset(isolate_, value); } \
  private: v8::Global<v8::type> name##_; public:
  TEMPLATE_ACCESSOR(iter_template, DictionaryTemplate)
  TEMPLATE_ACCESSOR(sqlite_column_template, DictionaryTemplate)
  TEMPLATE_ACCESSOR(sqlite_run_result_template, DictionaryTemplate)
  TEMPLATE_ACCESSOR(sqlite_limits_template, ObjectTemplate)
  TEMPLATE_ACCESSOR(sqlite_session_constructor_template, FunctionTemplate)
  TEMPLATE_ACCESSOR(sqlite_statement_sync_constructor_template, FunctionTemplate)
  TEMPLATE_ACCESSOR(sqlite_statement_sync_iterator_constructor_template, FunctionTemplate)
#undef TEMPLATE_ACCESSOR
 private:
  Permission permission_;
  v8::Isolate* isolate_ = nullptr;
};

class BaseObject {
 public:
  enum { kInternalFieldCount = 1 };
  BaseObject(Environment* env, v8::Local<v8::Object> object)
      : env_(env), object_(env->isolate(), object), lifetime_(std::make_shared<int>(0)) {
    object->SetAlignedPointerInInternalField(0, this);
  }
  virtual ~BaseObject() { lifetime_.reset(); object_.Reset(); }
  virtual void MemoryInfo(MemoryTracker*) const {}
  virtual const void* TypeTag() const = 0;
  Environment* env() const { return env_; }
  v8::Local<v8::Object> object() const { return object_.Get(env_->isolate()); }
  std::weak_ptr<int> lifetime() const { return lifetime_; }
  template <class T> static T* Unwrap(v8::Local<v8::Value> value) {
    if (!value->IsObject()) return nullptr;
    auto obj = value.As<v8::Object>();
    if (obj->InternalFieldCount() < 1) return nullptr;
    auto* base = static_cast<BaseObject*>(obj->GetAlignedPointerFromInternalField(0));
    return base && base->TypeTag() == T::TypeId() ? static_cast<T*>(base) : nullptr;
  }
  template <class T> static T* FromJSObject(v8::Local<v8::Value> value) { return Unwrap<T>(value); }
  void MakeWeak() { weak_requested_ = true; if (refs_ == 0) SetWeak(); }
  void AddRef() {
    if (refs_++ == 0 && weak_) { object_.ClearWeak(); weak_ = false; }
  }
  void Release() {
    assert(refs_ > 0);
    if (--refs_ == 0) {
      if (weak_requested_) SetWeak();
      else delete this;
    }
  }
 private:
  static void OnCollect(const v8::WeakCallbackInfo<BaseObject>& info) {
    auto* self = info.GetParameter();
    self->object_.Reset();
    delete self;
  }
  void SetWeak() {
    if (!weak_) {
      object_.SetWeak(this, OnCollect, v8::WeakCallbackType::kParameter);
      weak_ = true;
    }
  }
  Environment* env_;
  v8::Global<v8::Object> object_;
  std::shared_ptr<int> lifetime_;
  int refs_ = 0;
  bool weak_requested_ = false;
  bool weak_ = false;
};

template <class T> class BaseObjectWeakPtr;
template <class T> class BaseObjectPtr {
 public:
  BaseObjectPtr() = default;
  BaseObjectPtr(std::nullptr_t) {}
  explicit BaseObjectPtr(const BaseObjectWeakPtr<T>& p) : BaseObjectPtr(p.get()) {}
  explicit BaseObjectPtr(T* p) : ptr_(p) { if (ptr_) ptr_->AddRef(); }
  BaseObjectPtr(const BaseObjectPtr& p) : BaseObjectPtr(p.ptr_) {}
  BaseObjectPtr(BaseObjectPtr&& p) noexcept : ptr_(std::exchange(p.ptr_, nullptr)) {}
  ~BaseObjectPtr() { if (ptr_) ptr_->Release(); }
  BaseObjectPtr& operator=(BaseObjectPtr p) { std::swap(ptr_, p.ptr_); return *this; }
  T* get() const { return ptr_; }
  T* operator->() const { return ptr_; }
  T& operator*() const { return *ptr_; }
  explicit operator bool() const { return ptr_ != nullptr; }
  void reset() { *this = BaseObjectPtr(); }
  bool operator==(std::nullptr_t) const { return ptr_ == nullptr; }
 private:
  T* ptr_ = nullptr;
};
template <class T> class BaseObjectWeakPtr {
 public:
  BaseObjectWeakPtr() = default;
  explicit BaseObjectWeakPtr(T* p) : ptr_(p), lifetime_(p ? p->lifetime() : std::weak_ptr<int>{}) {}
  BaseObjectWeakPtr(const BaseObjectPtr<T>& p) : BaseObjectWeakPtr(p.get()) {}
  T* get() const { return lifetime_.expired() ? nullptr : ptr_; }
  T* operator->() const { return get(); }
  explicit operator bool() const { return get() != nullptr; }
 private:
  T* ptr_ = nullptr;
  std::weak_ptr<int> lifetime_;
};
template <class T, class... Args> BaseObjectPtr<T> MakeBaseObject(Args&&... args) {
  return BaseObjectPtr<T>(new T(std::forward<Args>(args)...));
}
#define ASSIGN_OR_RETURN_UNWRAP(out, value, ...) do { \
  *(out) = node::BaseObject::Unwrap<std::remove_pointer_t<std::remove_reference_t<decltype(**(out))>>>(value); \
  if (!*(out)) return __VA_ARGS__; \
} while (0)

class ThreadPoolWork {
 public:
  ThreadPoolWork(Environment*, const char*) {}
  virtual ~ThreadPoolWork() = default;
  virtual void DoThreadPoolWork() = 0;
  virtual void AfterThreadPoolWork(int) = 0;
  void ScheduleWork() {
    work_.data = this;
    int status = uv_queue_work(uv_default_loop(), &work_,
        [](uv_work_t* req) {
#ifndef __wasi__
          static_cast<ThreadPoolWork*>(req->data)->DoThreadPoolWork();
#endif
        },
        [](uv_work_t* req, int status) {
          auto* self = static_cast<ThreadPoolWork*>(req->data);
#ifdef __wasi__
          // WASI instances have separate descriptor tables. SQLite's backup
          // handles must stay on the instance that opened their files.
          if (status == 0) self->DoThreadPoolWork();
#endif
          self->AfterThreadPoolWork(status);
        });
    CHECK_EQ(status, 0);
  }
 private:
  uv_work_t work_{};
};

// Helpers used by the Node SQLite binding.
inline const char* FormatArg(const std::string& s) { return s.c_str(); }
inline const char* FormatArg(const Utf8Value& s) { return *s; }
template <class T> T FormatArg(T value) { return value; }
template <class... Args>
void ThrowError(v8::Isolate* isolate, const char* code, const char* fmt, const Args&... args) {
  char message[2048];
  if constexpr (sizeof...(args) == 0) {
    std::snprintf(message, sizeof(message), "%s", fmt);
  } else {
    std::snprintf(message, sizeof(message), fmt, FormatArg(args)...);
  }
  auto text = v8::String::NewFromUtf8(isolate, message).ToLocalChecked();
  auto error = std::strcmp(code, "ERR_INVALID_ARG_TYPE") == 0
      ? v8::Exception::TypeError(text)
      : std::strcmp(code, "ERR_OUT_OF_RANGE") == 0
          ? v8::Exception::RangeError(text) : v8::Exception::Error(text);
  error.As<v8::Object>()->Set(isolate->GetCurrentContext(),
      v8::String::NewFromUtf8Literal(isolate, "code"),
      v8::String::NewFromUtf8(isolate, code).ToLocalChecked()).Check();
  isolate->ThrowException(error);
}
inline void ThrowError(v8::Isolate* i, const char* code, const std::string& message) {
  ThrowError(i, code, message.c_str());
}
inline v8::Isolate* GetIsolate(v8::Isolate* i) { return i; }
inline v8::Isolate* GetIsolate(Environment* e) { return e->isolate(); }
#define THROW_ERR_INVALID_ARG_TYPE(i, ...) node::ThrowError(node::GetIsolate(i), "ERR_INVALID_ARG_TYPE", __VA_ARGS__)
#define THROW_ERR_INVALID_ARG_VALUE(i, ...) node::ThrowError(node::GetIsolate(i), "ERR_INVALID_ARG_VALUE", __VA_ARGS__)
#define THROW_ERR_INVALID_STATE(i, ...) node::ThrowError(node::GetIsolate(i), "ERR_INVALID_STATE", __VA_ARGS__)
#define THROW_ERR_OUT_OF_RANGE(i, ...) node::ThrowError(node::GetIsolate(i), "ERR_OUT_OF_RANGE", __VA_ARGS__)
#define THROW_ERR_LOAD_SQLITE_EXTENSION(i, ...) node::ThrowError(node::GetIsolate(i), "ERR_LOAD_SQLITE_EXTENSION", __VA_ARGS__)
#define THROW_ERR_CONSTRUCT_CALL_REQUIRED(i) node::ThrowError(node::GetIsolate(i), "ERR_CONSTRUCT_CALL_REQUIRED", "Cannot call constructor without `new`")
#define THROW_ERR_ILLEGAL_CONSTRUCTOR(i) node::ThrowError(node::GetIsolate(i), "ERR_ILLEGAL_CONSTRUCTOR", "Illegal constructor")
#define THROW_ERR_INVALID_URL_SCHEME(i) node::ThrowError(node::GetIsolate(i), "ERR_INVALID_URL_SCHEME", "The URL must be of scheme file:")
#define THROW_ERR_MEMORY_ALLOCATION_FAILED(i) node::ThrowError(node::GetIsolate(i), "ERR_MEMORY_ALLOCATION_FAILED", "Memory allocation failed")
#define THROW_IF_INSUFFICIENT_PERMISSIONS(...) do {} while (0)

inline void ToNamespacedPath(Environment*, BufferValue*) {}
inline v8::Local<v8::Value> ERR_LOAD_SQLITE_EXTENSION(v8::Isolate* i, const char* message) {
  return v8::Exception::Error(v8::String::NewFromUtf8(i, message ? message : "SQLite extension error").ToLocalChecked());
}
}  // namespace node
#endif
