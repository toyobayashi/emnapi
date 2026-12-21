npm install 的时候要加上 --legacy-peer-deps

没有必要尽量不要修改 v8 头文件，如果确实需要修改，则必须按照 `script/fetch-v8-headers.js` 脚本中描述的 patch 流程来做最小修改，不要直接修改 include 里的头文件。

改动代码后的构建流程：

1. 构建 JS
npm run build -w packages/runtime -w packages/emnapi -w packages/core

2. 构建测试（Emscripten 可能需要链接新的 JS 代码）

3. 运行测试

--------

解决问题时不要头痛医头脚痛医脚，要从问题的根源出发去改。

对于可以轻松验证的功能，不要只改用户提到的问题，却不小心把其他好的地方改坏了。
