# ELIZA 中文版（elizacn）

世界第一个聊天机器人 **ELIZA**（Joseph Weizenbaum, MIT, 1966）的现代中文重写版。

> **线上体验：** [eliza.liang.world](https://eliza.liang.world)

纯静态、零依赖、双击即用：完整保留 1966 年规则引擎的机制与精神，针对中文无空格特性重写为**词典分词 + token 级模式匹配**，并可选接入 DeepSeek 等 OpenAI 兼容大模型作兜底回复。

## 特性

- **规则引擎忠实复刻**：关键词 rank 排序、`*` 通配回溯、`@同义词组`、`(n)` 参数重组、`goto` 跳转、`$` 记忆队列（旧话重提）、`xnone` 兜底
- **中文分词匹配**：内置词典前向最大匹配（FMM），无需外部分词库
- **代词视角翻转**：pres 口语归一化（俺→我、啥→什么）、posts 参数翻转（我↔你、我的↔你的）
- **复现 1966 原文对话**：内置 Weizenbaum 论文中 "typical conversation" 15 句示范对话的中文翻译，一键逐步播放
- **LLM 可选兜底**：规则为主；仅当 ELIZA 无话可说时调用大模型（DeepSeek / 任意 OpenAI 兼容接口），失败自动回退规则回复
- **零依赖**：ES5 风格 JavaScript，无需构建、无需 npm，任意现代浏览器直接打开
- **对话自动保存在本机**：刷新/重开页面可恢复上次对话；重置需二次确认，清空只发生在本机
- **LLM 可观测**：等待态「思考中」、成功标记 `LLM`、失败时明确提示并回退规则；设置内可「测试连接」、一键清除本机 Key
- **细节体验**：空输入禁用发送、移动端输入区吸底、键盘焦点可见、`prefers-reduced-motion` 自动关闭打字动画、对话读屏播报

## 快速开始

直接双击打开 `eliza_cn.html` 即可对话。

也可用任意静态服务器（推荐，便于 LLM 的 CORS 请求）：

```bash
# 任选其一
python -m http.server 8000
npx serve .
```

然后访问 `http://localhost:8000/eliza_cn.html`。

### 使用提示

- 试试说："我很焦虑"、"我总是加班"、"我梦见……"、"你害怕我吗"
- 退出词：再见 / 拜拜 / 结束 / 退出 / 不聊了 / 告辞 / 回见
- 点击 **"复现 1966 年示范对话"** 观看与 Weizenbaum 论文一致的中文版对话

### 配置 LLM 兜底（可选）

打开页面「设置」面板：

| 配置项 | 说明 |
|---|---|
| LLM 兜底 | 勾选启用 |
| API Key | 填入自己的 Key（仅保存在本机 localStorage） |
| Base URL | 默认 `https://api.deepseek.com/v1`（任意 OpenAI 兼容服务均可） |
| 模型 | 默认 `deepseek-chat` |

> 注意：浏览器直连 API 可能受 CORS 限制，如遇拦截请使用本地代理转发。
> 请勿在源码中硬编码 API Key——开源代码中的密钥会公开泄露。

## 文件结构

```
elizacn/
├── eliza_cn.html      # 界面：学术风 UI + 复现对话 + LLM 设置
├── elizacn.js         # 引擎：FMM 分词器 + token 级规则匹配器
├── elizacndata.js     # 规则数据：词库、同义词、关键词表、pres/posts
├── test_cn.js         # 回归测试（Node，27 项断言）
├── validate_cn.js     # 数据完整性验证器（参数编号/goto/组引用）
├── dev_server.js      # 本地测试服务器（Node，零依赖）
├── LICENSE            # MIT
└── README.md
```

## 架构

### 引擎（elizacn.js）

```
transform(text)
  ├─ 清洗：标点→句分隔，pres 归一化
  ├─ 按句切分 → FMM 分词（内置词典，最长匹配）
  ├─ 退出词检查
  ├─ 关键词按 rank 降序 → _execRule()
  │    ├─ decomp 模式在 token 序列上贪婪回溯匹配（* / @组 / 词条）
  │    ├─ reasmb 选择（随机 或 noRandom 轮换）
  │    ├─ goto 跳转 / (n) 参数插入（posts 代词翻转）
  │    └─ $ 规则仅入记忆不回复
  ├─ 无匹配 → 记忆队列重提（_memGet）
  └─ 仍无 → xnone 兜底（标记 fallback，可触发 LLM）
```

### 规则语法（canonical 形式）

```js
["关键词", rank, [
  ["decomp 模式", [
    "重组句 (n)",
    "goto 其他关键词"
  ]]
]]
```

- `*`：任意词序列（贪婪回溯，按顺序成为参数 `(1) (2) ...`）
- `@组名`：同义词组匹配（同样计入参数编号）
- `词*` / `*词`：前后缀通配
- `$` 前缀：该分解仅存入记忆，不直接回复
- 关键词以 `@组名` 开头时，组内任一词出现即触发

## 测试与验证

```bash
node test_cn.js       # 回归测试：1966 示范对话 15 句 + 边界用例，共 27 项
node validate_cn.js   # 数据验证：参数编号 / goto 目标 / @组引用 / 空回复
```

## 与 1966 原版的对应关系

| Weizenbaum 1966（MAD-SLIP） | 本实现（JavaScript） |
|---|---|
| 关键词排序与分解匹配 | 同名机制，rank 降序 |
| 重组句与参数替换 | `(n)` 参数，post 代词翻转 |
| 记忆机制（MEMORY） | `$` 规则 + `_memGet` 队列 |
| 英语词边界匹配 | 中文词典 FMM 分词 + token 匹配 |
| IBM 7094 电传打字机 | 浏览器（学术风界面，逐字打字效果） |

## 参考文献与致谢

- Weizenbaum, J. *ELIZA — A Computer Program For the Study of Natural Language Communication Between Man and Machine.* Communications of the ACM 9(1), 1966: 36–45.
- Landsteiner, N. *elizabot.js v.1.1* (2005), mass:werk — media environments. 本项目的规则结构（关键词/分解/重组、pres/posts、记忆机制）遵循该实现的 canonical 形式，中文规则数据参考其英文规则集翻译并扩展。

## 许可证

[MIT](LICENSE)
