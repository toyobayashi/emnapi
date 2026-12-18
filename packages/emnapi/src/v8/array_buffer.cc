#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <new>
#include <memory>

#include "v8_impl.h"

namespace v8 {

extern "C" {
  V8_EXTERN internal::Address _v8_array_buffer_view_buffer(
      internal::Address view);
  V8_EXTERN size_t _v8_array_buffer_view_byte_offset(
      internal::Address view);
  V8_EXTERN size_t _v8_array_buffer_view_byte_length(
      internal::Address view);
  V8_EXTERN size_t _v8_array_buffer_byte_length(
      internal::Address buffer);
  V8_EXTERN internal::Address _v8_array_buffer_get_backing_store(
      internal::Address buffer, size_t* byte_length);
  V8_EXTERN void _v8_backing_store_set(
      internal::Address backing_store, internal::Address buffer,
      internal::Address data, size_t byte_length);
  V8_EXTERN internal::Address _v8_backing_store_data(
      internal::Address backing_store);
  V8_EXTERN size_t _v8_backing_store_byte_length(
      internal::Address backing_store);
  V8_EXTERN void _v8_backing_store_delete(
      internal::Address backing_store);
  V8_EXTERN internal::Address _v8_array_buffer_new(Isolate*, size_t,
                                                  BackingStoreInitializationMode);
  V8_EXTERN internal::Address _v8_uint8_array_new(internal::Address, size_t, size_t);
  V8_EXTERN void _v8_backing_store_sync(internal::Address);
  V8_EXTERN internal::Address _v8_array_buffer_from_data(
      const void*, size_t, void*, void (*)(void*));
}

namespace {
// BackingStore is an opaque V8 type. The emnapi implementation stores its
// metadata here; mapped stores also retain the JS buffer in ExternalMemory.
struct StoreData {
  bool mapped;
  void* data;
  size_t length;
  BackingStore::DeleterCallback deleter;
  void* deleter_data;
};

BackingStore* NewStore(StoreData data) {
  void* storage = ::operator new(sizeof(StoreData));
  new (storage) StoreData(data);
  return reinterpret_cast<BackingStore*>(storage);
}

StoreData* Store(BackingStore* store) {
  return reinterpret_cast<StoreData*>(store);
}
const StoreData* Store(const BackingStore* store) {
  return reinterpret_cast<const StoreData*>(store);
}

void FreeStore(void* data, size_t, void*) { std::free(data); }
void ReleaseSharedStore(void* data) {
  delete static_cast<std::shared_ptr<BackingStore>*>(data);
}
}  // namespace

BackingStore::BackingStore() {}

BackingStore::~BackingStore() {
  auto* store = Store(this);
  if (store->mapped) {
    _v8_backing_store_delete(reinterpret_cast<internal::Address>(this));
  } else if (store->deleter) {
    store->deleter(store->data, store->length, store->deleter_data);
  }
}

void* BackingStore::Data() const { return Store(this)->data; }
size_t BackingStore::ByteLength() const { return Store(this)->length; }

void BackingStore::EmptyDeleter(void*, size_t, void*) {}

size_t ArrayBuffer::ByteLength() const {
  return _v8_array_buffer_byte_length(
      internal::ValueHelper::ValueAsAddress(this));
}

std::shared_ptr<BackingStore> ArrayBuffer::GetBackingStore() {
  size_t byte_length = 0;
  const internal::Address buffer = internal::ValueHelper::ValueAsAddress(this);
  internal::Address data = _v8_array_buffer_get_backing_store(
      buffer, &byte_length);
  std::shared_ptr<BackingStore> backing_store(NewStore({
      true, reinterpret_cast<void*>(data), byte_length, nullptr, nullptr}));
  _v8_backing_store_set(
      reinterpret_cast<internal::Address>(backing_store.get()),
      buffer, data, byte_length);
  return backing_store;
}

std::unique_ptr<BackingStore> ArrayBuffer::NewBackingStore(
    Isolate*, size_t length, BackingStoreInitializationMode mode,
    BackingStoreOnFailureMode on_failure) {
  void* data = std::malloc(length ? length : 1);
  if (!data) {
    if (on_failure == BackingStoreOnFailureMode::kOutOfMemory) std::abort();
    return {};
  }
  if (mode == BackingStoreInitializationMode::kZeroInitialized && length)
    std::memset(data, 0, length);
  return std::unique_ptr<BackingStore>(NewStore({false, data, length, FreeStore, nullptr}));
}

std::unique_ptr<BackingStore> ArrayBuffer::NewBackingStore(
    void* data, size_t length, BackingStore::DeleterCallback deleter,
    void* deleter_data) {
  return std::unique_ptr<BackingStore>(NewStore(
      {false, data, length, deleter, deleter_data}));
}

Local<ArrayBuffer> ArrayBuffer::New(Isolate* isolate, size_t length,
                                    BackingStoreInitializationMode mode) {
  return v8impl::V8LocalValueFromAddress(_v8_array_buffer_new(isolate, length, mode))
      .As<ArrayBuffer>();
}

Local<Uint8Array> Uint8Array::New(Local<ArrayBuffer> buffer, size_t offset, size_t length) {
  if (buffer.IsEmpty()) return {};
  return v8impl::V8LocalValueFromAddress(_v8_uint8_array_new(
      internal::ValueHelper::ValueAsAddress(*buffer), offset, length)).As<Uint8Array>();
}

Local<ArrayBuffer> ArrayBuffer::New(Isolate*, std::shared_ptr<BackingStore> store) {
  if (!store) return {};
  if (Store(store.get())->mapped) {
    // Publish writes made through Data() to the original JS buffer first.
    _v8_backing_store_sync(reinterpret_cast<internal::Address>(store.get()));
  }
  // Keep the native allocation alive until the JS buffer is collected.
  // Wasm linear memory cannot be adopted as a standalone JS ArrayBuffer.
  auto* owner = new std::shared_ptr<BackingStore>(std::move(store));
  auto address = _v8_array_buffer_from_data((*owner)->Data(), (*owner)->ByteLength(),
                                            owner, ReleaseSharedStore);
  if (!address) {
    delete owner;
    return {};
  }
  return v8impl::V8LocalValueFromAddress(address).As<ArrayBuffer>();
}

void* ArrayBuffer::Data() const {
  return const_cast<ArrayBuffer*>(this)->GetBackingStore()->Data();
}

Local<ArrayBuffer> ArrayBufferView::Buffer() {
  internal::Address value = _v8_array_buffer_view_buffer(
      internal::ValueHelper::ValueAsAddress(this));
  if (!value) return Local<ArrayBuffer>();
  return v8impl::V8LocalValueFromAddress(value).As<ArrayBuffer>();
}

size_t ArrayBufferView::ByteOffset() {
  return _v8_array_buffer_view_byte_offset(
      internal::ValueHelper::ValueAsAddress(this));
}

size_t ArrayBufferView::ByteLength() {
  return _v8_array_buffer_view_byte_length(
      internal::ValueHelper::ValueAsAddress(this));
}

size_t ArrayBufferView::CopyContents(void* dest, size_t byte_length) {
  Local<ArrayBuffer> buffer = Buffer();
  if (buffer.IsEmpty()) return 0;
  std::shared_ptr<BackingStore> store = buffer->GetBackingStore();
  // the view can reach past the store's copy of the buffer: another thread
  // can grow a growable SharedArrayBuffer after the copy was made. Copy only
  // bytes the store holds
  const size_t store_length = store->ByteLength();
  const size_t offset = ByteOffset();
  if (offset >= store_length) return 0;
  const size_t length =
      std::min({byte_length, ByteLength(), store_length - offset});
  if (length != 0) {
    std::memcpy(dest, static_cast<char*>(store->Data()) + offset, length);
  }
  return length;
}

bool ArrayBufferView::HasBuffer() const {
  return !const_cast<ArrayBufferView*>(this)->Buffer().IsEmpty();
}

}  // namespace v8
