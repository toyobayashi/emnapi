#include "v8_impl.h"

namespace v8 {

extern "C" {
  V8_EXTERN internal::Address _v8_promise_resolver_new(internal::Address);
  V8_EXTERN internal::Address _v8_promise_resolver_promise(internal::Address);
  V8_EXTERN int _v8_promise_resolver_settle(internal::Address, internal::Address, int);
}

MaybeLocal<Promise::Resolver> Promise::Resolver::New(Local<Context> context) {
  return v8impl::V8LocalValueFromAddress(_v8_promise_resolver_new(
      v8impl::AddressFromV8LocalValue(context))).As<Promise::Resolver>();
}

Local<Promise> Promise::Resolver::GetPromise() {
  return v8impl::V8LocalValueFromAddress(_v8_promise_resolver_promise(
      internal::ValueHelper::ValueAsAddress(this))).As<Promise>();
}

Maybe<bool> Promise::Resolver::Resolve(Local<Context>, Local<Value> value) {
  return Just(_v8_promise_resolver_settle(internal::ValueHelper::ValueAsAddress(this),
      v8impl::AddressFromV8LocalValue(value), 0) != 0);
}

Maybe<bool> Promise::Resolver::Reject(Local<Context>, Local<Value> value) {
  return Just(_v8_promise_resolver_settle(internal::ValueHelper::ValueAsAddress(this),
      v8impl::AddressFromV8LocalValue(value), 1) != 0);
}

}
