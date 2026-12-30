#include <nan.h>

using namespace Nan;
using namespace v8;

void InspectCallback(const v8::FunctionCallbackInfo<v8::Value>& info) {
  Local<Object> result = New<Object>();
  Nan::Set(result, New("this").ToLocalChecked(), info.This()).Check();
  Nan::Set(result, New("data").ToLocalChecked(), info.Data()).Check();
  Nan::Set(result, New("construct").ToLocalChecked(), New(info.IsConstructCall())).Check();
  Nan::Set(result, New("fields").ToLocalChecked(),
           New(info.This()->InternalFieldCount())).Check();
  Local<Value> newTarget = info.NewTarget();
  Nan::Set(result, New("newTarget").ToLocalChecked(),
      newTarget.IsEmpty() ? Undefined().As<Value>() : newTarget).Check();
  info.GetReturnValue().Set(result);
}

NAN_METHOD(NewThing) {
  if (info.IsConstructCall()) info.GetReturnValue().Set(info.This());
}

NAN_METHOD(EscapeValue) {
  Nan::EscapableHandleScope scope;
  Local<Object> value = New<Object>();
  Nan::Set(value, New("answer").ToLocalChecked(), New(42)).Check();
  info.GetReturnValue().Set(scope.Escape(value));
}

NAN_MODULE_INIT(Init) {
  Local<FunctionTemplate> directTemplate = FunctionTemplate::New(
      Isolate::GetCurrent(), InspectCallback,
      New("direct-data").ToLocalChecked());
  directTemplate->InstanceTemplate()->SetInternalFieldCount(1);
  Local<Function> direct = directTemplate->GetFunction(
      Isolate::GetCurrent()->GetCurrentContext()).ToLocalChecked();
  Nan::Set(target, New("inspect").ToLocalChecked(), direct).Check();

  Local<FunctionTemplate> thingTemplate = New<FunctionTemplate>(NewThing);
  thingTemplate->PrototypeTemplate()->Set(
      New("inspect").ToLocalChecked(),
      FunctionTemplate::New(Isolate::GetCurrent(), InspectCallback,
                             New("prototype-data").ToLocalChecked()));
  Local<Function> thing = GetFunction(thingTemplate).ToLocalChecked();
  Nan::Set(target, New("Thing").ToLocalChecked(), thing).Check();

  auto isolate = Isolate::GetCurrent();
  auto context = isolate->GetCurrentContext();
  auto earlyThing = thing->NewInstance(context).ToLocalChecked();
  Nan::Set(target, New("earlyThing").ToLocalChecked(), earlyThing).Check();
  auto signature = Signature::New(isolate, thingTemplate);
  auto signedInspect = FunctionTemplate::New(
      isolate, InspectCallback, New("signed-data").ToLocalChecked(), signature);
  Nan::Set(target, New("signedInspect").ToLocalChecked(),
           signedInspect->GetFunction(context).ToLocalChecked()).Check();
  auto objectTemplate = ObjectTemplate::New(isolate, thingTemplate);
  Nan::Set(target, New("templatedThing").ToLocalChecked(),
           objectTemplate->NewInstance(context).ToLocalChecked()).Check();

  auto inspectData = New("non-constructor-data").ToLocalChecked();
  auto onlyCall = FunctionTemplate::New(
      isolate, InspectCallback, inspectData, Local<Signature>(), 2,
      ConstructorBehavior::kThrow);
  Nan::Set(target, New("templateOnlyCall").ToLocalChecked(),
           onlyCall->GetFunction(context).ToLocalChecked()).Check();
  Nan::Set(target, New("functionOnlyCall").ToLocalChecked(),
           Function::New(context, InspectCallback, inspectData, 3,
                         ConstructorBehavior::kThrow).ToLocalChecked()).Check();
  auto noCallback = FunctionTemplate::New(
      isolate, nullptr, Local<Value>(), Local<Signature>(), 65537);
  Nan::Set(target, New("noCallback").ToLocalChecked(),
           noCallback->GetFunction(context).ToLocalChecked()).Check();

  Local<ObjectTemplate> callableTemplate = New<ObjectTemplate>();
  callableTemplate->SetCallAsFunctionHandler(
      InspectCallback, New("callable-data").ToLocalChecked());
  Nan::Set(target, New("callable").ToLocalChecked(),
           NewInstance(callableTemplate).ToLocalChecked()).Check();
  SetMethod(target, "escape", EscapeValue);
}

NODE_MODULE(callbackinfo, Init)
