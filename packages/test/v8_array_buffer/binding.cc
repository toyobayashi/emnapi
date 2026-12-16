#include <cstdlib>
#include <cstring>
#include <memory>
#include <vector>

#include "v8.h"
#include "node.h"
#include "node_buffer.h"

// copyContents(view, size): v8::ArrayBufferView::CopyContents into a block of
// `size` bytes, returns a Buffer of the bytes it copied
static void CopyContents(const v8::FunctionCallbackInfo<v8::Value>& args) {
  v8::Isolate* isolate = args.GetIsolate();
  const size_t size = args[1].As<v8::Uint32>()->Value();
  std::vector<char> dest(size);
  const size_t length =
      args[0].As<v8::ArrayBufferView>()->CopyContents(dest.data(), size);
  args.GetReturnValue().Set(
      node::Buffer::Copy(isolate, dest.data(), length).ToLocalChecked());
}

static int released_stores = 0;

static void MakeBackingStore(const v8::FunctionCallbackInfo<v8::Value>& args) {
  auto* isolate = args.GetIsolate();
  auto store = v8::ArrayBuffer::NewBackingStore(
      isolate, 4, v8::BackingStoreInitializationMode::kZeroInitialized,
      v8::BackingStoreOnFailureMode::kReturnNull);
  if (!store) return;
  const unsigned char data[] = {1, 2, 3, 4};
  std::memcpy(store->Data(), data, sizeof(data));
  auto buffer = v8::ArrayBuffer::New(isolate, std::move(store));
  args.GetReturnValue().Set(buffer);
}

static void MakeExternalBackingStore(const v8::FunctionCallbackInfo<v8::Value>& args) {
  auto* isolate = args.GetIsolate();
  auto* data = static_cast<unsigned char*>(std::malloc(4));
  if (!data) return;
  const unsigned char contents[] = {5, 6, 7, 8};
  std::memcpy(data, contents, sizeof(contents));
  auto store = v8::ArrayBuffer::NewBackingStore(data, 4,
      [](void* ptr, size_t, void*) {
        std::free(ptr);
        ++released_stores;
      }, nullptr);
  args.GetReturnValue().Set(v8::ArrayBuffer::New(isolate, std::move(store)));
}

static void ReleasedStores(const v8::FunctionCallbackInfo<v8::Value>& args) {
  args.GetReturnValue().Set(v8::Integer::New(args.GetIsolate(), released_stores));
}

static void ReuseBackingStore(const v8::FunctionCallbackInfo<v8::Value>& args) {
  auto buffer = args[0].As<v8::ArrayBuffer>();
  auto store = buffer->GetBackingStore();
  if (store->ByteLength()) static_cast<unsigned char*>(store->Data())[0] = 42;
  args.GetReturnValue().Set(v8::ArrayBuffer::New(args.GetIsolate(), store));
}

NODE_MODULE_INIT() {
  NODE_SET_METHOD(exports, "copyContents", CopyContents);
  NODE_SET_METHOD(exports, "makeBackingStore", MakeBackingStore);
  NODE_SET_METHOD(exports, "makeExternalBackingStore", MakeExternalBackingStore);
  NODE_SET_METHOD(exports, "releasedStores", ReleasedStores);
  NODE_SET_METHOD(exports, "reuseBackingStore", ReuseBackingStore);
}
