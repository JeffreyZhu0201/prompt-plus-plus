# Prompt++ 产品与技术规划（PLAN）

> 版本：v0.3（规划稿） · 日期：2026-12-19 · 范围：MVP 规划与设计决策，不含实现代码
> 项目代号：`prompt-plus-plus` · 文档语言：中文（产品 UI 亦为 zh-CN）
>
> **修订记录**
> - v0.3（2026-12-19）：按用户答复，第 3 列底部改为两个按钮——主按钮「存档并复制」（保存模板 + 建档 + 复制），次按钮「仅复制」（只写剪贴板，不保存、不建档、不计数）。
> - v0.2（2026-12-19）：按用户答复更新——确认 MongoDB + Mongoose；取消「恢复版本」，改为在第 3 列只读预览历史快照；第 4 列新增常驻的 `latest` 行表示当前模板。
> - v0.1（2026-12-19）：初稿。

---

## 0. 决策摘要（TL;DR）

| 议题 | 决策 | 一句话理由 |
| --- | --- | --- |
| 产品形态 | 纯文本「提示词模板工作台」，MVP 不调用 LLM、不做生成与评分 | 先把「写清楚、可复用、可追溯」这件事做扎实，AI 能力是后续增强而非地基 |
| 核心数据模型 | 模板 = 有序 Block 数组（`text` / `blank`），`rawTemplate` 是可编辑的文本镜像 | 渲染、校验、版本快照都有稳定结构；纯文本正则解析作为输入层而非存储层 |
| 编辑器 | 渲染态「填空」+ 源码态 CodeMirror 6（编辑模式开启时） | token 高亮、中文 IME 友好、体积可控；TipTap 作为后续富文本备选 |
| 前端状态 | TanStack Query（服务端状态）+ Zustand（UI 状态）+ URL query 承载选中项 | 避免把选中态、草稿、缓存混在一个 store 里 |
| 版本策略 | 版本只由「存档并复制」产生；内容哈希相同则去重只记使用事件；历史版本仅在第 3 列**只读预览**，不提供恢复/回滚；版本列首行固定为 `latest`（当前模板）；「仅复制」不计数、不建档、不写 outbox（Q-07 已确认 2026-12-19） | 历史是档案，不是可回写的草稿；避免误覆盖当前模板 |
| 版本并发 | `PromptTemplate.rev` 乐观锁，冲突返回 `409 REV_CONFLICT` | 多标签页/多设备下不静默覆盖 |
| 第 3 列操作 | 主按钮「存档并复制」（全圆角 pill，`999px`，高 40px，右下角）+ 次按钮「仅复制」（1px 线框，高 40px，位于其左 12px） | 一个默认可追溯，一个允许「快速拿走、不留痕」；主次分明 |
| 视觉 | 生成纸 `#F5F3EE`、墨 `#2A2823`、1px 细线、2px 直角微圆、无渐变无重投影 | 扁平化日式侘寂：低饱和、留白、克制的层次 |
| 认证 | Auth.js v5（NextAuth）+ Credentials（邮箱密码）+ JWT 会话 | 自托管、无外部 SaaS 依赖，与 Docker 部署一致 |
| 多租户 | `Workspace` + `Membership`；注册时自动创建个人空间，MVP UI 只暴露个人空间 | Schema 先支持团队，产品后开放，避免二次迁移 |
| 技术栈 | Next.js 15 App Router + TypeScript strict + Tailwind v4 + MongoDB 7 + Mongoose 8 + Docker Compose | 与需求一致；Mongoose 仅运行在 Node runtime |
| 文档中「mongooseDB」 | 理解为 **MongoDB 数据库 + Mongoose ODM**，不是某个叫 mongooseDB 的产品 | 见 §11.3 开放问题 Q-00 的确认项 |

---

## 1. 产品定位与 MVP 边界

### 1.1 一句话定位

**Prompt++ 是一个把提示词从「一次性聊天记录」变成「可复用、可填空、可版本化资产」的工作台。**

它把一条提示词拆成两部分：

- **固定模板（hard prompt）**：角色、任务、约束、输出格式等固化指令，由模板作者维护；
- **空位（blank）**：这次具体要填的产品名、受众、语气、素材等，由使用者填写。

非专业用户只需要填空；专业用户可以在编辑模式下维护固定指令与空位结构。两者共用同一套模板与同一份历史。

### 1.2 要解决的具体问题

「提示词写不清、意图表达不明确」在真实使用中通常表现为三类失败：

1. **缺结构**：没有角色、没有约束、没有输出格式，模型只能靠猜；
2. **不复用**：每次都要重写一遍，好用的提示词散落在聊天记录里；
3. **不可追溯**：改过几版之后，不知道哪一版效果更好，也回不去。

对应地，产品的三个支点是：**模板化（结构）→ 填空化（降低门槛）→ 版本化（可追溯）**。

### 1.3 目标用户

| 优先级 | 人群 | 典型场景 | 关键诉求 |
| --- | --- | --- | --- |
| P0 | 非专业用户：运营、HR、教师、学生、小微企业主 | 写周报、写商品文案、写邮件、做会议纪要、出练习题 | 不想学「提示词工程」，打开模板填空即可用 |
| P0 | 专业用户：提示词工程师、AI 应用开发者、内容创作者 | 维护一套可复用的 system prompt、变量化模板、多场景变体 | 能精细编辑固定指令、管理空位、对比历史版本 |
| P1 | 2–10 人小团队 | 共享一套团队模板库、统一输出规范 | 共享、权限、审计（MVP 之后） |
| P2 | 教育/培训场景 | 教学用模板分发 | 只读分享链接（MVP 之后） |

### 1.4 核心用户故事

| ID | 角色 | 故事 | 验收信号 |
| --- | --- | --- | --- |
| US-01 | 非专业用户 | 我想打开「写周报」模板，只填写几个空位，就得到一段完整可用的提示词 | 不进入编辑模式也能完成填写并复制 |
| US-02 | 专业用户 | 我想维护模板里的固定指令（角色、约束、输出格式），并在多个场景复用 | 编辑模式可改固定文本；改动自动保存并可回看历史快照 |
| US-03 | 任何用户 | 我复制完整提示词并想留档时，系统自动留下这次快照，我能回看 | 点击「存档并复制」后第 4 列出现版本记录 |
| US-04 | 任何用户 | 我不想在填空时误改固定模板 | 编辑开关关闭时固定文本只读，空位仍可填 |
| US-05 | 任何用户 | 我的分类、模板、版本对其他人不可见 | 跨账号访问返回 404，不泄露资源是否存在 |
| US-06 | 任何用户 | 我想全程用键盘完成「填写 → 复制」 | `⌘/Ctrl+Enter` 触发存档并复制；`⌘/Ctrl+Shift+Enter` 触发仅复制 |
| US-07 | 专业用户 | 我想在第 3 列临时查看某一版历史快照，确认当时的内容，但不覆盖当前模板 | 点击版本行后第 3 列只读显示该快照；当前模板与 `rev` 不变 |
| US-08 | 专业用户 | 同一模板被复制多次但内容没变时，历史不要被重复记录刷屏 | 相同内容哈希只累计使用次数，不新增版本 |
| US-09 | 专业用户 | 有时我只想把当前内容拿走试用，不想为这次复制留下档案 | 点击「仅复制」立即写入剪贴板；第 4 列、复制次数、模板 `rev` 均不变 |

### 1.5 产品原则

1. **结构先于自由**：先给结构（模板 + 空位），再谈自由发挥。
2. **模板即文档**：一条提示词是一个可阅读、可编辑的文档，而不是一堆表单字段。
3. **历史即档案**：版本是不可变快照，只能追加，不能改写。
4. **默认安全**：默认不锁定模板的是「填写态」；默认不删除任何东西（软删除）。
5. **少即是多**：一屏四列、一个主按钮、一种强调色。任何新增元素都要证明它值得占据留白（「仅复制」是唯一经论证的例外：它把「不留档的快速试用」从主流程里剥离出来，反而让主按钮语义更纯）。

### 1.6 MVP 边界（明确非目标）

MVP 交付的是**「注册 → 建分类 → 建模板 → 填空 → 存档并复制（或仅复制）→ 查看/预览版本」的完整闭环**，且数据按用户隔离。以下明确不做：

- ❌ 不调用任何 LLM：不生成提示词、不评分、不自动优化、不做对话预览；
- ❌ 不做实时协作（多人同时编辑同一模板）；
- ❌ 不做公开模板市场、公开分享链接、嵌入代码；
- ❌ 不做订阅计费、用量配额、发票；
- ❌ 不做移动 App、浏览器插件、桌面客户端；
- ❌ 不做富文本、图片、附件、Markdown 渲染（提示词按纯文本处理）；
- ❌ 不做英文 UI（zh-CN only，文案集中管理，为 i18n 预留 key）；
- ❌ 不做提示词 A/B 测试与效果统计（只统计复制次数）；
- ❌ 不做导入 Notion/飞书文档（M4 可提供 JSON 导入导出）。

> **MVP 完成定义**：一个陌生用户能在 5 分钟内注册、在默认分类里新建一条模板、填写、复制、并在第 4 列看到版本；刷新后数据仍在；换一个账号看不到这些数据。

---

## 2. 信息架构与路由

### 2.1 站点结构

```
Prompt++
├─ 公共区
│  ├─ /                 落地页（价值主张 + 登录/注册入口，MVP 可极简）
│  ├─ /login            登录
│  └─ /register         注册
├─ 应用区（需登录）
│  ├─ /w/[workspaceSlug]                工作台（四栏，核心页面）
│  ├─ /w/[workspaceSlug]/settings       工作区设置（名称；成员管理 M3 后）
│  ├─ /settings/profile                 个人资料（昵称、密码）
│  └─ /settings/appearance              外观（主题、字号）
├─ 预留（非 MVP）
│  ├─ /share/[token]                    只读分享
│  └─ /invite/[token]                   成员邀请
└─ API
   ├─ /api/auth/[...nextauth]           Auth.js
   ├─ /api/health                       健康检查
   └─ /api/v1/*                         REST 业务接口
```

### 2.2 路由清单

| 路径 | 页面/职责 | 认证 | 关键说明 |
| --- | --- | --- | --- |
| `/` | 落地页 | 否 | 未登录展示价值主张；已登录 302 到上次工作台 |
| `/login` | 登录 | 否 | 邮箱 + 密码；失败限流提示；已登录直接跳转 |
| `/register` | 注册 | 否 | 创建 User + 个人 Workspace + 默认分类（「我的模板」「写作」「工作」）|
| `/w/[workspaceSlug]` | 工作台 | 是 | 四栏布局；选中态走 query：`?c=&p=&v=` |
| `/w/[workspaceSlug]/settings` | 工作区设置 | 是（owner） | MVP 仅改名、查看 slug；成员列表只读占位 |
| `/settings/profile` | 个人资料 | 是 | 昵称、修改密码、退出登录 |
| `/settings/appearance` | 外观 | 是 | 浅色/深色/跟随系统；正文 13/14/16px |
| `/api/health` | 健康检查 | 否 | 返回 app 与 Mongo 状态，供 Docker healthcheck |
| `/api/v1/*` | 业务 API | 是 | 统一错误包络，详见 §5 |

### 2.3 工作台的 URL 状态

工作台是单页四栏，选中状态写入 query，保证刷新/分享当前上下文（同一账号内）：

```
/w/acme?c=6650f1c2a1b2c3d4e5f60111&p=6650f1c2a1b2c3d4e5f60222&v=6650f1c2a1b2c3d4e5f60333
```

| 参数 | 含义 | 缺省行为 |
| --- | --- | --- |
| `c` | 当前分类 id | 取 localStorage 上次选择；否则第一个分类 |
| `p` | 当前模板 id | 取该分类下最近更新的模板；否则空态 |
| `v` | 预览的版本 id；缺省表示 `latest`（当前模板） | 无 = latest；Esc 或「返回 latest」清除 |

- 切换分类/模板用 `router.replace`（不污染浏览器历史），仅在打开版本预览时 `push`。
- 深链无效（id 不存在或不属于当前 workspace）时，回退到缺省选择并提示「内容不存在或已删除」。

### 2.4 分类管理的位置

分类的增删改**不单独设页面**，全部在第 1 列内完成：

- 顶部「＋ 新建分类」；
- 节点 hover/选中后出现 `⋯` 菜单：重命名、新建子分类、排序（上移/下移）、删除；
- 删除时若分类下有模板：默认要求选择「移动到上级/其他分类」或「一并归档」，不做级联硬删除。

---

## 3. 四栏工作台交互规格

### 3.1 线框

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ 顶栏 48px：Prompt++ · 工作区切换 · 搜索 ⌘K · 主题 · 头像                      │
├──────────────┬────────────────┬──────────────────────────────┬───────────────┤
│ 分类 240px   │ 模板 320px     │ 详情 / 编辑器 min 520px      │ 版本 340px    │
│ 列头 44px    │ 列头 44px      │ 列头 44px（标题 + 编辑开关） │ 列头 44px     │
│              │                │                              │               │
│ ▸ 我的模板   │ 周报生成       │ 你是资深……                  │ latest 当前   │
│   ▸ 写作     │ 商品文案       │ 请为 {{product}} 写……        │ V12 · 今天    │
│   ▸ 工作     │ 邮件润色       │                              │ V11 · 昨天    │
│              │                │ [blank 输入]                 │ V10 · 12-15   │
│              │                │ [blank 输入]                 │               │
│ ＋新建分类   │ ＋新建模板     │                              │               │
│              │                │            (仅复制) (存档并复制) │              │
└──────────────┴────────────────┴──────────────────────────────┴───────────────┘
```

### 3.2 栅格与尺寸（可执行数值）

| 项目 | 规格 |
| --- | --- |
| 视口 | `height: 100dvh`；页面本身不滚动，四列各自滚动 |
| 顶栏 | 高 `48px`，底部 1px 分隔线 `#DAD5CA` |
| 列头 | 高 `44px`，四列严格同一高度；列头下方 1px 分隔线 |
| 第 1 列 | `240px`（可接受区间 216–280；MVP 固定，M4 再加拖拽） |
| 第 2 列 | `320px`（区间 296–360） |
| 第 3 列 | `minmax(520px, 1fr)`，占据剩余宽度 |
| 第 4 列 | `340px`（区间 320–380） |
| 列间分隔 | `1px` 实线 `#DAD5CA`，通高；无阴影、无间隙 |
| 列内边距 | 上下 `24px`；列头左右 `20px`；列表区左右 `8px` + 行内 `12px`（文字左缘统一 20px）；第 3 列正文左右 `32px` |
| 首行内容起点 | `48 + 44 + 24 = 116px`（四列内容顶边严格对齐） |
| 列表项 | 高 `44px`，项间距 `4px`（44 + 4 = 48，落在 4px 基线） |
| 分组/小标题 | 高 `32px`，字 13px/20 |
| 主按钮（操作条） | 高 `40px`，左右 padding `20px`，全圆角 |
| 次按钮（操作条） | 高 `40px`（与主按钮同高），左右 padding `16px`，`2px` 圆角、1px 线框 |
| 其他按钮/输入 | 空状态线框按钮高 `32px`；表单输入高 `36px` |
| 正文行高 | 24px（= 6 个 4px 基线） |
| 滚动 | `overscroll-behavior: contain`；滚动条 8px，默认半透明，hover 加深 |

CSS Grid 骨架：

```css
.workbench {
  display: grid;
  grid-template-columns: 240px 320px minmax(520px, 1fr) 340px;
  grid-template-rows: 48px minmax(0, 1fr);
  height: 100dvh;
  background: var(--paper-050);
}
.topbar { grid-column: 1 / -1; }
.column { min-width: 0; overflow-y: auto; border-left: 1px solid var(--line); }
```

### 3.3 各列职责

| 列 | 职责 | 输入 | 输出/副作用 | 数据来源 |
| --- | --- | --- | --- | --- |
| 1 分类目录 | 树形分类、计数、分类 CRUD、拖拽/菜单排序 | 点击、右键菜单、新建 | 切换 `c`、写入分类 | `GET /categories`（含 `templateCount`） |
| 2 模板列表 | 当前分类下的模板、搜索、排序、新建/复制/归档 | 搜索词、排序、点击 | 切换 `p`；新建后选中 | `GET /prompts?categoryId=` |
| 3 详情/编辑器 | 模板正文、空位填写、编辑模式、自动保存、「存档并复制」「仅复制」 | 文本输入、空位值、开关 | 自动保存模板；复制 + 建档 / 纯复制 | `GET /prompts/:id` + 本地草稿 |
| 4 版本存档 | 常驻 `latest` 行（当前模板）+ 复制产生的快照列表、预览、删除、复制次数 | 点击 latest/版本、菜单 | 切换第 3 列预览态；删除版本 | `GET /prompts/:id/versions` |

**第 2 列的列表范围**：默认展示「当前分类 + 其子分类」的模板（最多 3 层）；列头提供切换「仅当前分类」。搜索为该 workspace 全量搜索（标题 + 描述），结果按分类分组显示。

**第 2 列排序**：默认 `updatedAt desc`；可选「最近复制」「标题 A→Z」「手动排序（sortOrder，M3 后）」。

### 3.4 编辑模式（模板锁）

#### 3.4.1 开关规格

- 位置：第 3 列列头最右；文案「编辑模式」；`role="switch"`，`aria-checked`。
- 尺寸：轨道 `36×20px`，滑块 `16px`，圆角全圆；关闭态轨道 `#E3DFD6`，开启态 `#4F5D62`。
- 默认 **关闭**（安全默认）。切换即时生效，无需确认；关闭时若模板有未保存改动，先 flush 保存。
- 无编辑权限（viewer，或模板状态为 `archived`）时开关 disabled，并 tooltip「只读模板，无法修改固定指令」。

#### 3.4.2 两种模式下各区域的可用性

| 区域 | 编辑模式 OFF（填写态） | 编辑模式 ON（模板态） |
| --- | --- | --- |
| 固定文本（hard prompt） | 只读 | 可编辑 |
| 空位值（blank value） | 可编辑 | 可编辑 |
| 空位元数据（key/label/hint/必填/输入类型） | 只读 | 可编辑（点击 token 打开浮层） |
| 模板标题/描述 | 可编辑（失焦保存） | 可编辑 |
| 新建/删除空位 | 不可 | 可（源码中增删 `{{key}}`） |
| 「存档并复制」 | 可用（直接编译 + 建档） | 可用（先 flush 保存，再编译 + 建档） |
| 「仅复制」 | 可用（只写剪贴板，不建档） | 可用（按当前编辑器草稿编译、不保存、不建档） |
| 查看历史版本（预览） | 可用（第 3 列切换为只读快照） | 可用（dirty 先 flush，再进入预览） |

#### 3.4.3 状态机

```mermaid
stateDiagram-v2
  state "填写态 FILL" as FILL
  state "编辑态 EDIT" as EDIT
  state "保存中 SAVING" as SAVING
  state "冲突态 CONFLICT" as CONFLICT
  state "预览态 PREVIEW" as PREVIEW

  [*] --> FILL
  FILL --> EDIT: 打开开关（canEdit=true）
  EDIT --> FILL: 关闭开关（无改动或 flush 成功）
  EDIT --> SAVING: 输入停顿 600ms / ⌘S
  SAVING --> EDIT: 200 已保存（rev+1）
  SAVING --> EDIT: 网络失败（保留 dirty，指数退避重试 3 次）
  SAVING --> CONFLICT: 409 版本冲突
  EDIT --> CONFLICT: 409 版本冲突
  CONFLICT --> EDIT: 载入最新（丢弃本地）
  CONFLICT --> EDIT: 另存为副本（POST duplicate）
  CONFLICT --> FILL: 放弃本地改动并返回填写态
  FILL --> PREVIEW: 点击版本行
  EDIT --> PREVIEW: 点击版本行（dirty 先 flush）
  PREVIEW --> FILL: 返回 latest / Esc（进入前为填写态）
  PREVIEW --> EDIT: 返回 latest（进入前为编辑态）
```

| 迁移 | 守卫/条件 | 副作用 |
| --- | --- | --- |
| FILL → EDIT | 有编辑权限；模板 `status=active` | 将 `rawTemplate` 载入源码编辑器；保留已填空位值 |
| EDIT → FILL | 无 dirty 或 flush 成功 | 丢弃未保存的模板改动需二次确认；空位值保留 |
| EDIT → SAVING | 600ms 防抖、失焦、⌘S、关闭开关、复制前 | PATCH 只提交变更字段 + `rev` |
| SAVING → EDIT | 200 | 更新本地 `rev`，显示「已保存 14:32」 |
| SAVING/EDIT → CONFLICT | 409 | 顶部黄色横幅，提供「载入最新」「另存副本」「查看差异」 |
| FILL/EDIT → PREVIEW | 点击第 4 列版本行；编辑态 dirty 先 flush 成功 | 第 3 列切为只读快照，写入 `v`，模式开关禁用 |
| PREVIEW → FILL/EDIT | 点击 `latest`、Esc、切换模板/分类 | 清除 `v`，恢复进入前模式；不写任何数据 |

#### 3.4.4 编辑态界面细节

- 源码编辑器使用 CodeMirror 6，纯文本模式（无 Markdown 语法高亮），仅高亮 `{{key}}` token；
- token 显示为浅底 chip（`background: #E9EEEE`，1px `#C4BEB1`），点击弹出浮层编辑 label/hint/必填/输入类型；
- 源码区下方有可折叠「空位清单」条（高 40px 折叠 / 自适应展开），列出每个 blank 的 key、label、必填状态与错误；
- 输入法组合期（`compositionstart`→`compositionend`）不解析 token、不触发保存，避免中文输入被打断；
- 源码区等宽字体 13px/20，最大宽度 72ch，左右留白 24px。

#### 3.4.5 版本预览（第 3 列临时替换）

- **触发**：点击第 4 列任一快照行；第 3 列**整列临时切换**为该版本快照，不使用弹窗或抽屉。
- **只读**：正文复用填写态渲染（`FillDocument` 的 `readOnly` 变体），空位显示快照中保存的 `values`，不可编辑；编辑模式开关禁用。
- **标识**：第 3 列顶部出现 32px 预览横幅「正在查看 V11 快照 · 2026-12-18 14:02」，右侧「返回 latest」；标题后显示 `V11` 版本 chip。
- **返回**：点击 `latest` 行、横幅按钮、Esc、切换模板/分类，都会清除 `v` 并恢复进入前的模式；当前模板及其 `rev` 从未被修改。
- **复制**：预览态不显示「存档并复制」与「仅复制」；提供次级文字按钮「复制此快照文本」——只写剪贴板，不存档、不新增版本、不写 `CopyEvent`。
- **进入前有未保存改动**：先 flush PATCH；保存失败则拒绝进入预览并提示重试，避免看到与预期不符的内容。
- **失效**：版本已删除或不属于该模板时，清除 `v`、返回 latest，并提示「该版本已删除」。

### 3.5 「存档并复制」与「仅复制」

第 3 列底部操作条常驻两个按钮，右对齐、垂直居中、间距 12px：

```
                                    [ 仅复制 ]  [ 存档并复制 ]
```

#### 3.5.1 按钮定义

**主按钮「存档并复制」**

- **形态**：胶囊形 pill 按钮，`border-radius: 999px`（即需求中的「50% 圆角」的落地写法；不是 `border-radius: 50%` 的椭圆，而是**全圆角胶囊**）。
- **位置**：第 3 列底部操作条内，最右；操作条高 `72px`，`position: sticky; bottom: 0`，背景与纸色一致，上边 1px 线；按钮距右 `24px`、垂直居中。
- **尺寸**：高 `40px`，padding `0 20px`，最小宽 `132px`，字 14px/500。
- **色彩**：默认底 `#2A2823`、字 `#FBFAF7`；hover `#3A3831`；active 缩放 0.98；disabled 底 `#E3DFD6`、字 `#8A857B`。
- **语义**：若编辑态有未保存改动，先 PATCH 保存模板；随后在用户手势内写剪贴板；再 `POST /copies` 建档（新版本或去重计数）。三步任一失败都不回滚已完成的步骤。
- **文案状态**：`存档并复制` → `复制中…` → `已复制`（1.6s 后复原）/ `复制失败` / `存档待同步`。
- **快捷键**：`⌘/Ctrl + Enter`。

**次按钮「仅复制」**

- **形态**：线框按钮，`border-radius: 2px`，`1px solid #C4BEB1`，透明底。
- **位置**：主按钮左侧 `12px`；同一操作条内，垂直居中。
- **尺寸**：高 `40px`，padding `0 16px`，最小宽 `96px`，字 14px/500。
- **色彩**：字 `#2A2823`；hover 底 `#F0EDE6`、边线 `#A8A296`；active 缩放 0.98；disabled 字 `#8A857B`、边线 `#DAD5CA`。
- **语义**：只做「编译当前内容 → 写剪贴板」。**不 PATCH、不 POST、不建档、不计数、不写 outbox**；编辑态的改动保持原样（自动保存计时器不受影响，该存还是会存）。
- **文案状态**：`仅复制` → `已复制`（1.6s 后复原）/ `复制失败`。
- **快捷键**：`⌘/Ctrl + Shift + Enter`。
- **为空位校验**：与主按钮同一套规则——必填缺失则中止并聚焦第一个空位，不复制半成品。

> 为什么不是一个按钮加一个下拉：两者语义截然不同（一个产生档案、一个不产生），藏在菜单里会让用户误建档或误丢档；并排展示、主次分明，代价只是 108px 的宽度。

#### 3.5.2 完整时序

**「存档并复制」（主流程）**

```mermaid
sequenceDiagram
  autonumber
  actor U as 用户
  participant UI as 工作台（Client）
  participant CB as 剪贴板
  participant API as Route Handler
  participant DB as MongoDB

  U->>UI: 点击「存档并复制」（用户手势内）
  UI->>UI: 校验必填空位；缺失则聚焦第一个并中止
  opt 编辑态且有未保存改动
    UI->>API: PATCH /prompts/:id {rev, ...changes}
    API-->>UI: 200 {rev+1}
  end
  UI->>UI: 本地编译 compiledText（与服务端同一算法）
  UI->>CB: navigator.clipboard.writeText(compiledText)
  alt 复制成功
    CB-->>UI: resolved
    UI->>UI: 按钮「已复制」+ toast
  else 权限拒绝 / 非安全上下文
    CB-->>UI: rejected / 不可用
    UI->>UI: 打开兜底弹层（只读 textarea 已全选 + 「按 ⌘C 复制」）
  end
  UI->>API: POST /prompts/:id/copies {rev, values, clientContentHash}
  API->>DB: 校验成员身份 + 读取模板
  API->>API: 服务端重算 compiledText 与 hash（以服务端为准）
  alt rev 已过期
    API-->>UI: 409 REV_CONFLICT
    UI->>UI: 横幅：载入最新 / 另存副本
  else rev 有效
    alt hash 与最新版本相同
      API->>DB: 仅插入 CopyEvent（不新增版本）
      API-->>UI: 200 {deduped:true, copyCount}
    else 内容有变化
      API->>DB: $inc versionCounter + 插入 PromptVersion（不可变）
      API-->>UI: 201 {versionNo, versionId}
    end
  end
  UI->>UI: 第 4 列前插新版本并高亮 2s；更新复制次数
```

**「仅复制」（旁路，全程本地）**

1. 校验必填空位（同主按钮；缺失则聚焦并中止）；
2. 按**当前内存中的模板与空位值**编译（编辑态取编辑器草稿，不要求先保存）；
3. `navigator.clipboard.writeText(compiledText)`；
4. 成功 → 按钮「已复制 1.6s」+ toast「已复制（本次未建档）」；失败 → 同一兜底弹层（只读 textarea 全选）；
5. 结束。没有 `PATCH`、没有 `POST /copies`、没有 outbox、第 4 列与复制次数均不变。

关键顺序原则：**先复制，后存档**。剪贴板写入必须发生在用户手势的调用栈内，不能等网络请求返回后再写（Safari 会拒绝）；存档失败不影响用户已经拿到的文本。若当前处于编辑模式且有未保存改动，「存档并复制」必须先 flush PATCH，保存失败就中止本次复制并提示重试，避免复制的文本与模板不一致；「仅复制」则跳过这一步，复制的是眼前草稿。

#### 3.5.3 版本号与存档规则

| 规则 | 定义 |
| --- | --- |
| 版本号 | `versionNo` 为**每模板独立**的单调整数，从 1 开始，仅在「存档并复制」且内容有变化时由 `$inc` 原子分配（插入失败可能留下空洞，见下行） |
| 展示 | `latest`（当前模板，无编号）+ `V{versionNo}` + 相对时间（今天/昨天/日期），hover 显示绝对时间 |
| `latest` 行 | 第 4 列首行常驻，代表当前模板（含尚未存档的编辑），不等同于任何快照；点击它退出预览并回到当前内容，不占用 `versionNo` |
| 内容哈希 | `sha256(normalize(compiledText))`；`normalize` 仅做 CRLF→LF 与首尾 trim，不做 Unicode 归一化（避免改变全角字符） |
| 去重 | 与**最新未删除版本**的 `contentHash` 相同 → 不新增版本，仅 `CopyEvent++`，toast 提示「与 V12 内容相同，已记录一次使用」 |
| 快照内容 | 模板 Block 快照 + 当次空位值 + 编译后全文 + 哈希 + 字符数 + 操作者 |
| 不可变 | 版本创建后无更新接口；系统**不提供「恢复为模板」**——预览只读渲染，绝不回写模板，也不修改旧版本 |
| 预览 | 点击版本行仅切换第 3 列显示（见 §3.4.5），不产生任何写请求 |
| 仅复制 | 只写剪贴板；不 PATCH、不 `POST /copies`、不建档、不计数、不写 outbox；失败时也不产生任何服务端请求 |
| 两按钮关系 | 「存档并复制」在剪贴板失败时仍继续建档（兜底弹层 + 用户手动复制）；「仅复制」失败则本次操作结束，无档案 |
| 编号空洞 | 极端情况下（分配后插入失败）允许版本号出现空洞，UI 按 `versionNo` 展示，不承诺连续 |
| 保留策略 | 每模板软上限 200 版、硬上限 500 版；超出时提示用户删除旧版，不自动清理 |

#### 3.5.4 失败分支与兜底

| 场景 | 检测方式 | 处理 | 用户可见 |
| --- | --- | --- | --- |
| 必填空位未填 | 客户端编译返回 `missing[]` | 中止复制，聚焦第一个空位 | 空位红框 + 「还有 2 个必填项」 |
| 非安全上下文（HTTP 局域网） | `!window.isSecureContext` | 跳过 Clipboard API，直接走兜底弹层 | 「当前页面非 HTTPS，请手动复制」 |
| 剪贴板权限拒绝 | `NotAllowedError` / `SecurityError` | 兜底弹层，全选文本 | 「浏览器拒绝了自动复制」+ 手动步骤 |
| 网络失败/超时（8s） | fetch reject / AbortController | 文本已复制；写本地 outbox，下次进入页面重试 | 「已复制，存档待同步」 |
| 409 版本冲突 | 响应码 409 | 不覆盖服务端；横幅三选一 | 「模板已在其他标签页更新」 |
| 401 会话过期 | 响应码 401 | 打开登录弹层，保留本地草稿 | 「登录已过期，草稿已保存」 |
| 413 超出长度 | 响应码 413 | 阻止复制前即在前端提示 | 「提示词超过 32,768 字符」 |
| 429 限流 | 响应码 429 + `Retry-After` | 禁用按钮并按秒倒计时 | 「操作过于频繁，12s 后重试」 |

### 3.6 空状态、加载态、错误态

| 列 | 空状态文案 | 加载态 | 错误态 |
| --- | --- | --- | --- |
| 1 分类 | 「还没有分类。新建第一个分类，把提示词收进来。」+ 主按钮 | 6 行 32px 骨架，1200ms 呼吸 | 行内面板：「分类加载失败」+ 重试 |
| 2 模板 | 「这个分类还是空的。」+「新建模板」+「从其他分类移动」 | 8 行 44px 骨架 | 列内错误面板，保留已缓存列表 |
| 3 编辑器 | 「从左侧选一个提示词，或新建一个模板。」（无选中） | 标题条 20px + 6 行正文骨架；编辑器懒加载时显示 120ms 渐显 | 全列错误面板 + 「复制错误详情」 |
| 4 版本 | 首行 `latest` 常驻；无快照时其下显示「复制后会在这里留下第一条快照。」 | 1 行 56px（latest）+ 4 行 72px 骨架 | 列内错误面板 + 重试 |

- 加载骨架仅用透明度呼吸（`0.5 → 0.8`），不用流光扫光；`prefers-reduced-motion` 时静止。
- 断网时顶栏下方出现 32px 横幅「网络断开，草稿已保存在本地」，恢复后自动重试 outbox。

### 3.7 键盘与可达性

| 快捷键 | 行为 |
| --- | --- |
| `⌘/Ctrl + K` | 聚焦第 2 列搜索框 |
| `⌘/Ctrl + E` | 切换编辑模式（无权限时无响应） |
| `⌘/Ctrl + S` | 立即保存模板（编辑态） |
| `⌘/Ctrl + Enter` | 存档并复制 |
| `⌘/Ctrl + Shift + Enter` | 仅复制 |
| `Esc` | 关闭浮层/弹窗/版本预览 |
| `↑ / ↓` | 在第 2 列列表内移动焦点（roving tabindex） |

- 焦点环：`outline: 2px solid rgba(92,107,112,.45); outline-offset: 2px`，深色模式用 accent 亮色。
- 复制结果通过 `aria-live="polite"` 区域播报；按钮 `aria-label` 随状态更新。
- 所有图标按钮必须有文字 tooltip；对比度正文 ≥ 4.5:1，辅助文字 ≥ 3:1。

### 3.8 多标签页与并发

- 模板写入一律带 `rev`；服务端 `findOneAndUpdate({_id, rev}, ...)`，失败即 409。
- 冲突时不自动合并模板文本（合并文本风险高）：提供「载入最新（丢弃本地）」「另存为副本（保留本地）」两条明确路径。
- 空位填写值保存在本地草稿（`localStorage` key：`pp:draft:{promptId}:{userId}`），不参与模板冲突；复制时以当前值为准。
- MVP 不引入 `BroadcastChannel` 实时同步；多标签页以冲突横幅兜底，M4 再评估。

---

## 4. 数据模型（Mongoose Schema 草案）

### 4.1 关系概览

```mermaid
erDiagram
  USER ||--o{ MEMBERSHIP : joins
  WORKSPACE ||--o{ MEMBERSHIP : has
  WORKSPACE ||--o{ CATEGORY : owns
  CATEGORY ||--o{ PROMPTTEMPLATE : groups
  PROMPTTEMPLATE ||--o{ PROMPTVERSION : archives
  PROMPTTEMPLATE ||--o{ COPYEVENT : logs
  USER ||--o{ COPYEVENT : performs
  PROMPTTEMPLATE ||--o| PROMPTDRAFT : "draft per user"
```

### 4.2 通用约定

- 集合名小写复数：`users`、`workspaces`、`memberships`、`categories`、`prompttemplates`、`promptversions`、`copyevents`、`promptdrafts`。
- 主键 `_id: ObjectId`；API 序列化时统一转为字符串 `id`，不暴露 `__v`。
- 所有文档 `timestamps: true`（`createdAt` / `updatedAt`）。
- 多租户文档**必须**含 `workspaceId`，且所有查询默认带该条件。
- 审计字段：`createdBy`、`updatedBy`（User id）；软删除 `deletedAt`（null 表示未删除）。
- `versionKey: false`，并发控制使用业务字段 `rev`（见 4.5）。
- 生产环境 `autoIndex: false`，索引由 `npm run db:indexes` 显式创建。

### 4.3 Schema 明细

#### 4.3.1 User

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `email` | String | required, unique, lowercase, trim | 登录名 |
| `passwordHash` | String | required, select:false | bcrypt cost 12（备选 argon2id） |
| `name` | String | required, 1–40 | 显示名 |
| `avatarColor` | String | enum 6 色 | 无头像时的首字母底色（低饱和） |
| `locale` | String | default `zh-CN` | 为 i18n 预留 |
| `theme` | String | enum `light / dark / system`, default `system` | 外观偏好 |
| `bodySize` | Number | enum 13/14/16, default 14 | 正文字号偏好 |
| `status` | String | enum `active / disabled`, default `active` | 封禁用 |
| `lastLoginAt` | Date |  |  |

#### 4.3.2 Workspace（租户）

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `name` | String | required, 1–60 | 工作区名 |
| `slug` | String | required, unique, `^[a-z0-9-]{3,32}$` | URL 用；注册时由昵称+随机串生成 |
| `ownerId` | ObjectId → User | required | 创建者 |
| `plan` | String | enum `free / pro`, default `free` | MVP 只用 free |
| `isPersonal` | Boolean | default true | 个人空间；团队空间为 false |
| `settings.defaultCategoryId` | ObjectId → Category | nullable | 新模板默认落点 |
| `archivedAt` | Date | nullable | 归档 |

#### 4.3.3 Membership

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `workspaceId` | ObjectId | required |  |
| `userId` | ObjectId | required |  |
| `role` | String | enum `owner / editor / viewer` | MVP 每人仅 owner |
| `invitedBy` | ObjectId | nullable |  |
| `joinedAt` | Date | default now |  |

唯一索引 `{userId:1, workspaceId:1}`。

#### 4.3.4 Category

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `workspaceId` | ObjectId | required |  |
| `parentId` | ObjectId | nullable, default null | 根分类为 null |
| `name` | String | required, 1–40 | 同级重名拒绝 |
| `path` | String | required | 物化路径，如 `root/写作/公众号`，用于子树查询 |
| `depth` | Number | 0–2 | 最多 3 层 |
| `sortOrder` | Number | default 0 | 同级排序，步长 100 |
| `templateCount` | Number | default 0 | 冗余计数，模板增删/移动时 `$inc` |
| `createdBy` / `updatedBy` | ObjectId |  |  |
| `deletedAt` | Date | nullable | 软删除；删除前必须处理子分类与模板 |

> 分类移动/删除的连带维护：移动时批量更新子树的 `path/depth`，并对原分类与新分类各自 `$inc templateCount`；删除时按 `strategy` 将模板迁移或归档，再软删除分类。这些步骤放在同一服务函数中，失败按顺序补偿；这是分类模块最主要的一致性风险点。

#### 4.3.5 PromptTemplate

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `workspaceId` | ObjectId | required |  |
| `categoryId` | ObjectId | required | 必须属于同一 workspace |
| `title` | String | required, 1–80 |  |
| `description` | String | 0–280 | 列表副标题 |
| `blocks` | Block[] | ≤200 个，其中 blank ≤50 | **规范数据源**，有序 |
| `rawTemplate` | String | ≤32,768 字符 | 由 blocks 生成的文本镜像；编辑模式以此为准 |
| `tags` | String[] | ≤8，每个 ≤16 字 |  |
| `status` | String | enum `draft / active / archived`, default `active` |  |
| `rev` | Number | default 1 | 乐观锁版本 |
| `versionCounter` | Number | default 0 | 版本号分配器，只增 |
| `lastVersionNo` | Number | default 0 | 最新版本号（无版本为 0） |
| `copyCount` | Number | default 0 | 累计复制次数 |
| `lastCopiedAt` | Date | nullable |  |
| `createdBy` / `updatedBy` | ObjectId |  |  |
| `deletedAt` | Date | nullable | 软删除，版本保留 |

**Block 结构**（嵌入式，不单独建集合）：

```ts
type Block =
  | {
      id: string;            // nanoid(12)
      type: 'text';
      text: string;          // 原文，保留换行与空格
    }
  | {
      id: string;
      type: 'blank';
      key: string;           // ^[a-zA-Z][a-zA-Z0-9_-]{1,23}$，模板内可重复引用
      label: string;         // 显示名，1–24 字，如「产品名称」
      hint?: string;         // 占位提示，≤80 字
      input: 'short' | 'long' | 'select';
      options?: string[];    // input=select 时，≤20 项
      required: boolean;     // 默认 true
      maxLength?: number;    // short 默认 200，long 默认 4000
      defaultValue?: string;
    };
```

设计取舍：Block 内嵌而非独立集合。理由：模板与空位永远一起读取，数量上限 50，内嵌可单文档原子更新；独立集合会引入 join 与排序一致性问题。备选：若未来需要跨模板统计「哪些空位最常被填」，再派生 `BlankUsage` 事件表。

#### 4.3.6 PromptVersion（不可变）

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `workspaceId` | ObjectId | required | 便于隔离查询 |
| `templateId` | ObjectId | required |  |
| `versionNo` | Number | required | 每模板唯一 |
| `blocks` | Block[] | required | 当次模板快照（深拷贝） |
| `values` | Map<String,String> |  | 当次空位填写值 |
| `compiledText` | String | required, ≤65,536 | 编译后全文 |
| `contentHash` | String | required, 64 hex | sha256 |
| `charCount` | Number | required | 字符数 |
| `source` | String | enum `copy`（MVP 唯一值） | 预留 `import`；不存在 restore 操作 |
| `createdBy` | ObjectId | required |  |
| `createdAt` | Date |  | 只用 createdAt，无 updatedAt 语义 |

不可变实现：模型层不提供 update/delete 路径；仅 `PromptVersion.create()`；字段设 `immutable: true`；管理脚本删除仅限硬上限清理。版本详情接口只读。

#### 4.3.7 CopyEvent（使用记录）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `workspaceId` / `templateId` / `userId` | ObjectId |  |
| `versionId` | ObjectId, nullable | 去重时为 null 或指向相同最新版本 |
| `deduped` | Boolean | 是否因内容相同未建版本 |
| `contentHash` | String | 便于统计 |
| `charCount` | Number |  |
| `createdAt` | Date | TTL 索引可选 180 天 |

用途：统计「用过多少次」、最近复制排序、去重审计。它不替代版本；**只由「存档并复制」写入**，「仅复制」不产生 `CopyEvent`（若 M4 想统计快速试用，可加快照式 `source:'quick'` 事件，但不参与去重与版本号）。

#### 4.3.8 PromptDraft（可选，M3 增强）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `workspaceId` / `templateId` / `userId` | ObjectId |  |
| `values` | Map<String,String> | 当前填写值 |
| `updatedAt` | Date |  |

唯一索引 `{templateId:1, userId:1}`。MVP 先用 localStorage；跨设备续填再落库。

### 4.4 索引清单

| 集合 | 索引 | 用途 |
| --- | --- | --- |
| `users` | `{email:1}` unique | 登录 |
| `workspaces` | `{slug:1}` unique | URL |
| `memberships` | `{userId:1, workspaceId:1}` unique；`{workspaceId:1, role:1}` | 权限校验、成员列表 |
| `categories` | `{workspaceId:1, parentId:1, sortOrder:1}`；`{workspaceId:1, path:1}`；unique `{workspaceId:1, parentId:1, name:1}` | 树查询、子树、同级重名 |
| `prompttemplates` | `{workspaceId:1, categoryId:1, updatedAt:-1}`；`{workspaceId:1, status:1, updatedAt:-1}`；`{workspaceId:1, title:1}` | 列表、搜索排序 |
| `prompttemplates`（全文） | text index `{title:'text', description:'text'}`，权重 title=3 | 搜索（M2 可先用 `$regex` 前缀） |
| `promptversions` | unique `{templateId:1, versionNo:1}`；`{templateId:1, createdAt:-1}`；`{templateId:1, contentHash:1}` | 列表、去重 |
| `copyevents` | `{templateId:1, createdAt:-1}`；`{workspaceId:1, userId:1, createdAt:-1}` | 使用统计 |
| `promptdrafts` | unique `{templateId:1, userId:1}` | 续填 |

> 分类的同名唯一索引使用 partial index（条件 `deletedAt: null`），否则软删除后无法重建同名分类；`promptversions` 的 `(templateId, versionNo)` 唯一索引不排除软删除版本，版本编号永不复用。

### 4.5 并发、不可变与版本策略

- **模板并发**：`rev` 从 1 开始；每次 PATCH 必须携带客户端 `rev`。服务端：

```ts
const updated = await PromptTemplate.findOneAndUpdate(
  { _id: id, workspaceId, deletedAt: null, rev: clientRev },
  { $set: patch, $inc: { rev: 1 }, $currentDate: { updatedAt: true } },
  { new: true }
);
if (!updated) throw new ApiError(409, 'REV_CONFLICT');
```

- **版本分配**：复制时先 `findOneAndUpdate({_id}, {$inc:{versionCounter:1}}, {new:true})` 取得 `n`，再 `PromptVersion.create({versionNo:n, ...})`。两步不在事务中（单节点 Mongo 无副本集），插入失败会留下编号空洞——可接受且在 UI 隐藏空洞感。
- **快照策略**：存全量快照，不存 diff。理由：预览无需重放，读取 O(1)，存储成本可忽略（平均 2–8 KB/版）。
- **预览语义**：`GET /versions/:versionId` 只读返回快照；前端在第 3 列临时渲染，不写模板、不增版本、不写 `CopyEvent`。系统**不提供恢复/回滚接口**（用户 2026-12-19 决策）。
- **删除语义**：模板软删除；版本默认不随模板删除，保留以便追溯（M4 可提供「彻底删除」）。单版本删除为软删除 `deletedAt`（列表过滤），硬上限清理走脚本。

### 4.6 限额

| 项 | 上限 | 超限行为 |
| --- | --- | --- |
| 模板标题 | 80 字符 | 前端截断提示 |
| 模板描述 | 280 字符 | 同上 |
| `rawTemplate` | 32,768 字符 | 拒绝保存 413 |
| `compiledText` | 65,536 字符 | 拒绝复制 413 |
| 空位数量 | 50 | 拒绝新增 token |
| Block 数量 | 200 | 拒绝保存 |
| 分类层级 | 3 层（depth 0–2） | 禁用「新建子分类」 |
| 同级分类名 | 40 字符 | 唯一性校验 |
| 标签 | 8 个，每个 16 字 |  | 
| 每模板版本 | 软 200 / 硬 500 | 提示清理 |
| 列表分页 | 默认 20，最大 100 |  |

---

## 5. API 设计（REST Route Handlers）

### 5.1 通用约定

- 前缀 `/api/v1`；`Content-Type: application/json; charset=utf-8`；字段 camelCase。
- 认证：Auth.js 会话 Cookie（`httpOnly`、`secure`、`sameSite=lax`）；除 `/api/health` 与 `/api/auth/*` 外全部需登录。
- 租户：路径或响应中不暴露其他 workspace；所有写操作从会话 + 路径/参数解析 `workspaceId`，服务端再校验 `Membership`。
- 并发：所有 `PATCH` 必须带 `rev`；缺失返回 `400 REV_REQUIRED`。
- 分页：`?limit=20&cursor=<base64(updatedAt|_id)>`；响应 `{ items, nextCursor }`。
- 错误包络：

```json
{ "error": { "code": "REV_CONFLICT", "message": "模板已在其他位置更新", "fields": { "title": "不能为空" } } }
```

- 状态码：200/201 正常；400 校验；401 未登录；403 无权限；404 不存在**或跨租户**（不泄露存在性）；409 冲突；413 超限；429 限流。
- 限流（单实例内存令牌桶，M4 可换 Redis）：登录 10 次/10 分钟/IP+邮箱；写接口 60 次/分钟/用户；复制 20 次/分钟/用户。

### 5.2 端点清单

| 方法 | 路径 | 权限 | 入参（关键字段） | 出参（成功） |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/auth/register` | 公开 | `{email, password, name}` | `201 {user, workspace}` |
| GET | `/api/v1/me` | 登录 | — | `{user, workspaces, preferences}` |
| PATCH | `/api/v1/me` | 登录 | `{name?, theme?, bodySize?}` | `{user}` |
| POST | `/api/v1/me/password` | 登录 | `{currentPassword, newPassword}` | `204` |
| GET | `/api/v1/workspaces` | 登录 | — | `{items:[{id,name,slug,role}]}` |
| POST | `/api/v1/workspaces` | 登录 | `{name}` | `201 {workspace}` |
| GET | `/api/v1/workspaces/:id` | 成员 | — | `{workspace, role, memberCount}` |
| PATCH | `/api/v1/workspaces/:id` | owner | `{name?, settings?}` | `{workspace}` |
| GET | `/api/v1/categories` | 成员 | query: `workspaceId` | `{tree:[{id,name,parentId,depth,sortOrder,templateCount,children}]}` |
| POST | `/api/v1/categories` | editor+ | `{workspaceId, parentId?, name, sortOrder?}` | `201 {category}` |
| PATCH | `/api/v1/categories/:id` | editor+ | `{name?, parentId?, sortOrder?}` | `{category}` |
| DELETE | `/api/v1/categories/:id` | editor+ | query: `strategy=reparent` 或 `archive` | `{movedTemplates, deletedId}` |
| GET | `/api/v1/prompts` | 成员 | query: `workspaceId, categoryId?, q?, includeChildren?, sort?, cursor?, limit?` | `{items, nextCursor}` |
| POST | `/api/v1/prompts` | editor+ | `{workspaceId, categoryId, title, description?, rawTemplate, blocks?}` | `201 {prompt}` |
| GET | `/api/v1/prompts/:id` | 成员 | — | `{prompt}`（含 blocks + rawTemplate） |
| PATCH | `/api/v1/prompts/:id` | editor+ | `{rev, title?, description?, rawTemplate?, blocks?, categoryId?, status?}` | `{prompt}`（rev+1） |
| DELETE | `/api/v1/prompts/:id` | editor+ | — | `204` |
| POST | `/api/v1/prompts/:id/duplicate` | editor+ | `{title?}` | `201 {prompt}` |
| POST | `/api/v1/prompts/:id/compile` | 成员 | `{values}` | `{compiledText, missing, charCount, warnings}` |
| POST | `/api/v1/prompts/:id/copies` | 成员 | `{rev, values, clientContentHash?, source?}` | `201 {deduped:false, copyCount, version, copyId}` / `200 {deduped:true, ...}` |
| GET | `/api/v1/prompts/:id/versions` | 成员 | query: `cursor?, limit?` | `{items:[{id,versionNo,createdAt,charCount,createdBy}], nextCursor}` |
| GET | `/api/v1/prompts/:id/versions/:versionId` | 成员 | — | `{version}`（含 compiledText、values、blocks） |
| DELETE | `/api/v1/prompts/:id/versions/:versionId` | editor+ | — | `204` |
| GET | `/api/v1/prompts/:id/copies` | 成员 | query: `limit?` | `{items:[{id,versionNo?,createdAt,deduped}]}` |
| GET | `/api/health` | 公开 | — | `{status, db, version, uptime}` |

> 除标注 query 的接口外，入参均为 JSON body；出参只列关键字段，完整结构以 `lib/schemas` 的 zod schema 为准。

### 5.3 关键端点详述

#### POST `/api/v1/prompts/:id/copies`（存档并复制专用）

请求：

```json
{
  "rev": 7,
  "values": { "product": "Notion", "audience": "独立开发者" },
  "clientContentHash": "9f2c…",
  "source": "workbench"
}
```

- `values` 只允许模板中存在的 key；服务端忽略未知 key。
- 服务端**重新编译**，不信任 `clientContentHash`（仅用于诊断不一致）。
- 只有主按钮「存档并复制」调用本端点；「仅复制」全程不触网，因此不存在「未建档的复制」被服务端记录的情况。

响应 201（新建版本）：

```json
{
  "deduped": false,
  "copyCount": 13,
  "version": { "id": "6650…", "versionNo": 12, "createdAt": "2026-12-19T08:41:00.000Z", "charCount": 812 }
}
```

响应 200（内容相同）：

```json
{ "deduped": true, "copyCount": 14, "version": { "id": "6650…", "versionNo": 12 } }
```

服务端逻辑：

1. `requireMember(workspaceId)`；模板存在且未删除；
2. 校验 `rev`：若 `rev > server.rev` 或模板已被修改且 `rev` 不匹配 → 409（复制前必须保存最新模板）；
3. 编译并计算 hash；
4. 若与 `lastVersion` 的 hash 相同 → 插入 `CopyEvent`，`$inc copyCount`，返回 200；
5. 否则分配 `versionNo`、插入 `PromptVersion`、更新 `lastVersionNo/copyCount/lastCopiedAt`，返回 201。

#### POST `/api/v1/prompts/:id/compile`

请求 `{ "values": {...} }`，响应：

```json
{
  "compiledText": "……",
  "missing": ["audience"],
  "charCount": 790,
  "warnings": [{ "code": "UNKNOWN_KEY", "key": "foo" }]
}
```

用于前端校验与服务端一致性对拍（测试用同一组 fixtures）。

> 版本只读：`GET /versions/:versionId` 取回快照供第 3 列预览；**没有**写回模板的 `restore` 端点。若用户想把旧内容变回当前模板，只能在编辑态手动改回并「存档并复制」（此时产生新版本，旧版本仍不变）。

### 5.4 权限矩阵

| 操作 | owner | editor | viewer（M3 后） |
| --- | --- | --- | --- |
| 查看分类/模板/版本 | ✅ | ✅ | ✅ |
| 填写并复制（产生版本） | ✅ | ✅ | ✅ |
| 仅复制（不建档） | ✅ | ✅ | ✅ |
| 新建/编辑/删除模板 | ✅ | ✅ | ❌ |
| 分类增删改 | ✅ | ✅ | ❌ |
| 删除版本 | ✅ | ✅ | ❌ |
| 工作区改名/成员管理 | ✅ | ❌ | ❌ |
| 预览历史版本（只读） | ✅ | ✅ | ✅ |

MVP 实际只有 owner（个人空间），但服务层从第一天就按矩阵实现，避免 M3 返工。

### 5.5 错误码

| code | HTTP | 含义 |
| --- | --- | --- |
| `UNAUTHENTICATED` | 401 | 未登录/会话过期 |
| `FORBIDDEN` | 403 | 已登录但无角色权限 |
| `NOT_FOUND` | 404 | 资源不存在或跨租户（统一返回） |
| `VALIDATION_FAILED` | 400 | zod 校验失败，`fields` 给出明细 |
| `REV_REQUIRED` | 400 | PATCH 未带 rev |
| `REV_CONFLICT` | 409 | 版本冲突 |
| `CATEGORY_NOT_EMPTY` | 409 | 删除分类但仍有内容且未指定策略 |
| `LIMIT_EXCEEDED` | 413 | 长度/数量超限 |
| `RATE_LIMITED` | 429 | 触发限流，带 `Retry-After` |
| `INTERNAL` | 500 | 兜底，日志含 traceId，不回传堆栈 |

---

## 6. 前端结构与组件树

### 6.1 技术选型

| 关注点 | 选择 | 理由 | 备选 |
| --- | --- | --- | --- |
| 框架 | Next.js 15 App Router + React 19 | 与需求一致；RSC 减少首屏请求 | Pages Router（不推荐） |
| 语言 | TypeScript `strict: true` | 数据模型复杂，类型是文档 | — |
| 样式 | Tailwind CSS v4 + CSS 变量 token | token 与工具类并存，便于侘寂风的细粒度控制 | CSS Modules（更纯粹但慢） |
| 无障碍原语 | Radix UI（Dialog/Popover/Switch/Toast/Tooltip） | 行为与 a11y 可靠，样式完全自控 | 自研（易漏键盘交互） |
| 表单 | react-hook-form + zod | 与 API 共用 schema | 手写（不一致风险） |
| 服务端状态 | TanStack Query v5 | 缓存、失效、乐观更新成熟 | SWR（功能够用但乐观更新弱） |
| UI 状态 | Zustand v5 | 选中态/草稿/模式切换轻量 | Context（重渲染多） |
| 编辑器 | CodeMirror 6 | token 装饰、IME、体积 ~120KB gz | TipTap（富文本，后期） / 原生 textarea（太弱） |
| 图标 | lucide-react，1.5px 描边，16/18px | 线性、克制 | 自绘 SVG |
| 日期 | date-fns + `zhCN` | 轻量、可控相对时间 | dayjs |
| 测试 | Vitest + RTL；Playwright | 编译/解析单测 + 复制闭环 e2e | Jest（慢） |

### 6.2 目录结构（App Router）

```
app/
├─ layout.tsx                    根布局：字体、主题脚本、Providers
├─ globals.css                   Tailwind + tokens + 基础排版
├─ (marketing)/page.tsx          落地页
├─ (auth)/login/page.tsx
├─ (auth)/register/page.tsx
├─ (app)/layout.tsx              会话守卫（server）
├─ (app)/w/[workspaceSlug]/page.tsx          工作台（RSC 取初始数据）
├─ (app)/w/[workspaceSlug]/settings/page.tsx
├─ (app)/settings/profile/page.tsx
├─ (app)/settings/appearance/page.tsx
├─ api/auth/[...nextauth]/route.ts
├─ api/health/route.ts
└─ api/v1/…                      按资源分目录的 route.ts

components/
├─ workbench/
│  ├─ workbench-shell.tsx        四列 Grid + 列头 + 滚动容器
│  ├─ top-bar.tsx
│  ├─ category-rail.tsx
│  ├─ category-tree.tsx
│  ├─ category-node.tsx
│  ├─ category-menu.tsx
│  ├─ template-list.tsx
│  ├─ template-row.tsx
│  ├─ list-toolbar.tsx
│  ├─ editor-pane.tsx
│  ├─ editor-header.tsx
│  ├─ mode-switch.tsx
│  ├─ fill-document.tsx          渲染态正文
│  ├─ blank-field.tsx            行内空位输入
│  ├─ source-editor.tsx          CodeMirror 封装
│  ├─ blank-popover.tsx          空位元数据编辑
│  ├─ blank-checklist.tsx        空位校验清单
│  ├─ action-bar.tsx
│  ├─ save-copy-button.tsx       主按钮（存档并复制）
│  ├─ copy-only-button.tsx       次按钮（仅复制）
│  ├─ version-pane.tsx
│  ├─ version-list.tsx
│  ├─ version-row.tsx
│  ├─ version-preview.tsx        第 3 列只读预览（复用 FillDocument readOnly）
│  ├─ preview-banner.tsx         预览态顶栏（返回 latest / 复制快照文本）
│  └─ conflict-banner.tsx
├─ ui/                           button, pill-button, input, textarea,
│                                switch, dialog, popover, toast, skeleton,
│                                empty-state, error-panel, tooltip
└─ settings/…

lib/
├─ db/mongoose.ts                全局连接缓存
├─ db/models/*.ts                User, Workspace, Membership, Category,
│                                PromptTemplate, PromptVersion, CopyEvent
├─ auth/{config.ts,password.ts,guards.ts}
├─ api/{handler.ts,errors.ts,rate-limit.ts,serialize.ts}
├─ prompt/{parse.ts,compile.ts,normalize.ts,hash.ts,limits.ts}
├─ schemas/*.ts                  zod（前后端共用）
├─ query/{keys.ts,client.ts}
└─ utils/{cn.ts,date.ts,clipboard.ts}

stores/workbench-store.ts
styles/tokens.css
tests/{unit,e2e}/
```

### 6.3 组件树

```
WorkbenchShell
├─ TopBar（workspace 切换、全局搜索、主题、头像菜单）
├─ CategoryRail
│  ├─ ColumnHeader（「分类」+ 新建）
│  ├─ CategoryTree → CategoryNode（递归，最多 3 层）→ CategoryMenu
│  └─ EmptyState
├─ TemplateList
│  ├─ ColumnHeader（「模板」+ 排序）
│  ├─ ListToolbar（搜索、范围切换）
│  ├─ TemplateRow × n（标题、描述首行、更新时间、复制次数）
│  └─ EmptyState
├─ EditorPane
│  ├─ EditorHeader（标题、面包屑、ModeSwitch、保存状态）
│  ├─ PreviewBanner（仅预览态：V11 快照 · 时间 · 返回 latest）
│  ├─ FillDocument（编辑模式 OFF）
│  │  ├─ TextBlock（pre-wrap 段落）
│  │  └─ BlankField × n（行内 input / 块级 textarea / select）
│  ├─ VersionPreview（预览态：FillDocument `readOnly` + 快照 values，不写模板）
│  ├─ SourceEditor + BlankChecklist（编辑模式 ON）
│  ├─ ConflictBanner（条件渲染）
│  └─ ActionBar → CopyOnlyButton「仅复制」+ PillButton「存档并复制」（预览态均隐藏）
├─ VersionPane
│  ├─ ColumnHeader（「版本」+ 复制次数）
│  ├─ LatestRow（常驻首行，当前模板；点击退出预览）
│  ├─ VersionList → VersionRow（V12 / 时间 / 摘要 / ⋯ 菜单）
│  └─ EmptyState（latest 行之下无快照时的提示）
└─ ToastViewport / ConfirmDialog（全局）
```

### 6.4 状态管理

| 状态 | 归属 | 说明 |
| --- | --- | --- |
| 分类树、模板列表、模板详情、版本列表 | TanStack Query | 服务端数据；key 见下 |
| 当前 `c`/`p`/`v` | URL query + Zustand 镜像 | URL 为真源，store 用于同步渲染；`v` 缺省 = `latest` |
| 预览中的版本 | URL `v` + Query `['version', promptId, versionId]` | 只读；切换模板/分类时清空 `v` |
| 编辑模式开关 | Zustand（按 promptId 记忆） | 切换模板时保持用户偏好 |
| 空位填写值 | Zustand 草稿 slice + localStorage | 不进入 React Query 缓存，避免误失效 |
| 保存状态（dirty/saving/error） | Zustand | 与编辑器实例绑定 |
| 冲突状态 | Zustand + 服务端 409 响应 | 需要跨组件共享 |

Query keys：

```ts
['categories', workspaceId]
['prompts', workspaceId, categoryId, { q, sort, includeChildren }]
['prompt', promptId]
['versions', promptId]
['me']
```

失效策略：模板保存成功 → 失效 `['prompt', id]` 与 `['prompts', workspaceId, ...]`（列表更新时间）；复制成功 → 失效 `['versions', id]`；分类变更 → 失效分类树与相关列表。

### 6.5 编辑器与 blank 渲染方案

**语法**：源码中使用 `{{key}}` 表示空位；`\{\{` 表示字面量 `{{`（转义后不解析）。key 规则 `^[a-zA-Z][a-zA-Z0-9_-]{1,23}$`，模板内可重复（同 key 共享一个值）。

**解析**（`lib/prompt/parse.ts`）：

1. 以 `\\{\\{` 先占位为哨兵字符；
2. 用 `/\{\{([a-zA-Z][a-zA-Z0-9_-]{1,23})\}\}/g` 切分文本与空位；
3. 恢复哨兵为字面 `{{`；
4. 合并相邻 text block；未知 key 自动建 blank（label 默认等于 key），并在保存前提示；
5. 输出规范 `blocks[]`，同时生成新的 `rawTemplate`（幂等：`parse(render(blocks)) === blocks`，需单测覆盖）。

**编译**（`compile.ts`）：

- 按 blocks 顺序拼接：text 原样输出，blank 输出 `values[key]`；
- 必填为空 → 记入 `missing[]`，前端阻止复制；
- 可选为空 → 插入空字符串（不留 `{{key}}` 残留）；
- 输出后仅 trim 首尾，不重排空白；
- 长度计数以 `Array.from(text).length`（按码位，兼容 emoji）。

**填空态渲染**：

- text block → `<p style="white-space: pre-wrap">`；
- `short` blank → 行内 `<input>`，最小宽 96px，随内容增长到 320px，虚线下边框；
- `long` blank → 块级 `<textarea>`，最小高 96px，自动增高；
- `select` blank → 原生 `<select>` 或 Radix Select；
- 未填时显示 label 作为占位，必填以 `*` 标记；空位获得焦点时右侧浮出 hint。

**预览态渲染**（`v` 指向某一快照时）：

- 复用 `FillDocument` 的 `readOnly` 变体：同样的 text block 与空位版式，但空位以「label + 快照值」静态呈现（`short` 为带虚线的静态文本，`long` 为只读段块），不可聚焦、不可编辑；
- 值取自版本的 `values` Map，缺失值显示为灰色「（未填写）」；
- 预览不做编译请求：版本已存 `compiledText`，正文由 `blocks + values` 本地渲染即可；

**编辑态渲染**：

- CodeMirror 6 `EditorView`，`lineWrapping: true`；
- 自定义 `ViewPlugin` 扫描 `{{key}}`，用 `Decoration.mark({class:'cm-blank-token'})` 上色；
- `domEventHandlers.mousedown` 命中 token → 打开 `BlankPopover`；
- `compositionstart/end` 期间暂停解析与保存；
- 首次进入编辑模式时动态 `import('@codemirror/...')`，不进入首屏 bundle。

**为什么不用 contenteditable/富文本**：空白与换行的保真度难以保证，粘贴会引入 HTML，token 与 DOM 的映射易碎。纯文本源码 + 结构化 blocks 更可控；富文本留作 M5 以后。

### 6.6 服务端渲染与数据流

- `(app)/w/[workspaceSlug]/page.tsx` 在服务端：校验会话与成员身份 → 并行预取 `me`、`categories`、选中分类的 `prompts`、选中 `prompt` → `HydrationBoundary` 交给客户端。
- 客户端列组件用 `useQuery` 读取同一 key，避免二次请求；切换分类只走客户端请求。
- 模板详情包含 `blocks` 与 `rawTemplate`，体积可控（≤32KB）；版本列表接口不返回 `compiledText`，点击详情再取。
- 认证与 DB 代码只出现在 Server Component / Route Handler；`lib/db/mongoose.ts` 加 `import 'server-only'` 守卫。
- 主题：`next-themes` 使用 `class` 策略，根布局内联脚本在首帧前设置 `data-theme`，避免闪烁。

### 6.7 性能预算

| 指标 | 目标 |
| --- | --- |
| 工作台首屏 JS（gzip） | ≤ 180 KB（CodeMirror 懒加载不计入） |
| 首屏可交互（本地 docker） | ≤ 2.0s |
| 模板切换（已缓存列表） | ≤ 150ms 渲染 |
| 保存请求 | 防抖 600ms，PATCH body 仅变更字段 + rev |
| 版本列表 | > 100 条时虚拟滚动（`@tanstack/react-virtual`） |
| 搜索 | 300ms 防抖；M2 用服务端 `$regex` 前缀，M4 换 text index |

---

## 7. 视觉设计系统（扁平化日式侘寂）

### 7.1 设计方向

关键词：**生成纸、墨、细线、留白、克制的层次、内容即装饰**。

侘寂不是「做旧」或「性冷淡」，在本产品里的具体含义是：

- 底色像未漂白的纸（微暖、非纯白），墨色不用纯黑；
- 用 **1px 线**和留白划分层次，而不是阴影和卡片；
- 颜色只出现在该出现的地方（状态、选中、唯一强调色），面积克制；
- 版式严格对齐，但在材质（纸纹、字体）上保留手作感；
- 动效短、缓、无弹跳，像纸页翻动而不是弹窗弹出。

### 7.2 色彩 Token

| Token | 浅色 | 深色 | 用途 |
| --- | --- | --- | --- |
| `--paper-050` | `#F5F3EE` | `#161512` | 页面底色 |
| `--paper-000` | `#FBFAF7` | `#1D1B17` | 浮层、输入框、卡片 |
| `--paper-100` | `#EDEAE3` | `#24221D` | hover、选中底 |
| `--paper-200` | `#E3DFD6` | `#2C2A24` | disabled、占位块 |
| `--line` | `#DAD5CA` | `#33302A` | 1px 分隔线、边框 |
| `--line-strong` | `#C4BEB1` | `#4A463D` | 强调边框、token chip |
| `--ink-900` | `#2A2823` | `#E9E4D8` | 主文字、主按钮底 |
| `--ink-700` | `#4A473F` | `#C9C3B6` | 正文次级 |
| `--ink-500` | `#6F6B62` | `#A39D90` | 辅助文字、列头 |
| `--ink-400` | `#8A857B` | `#837D71` | 占位、disabled 文字 |
| `--accent-600` | `#4F5D62` | `#7F9992` | hover、深强调 |
| `--accent-500` | `#5C6B70` | `#93AAA9` | 强调、焦点、选中条 |
| `--accent-050` | `#E9EEEE` | `#26302E` | token chip 底、浅强调 |
| `--danger` | `#8E4B43` | `#C08076` | 错误、删除 |
| `--warn` | `#9A6A4F` | `#C49A78` | 冲突横幅、警告 |
| `--success` | `#6E8064` | `#93A585` | 复制成功 |

规则：

- 不出现纯 `#000` / `#FFF`；主按钮用 `--ink-900` 反白，而不是黑色。
- 强调色（青灰）在单屏内的覆盖面积 ≤ 5%；状态色只用于状态，不做装饰。
- 颜色不做渐变；唯一的「材质」是底色 2–3% 不透明度的纸纹噪点（可用内联 SVG，深色模式关闭）。

### 7.3 字体与字号阶梯

| Token | 字号/行高 | 字重 | 字体 | 用途 |
| --- | --- | --- | --- | --- |
| `display` | 31 / 40 | 600 | Noto Serif SC | 落地页主标题 |
| `title` | 25 / 32 | 600 | Noto Serif SC | 第 3 列模板标题、弹窗标题 |
| `heading` | 20 / 28 | 600 | Noto Serif SC | 区块标题 |
| `lead` | 16 / 28 | 400 | Noto Serif SC | 填写态提示词正文 |
| `body` | 14 / 24 | 400 | Noto Sans SC | UI 正文、列表标题 |
| `label` | 13 / 20 | 500 | Noto Sans SC | 列头、按钮、标签 |
| `caption` | 12 / 16 | 400 | Noto Sans SC | 时间、字数、辅助信息 |
| `mono` | 13 / 20 | 400 | JetBrains Mono | 源码编辑器、token、快捷键 |

- 中文正文 `letter-spacing: 0`；英文大写列头 `0.08em`；正文不做负字距。
- 字体自托管（`next/font/local`，woff2 子集：思源宋体 600、思源黑体 400/500、JetBrains Mono 400），避免构建期联网；回退栈：
  - 宋体：`"Noto Serif SC", "Songti SC", "SimSun", serif`
  - 黑体：`"Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`
  - 等宽：`"JetBrains Mono", "SFMono-Regular", Consolas, monospace`
- 中文字体体积大（全量思源宋体可达数 MB）：用 `cn-font-split` 按 `unicode-range` 切片，首屏只加载用到的切片；若 MVP 嫌复杂，可只自托管拉丁与符号子集，中文回退系统宋体/黑体，观感差异可接受。
- 字号偏好（设置页）只影响 `body` 与 `lead`：13 / 14（默认）/ 16。

### 7.4 间距、边框、圆角、阴影、动效

| 类别 | Token | 值 |
| --- | --- | --- |
| 间距 | `--space-1…9` | `4, 8, 12, 16, 24, 32, 48, 64, 96`（只用这些，全部 4 的倍数） |
| 边框 | `--border` | `1px solid var(--line)`；仅焦点环为 2px |
| 圆角 | `--radius-xs` | `2px`（输入框、面板、弹窗） |
| 圆角 | `--radius-chip` | `4px`（token、标签） |
| 圆角 | `--radius-pill` | `999px`（主按钮「存档并复制」专用；次按钮用 `2px`） |
| 阴影 | `--shadow-1` | `0 1px 0 rgba(42,40,35,.04)`（几乎不可见，仅浮层贴地） |
| 阴影 | `--shadow-float` | `0 8px 24px -12px rgba(42,40,35,.18)`（弹窗、浮层） |
| 动效 | `--dur-1` | `120ms`（hover、按下） |
| 动效 | `--dur-2` | `180ms`（抽屉、横幅） |
| 动效 | `--dur-3` | `240ms`（弹窗淡入） |
| 缓动 | `--ease` | `cubic-bezier(.2, 0, .2, 1)`；无回弹、无 overshoot |

```css
:root {
  --paper-050: #F5F3EE;
  --paper-000: #FBFAF7;
  --paper-100: #EDEAE3;
  --paper-200: #E3DFD6;
  --line: #DAD5CA;
  --line-strong: #C4BEB1;
  --ink-900: #2A2823;
  --ink-500: #6F6B62;
  --accent-500: #5C6B70;
  --accent-050: #E9EEEE;
  --space-4: 16px;
  --radius-pill: 999px;
  --dur-2: 180ms;
  --ease: cubic-bezier(.2, 0, .2, 1);
}

[data-theme="dark"] {
  --paper-050: #161512;
  --paper-000: #1D1B17;
  --paper-100: #24221D;
  --paper-200: #2C2A24;
  --line: #33302A;
  --line-strong: #4A463D;
  --ink-900: #E9E4D8;
  --ink-500: #A39D90;
  --accent-500: #93AAA9;
  --accent-050: #26302E;
}
```

### 7.5 四栏对齐规范（视觉验收用）

| 规范 | 数值/做法 |
| --- | --- |
| 基线系统 | 4px；所有纵向间距、行高、组件高度均为 4 的倍数 |
| 列头顶边 | 顶栏 48px 之下，高 44px，四列完全一致 |
| 列头文字 | `label` 13/20，垂直居中，左对齐于列内 20px |
| 首行内容顶边 | 全列统一 `116px`（48 + 44 + 24）；用一条 1px 水平线在列头下统一收口 |
| 列表文字左缘 | 列表容器左右 padding 8px + 行内 padding 12px = 20px，与列头严格同轴 |
| 列表行高 | 第 1/2 列 44px，第 4 列 72px；行间距 4px |
| 行内排版 | 44px 行：标题 14/20 + 元信息 12/16 + 行距 2px + 上下各 3px = 44px |
| 版本行 | 72px：版本号行 20 + 摘要两行 32 + 行距 4 + 上下各 8 = 72px |
| 分隔线 | 三根竖线通高（y=48 → 底部），无断点；列头下横线只在列内，不跨列 |
| 操作按钮组 | 第 3 列操作条内右对齐：次按钮「仅复制」在左，主按钮「存档并复制」在最右，间距 12px、均垂直居中；距右 24px；主按钮高 40px、pill 999px、最小宽 132px；次按钮高 40px、2px 圆角、最小宽 96px |
| 操作条 | 高 72px，sticky bottom，上边 1px 线，背景与列底同色（不透明） |
| 焦点环 | 2px `rgba(92,107,112,.45)`，offset 2px；不使用系统默认蓝色 |
| 选中态 | 行底 `--paper-100` + 左侧 2px `--accent-500` 竖条，不加圆角 |
| 滚动条 | 宽 8px，thumb `rgba(42,40,35,.12)`，hover `.20`；轨道透明 |

**刻意的不对称**只出现在材质层（纸纹、宋体笔锋），不出现在栅格层：四列的线、文字左缘、首行顶边必须像素级对齐。

### 7.6 关键组件规格

| 组件 | 规格 |
| --- | --- |
| PillButton（存档并复制） | 高 40，padding 0 20，999px，`ink-900` 底；hover `#3A3831`；active `scale(.98)`；disabled `paper-200`/`ink-400`；loading 时左侧 12px 圆环，文案「复制中…」 |
| LineButton（仅复制） | 高 40，padding 0 16，2px 圆角，`1px solid line-strong`，透明底；hover `paper-100`；active `scale(.98)`；disabled `ink-400`/`line`；与主按钮间距 12px |
| ModeSwitch | 轨道 36×20，滑块 16，全圆角；开 `accent-600`，关 `paper-200`；`role="switch"` |
| 列表行 | 44px，hover `paper-100`，选中 `paper-100` + 2px 竖条；右侧元信息 12px |
| 输入框 | 高 36，`paper-000` 底，1px `line`，2px 圆角；focus 时边框 `accent-500` + 2px 光环 |
| 行内空位 | 透明底，仅 1px 虚线下边框；宽 96–320px 自适应；必填未填时下边框 `danger` |
| Token chip | `accent-050` 底，1px `line-strong`，4px 圆角，mono 12px，padding 1px 6px |
| 弹窗 | 宽 480，`paper-000`，1px `line`，2px 圆角，遮罩 `rgba(22,21,18,.32)`，240ms 淡入 |
| Toast | 底部居中，最大宽 320，`paper-000` + 1px 线 + `shadow-float`，12px 字，3s 自动消失 |
| 预览横幅 | 32px 高，`paper-100` 底 + 1px 底部线；左侧版本 chip（`V11`，mono 12px，`accent-050` 底）；右侧文字按钮「返回 latest」；不投影 |
| `latest` 行 | 56px 高，首行常驻；左侧文字 `latest`（mono 12px `ink-500`）+「当前模板」14px；选中态同列表行（`paper-100` + 2px 竖条） |
| 空状态 | 居中文案 14/24 `ink-500` + 一个 32px 线框按钮；不配插画 |

### 7.7 侘寂风落地清单

**要做的：**

- 用纸色与墨色建立 90% 的视觉；强调色只做「点」。
- 用 1px 线、留白和字重建立层次；卡片投影只保留给真正悬浮的弹窗。
- 标题用宋体、正文用黑体，让「书写感」出现在标题而非正文。
- 保持 35% 以上的非内容留白；第 3 列正文最大宽度 720px，超出部分留给呼吸。
- 状态只用小圆点、细线或文字颜色表达，不用大面积色块。
- 空状态与错误文案写成完整的人话，不用感叹号堆叠。

**要避免的：**

- ❌ 玻璃拟态、毛玻璃、彩色渐变、霓虹光晕；
- ❌ 大圆角卡片（>8px）堆叠、悬浮卡片墙；
- ❌ 纯白背景 + 纯黑文字的高对比「科技感」；
- ❌ 满屏彩色标签、徽章、进度环；
- ❌ 装饰性插画、3D 图标、表情包式空状态；
- ❌ 弹跳/回弹动画、超过 300ms 的过渡；
- ❌ 用阴影代替分隔线（本产品只有一根线）。

### 7.8 深浅色策略

| 项 | 策略 |
| --- | --- |
| 切换方式 | `next-themes` + `class`/`data-theme`；选项：浅色 / 深色 / 跟随系统（默认） |
| 首帧 | 根布局内联脚本在渲染前写入 `data-theme`，避免闪白 |
| 深色基调 | 不用纯黑：`#161512`（墨黑带暖）；文字 `#E9E4D8`（宣纸白） |
| 对比度 | 正文 ≥ 4.5:1，辅助 ≥ 3:1；深色下强调色提亮到 `#93AAA9` |
| 纸纹 | 仅浅色启用（2.5% 不透明度）；深色关闭，避免噪点发灰 |
| 图片/图标 | 线性图标 `currentColor`，无需两套资源 |

### 7.9 响应式与密度

| 断点 | 行为 |
| --- | --- |
| ≥1440 | 四列完整：240 / 320 / ≥520 / 340 |
| 1280–1439 | 第 1 列 216、第 4 列 320，第 3 列仍 ≥520 |
| 1024–1279 | 第 4 列改为右侧抽屉（宽 360），入口为第 3 列列头的「版本 (12)」按钮 |
| 768–1023 | 第 1/2 列合并为 64px 图标轨 + 点击浮层；第 3 列占满 |
| <768 | 只读提示「请在桌面端编辑」+ 登录/查看；MVP 不做移动编辑 |

MVP 以 1440×900 与 1280×800 为验收视口；这两档必须无缝、无横向滚动。

---

## 8. 技术架构与 Docker Compose

### 8.1 服务拓扑

```
                    ┌──────────────────────────────┐
  Browser  ───────▶ │ nginx (prod, 80/443, TLS)    │
                    └──────────────┬───────────────┘
                                   │ proxy_pass app:3000
                    ┌──────────────▼───────────────┐
                    │ Next.js 15 (app:3000)        │
                    │  ├─ RSC / Route Handlers     │
                    │  ├─ Auth.js (JWT cookie)     │
                    │  └─ Mongoose (Node runtime)  │
                    └──────────────┬───────────────┘
                                   │ mongodb://mongo:27017
                    ┌──────────────▼───────────────┐
                    │ MongoDB 7 (mongo:27017)      │
                    │  volume: mongo_data          │
                    └──────────────────────────────┘
   dev 可选：mongo-express（profile=tools，仅 127.0.0.1:8081）
```

设计取舍：

- **MongoDB 单节点**跑 MVP，不启用副本集/事务。版本号分配与模板更新都是单文档原子操作，不需要跨文档事务；代价是极端失败下版本号出现空洞（已接受）。
- 若 M3 后决定引入事务（例如「版本 + 事件」必须同生共死），再启用单节点副本集（`--replSet rs0` + `rs.initiate()`），compose 增加 init 容器，Mongoose URI 加 `replicaSet=rs0`。
- nginx 只在生产拓扑中出现；开发直连 app:3000，减少一层排查成本。

### 8.2 容器与环境清单

| 服务 | 镜像 | 端口 | 持久化 | 健康检查 |
| --- | --- | --- | --- | --- |
| `app`（dev） | 本地 `docker/Dockerfile.dev`（node:20-alpine） | `3000:3000` | 源码 bind mount；`node_modules`、`.next` 匿名卷 | `GET /api/health`（wget） |
| `app`（prod） | 多阶段 `docker/Dockerfile`（standalone） | 内部 `3000` | 无（镜像不可变） | 同上 |
| `mongo` | `mongo:7.0` | dev `127.0.0.1:27017`；prod 不暴露 | `mongo_data:/data/db` | `mongosh --eval "db.adminCommand('ping').ok"` |
| `mongo-express` | `mongo-express:1.0.2` | `127.0.0.1:8081` | 无 | 仅 dev、profile `tools` |
| `nginx`（prod） | `nginx:1.27-alpine` | `80:80`, `443:443` | 配置与证书 bind mount | `nginx -t` 启动校验 |

### 8.3 开发环境 Compose（`compose.yml`）

```yaml
name: promptpp-dev

services:
  app:
    build:
      context: .
      dockerfile: docker/Dockerfile.dev
    command: npm run dev
    ports:
      - "3000:3000"
    environment:
      NODE_ENV: development
      MONGODB_URI: mongodb://mongo:27017/promptpp
      AUTH_SECRET: ${AUTH_SECRET}
      AUTH_URL: http://localhost:3000
      AUTH_TRUST_HOST: "true"
      NEXT_TELEMETRY_DISABLED: "1"
      WATCHPACK_POLLING: "true"
    volumes:
      - .:/app
      - /app/node_modules
      - /app/.next
    depends_on:
      mongo:
        condition: service_healthy

  mongo:
    image: mongo:7.0
    command: ["mongod", "--bind_ip_all"]
    ports:
      - "127.0.0.1:27017:27017"
    volumes:
      - mongo_data:/data/db
    healthcheck:
      test: ["CMD", "mongosh", "--quiet", "--eval", "db.adminCommand('ping').ok"]
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 15s

  mongo-express:
    image: mongo-express:1.0.2
    profiles: ["tools"]
    ports:
      - "127.0.0.1:8081:8081"
    environment:
      ME_CONFIG_MONGODB_URL: mongodb://mongo:27017/
      ME_CONFIG_BASICAUTH_USERNAME: admin
      ME_CONFIG_BASICAUTH_PASSWORD: dev-only
    depends_on:
      mongo:
        condition: service_healthy

volumes:
  mongo_data:
```

用法：`docker compose up -d`；需要看库时 `docker compose --profile tools up -d`。`AUTH_SECRET`、`MONGO_*` 等变量由项目根目录 `.env` 提供（Compose 自动读取并做 `${...}` 插值）；`.env.example` 只放开发占位值。

### 8.4 生产环境 Compose（`compose.prod.yml`）

```yaml
name: promptpp

services:
  app:
    build:
      context: .
      dockerfile: docker/Dockerfile
    restart: unless-stopped
    environment:
      NODE_ENV: production
      MONGODB_URI: mongodb://app:${MONGO_APP_PASSWORD}@mongo:27017/promptpp?authSource=promptpp
      AUTH_SECRET: ${AUTH_SECRET}
      AUTH_URL: ${APP_URL}
      AUTH_TRUST_HOST: "true"
      NEXT_TELEMETRY_DISABLED: "1"
    expose:
      - "3000"
    depends_on:
      mongo:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:3000/api/health"]
      interval: 30s
      timeout: 5s
      retries: 3

  mongo:
    image: mongo:7.0
    restart: unless-stopped
    command: ["mongod", "--bind_ip_all", "--auth"]
    environment:
      MONGO_INITDB_ROOT_USERNAME: root
      MONGO_INITDB_ROOT_PASSWORD: ${MONGO_ROOT_PASSWORD}
      MONGO_APP_PASSWORD: ${MONGO_APP_PASSWORD}
    volumes:
      - mongo_data:/data/db
      - ./docker/mongo-init.sh:/docker-entrypoint-initdb.d/mongo-init.sh:ro
    healthcheck:
      test:
        [
          "CMD",
          "mongosh",
          "-u", "root",
          "-p", "${MONGO_ROOT_PASSWORD}",
          "--authenticationDatabase", "admin",
          "--quiet",
          "--eval", "db.adminCommand('ping').ok"
        ]
      interval: 30s
      timeout: 5s
      retries: 5

  nginx:
    image: nginx:1.27-alpine
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./docker/nginx.conf:/etc/nginx/conf.d/default.conf:ro
      - ./docker/certs:/etc/nginx/certs:ro
    depends_on:
      - app

volumes:
  mongo_data:
```

生产启动：`docker compose -f compose.prod.yml --env-file .env.prod up -d --build`。

首次初始化时，`docker/mongo-init.sh` 用 root 身份创建应用账号（仅对 `promptpp` 库 `readWrite`）：

```sh
#!/bin/sh
mongosh --quiet --eval "
  db.getSiblingDB('promptpp').createUser({
    user: 'app',
    pwd: '$MONGO_APP_PASSWORD',
    roles: [{ role: 'readWrite', db: 'promptpp' }]
  })
"
```

> 该脚本只在数据目录为空时执行一次；已有数据卷不会重跑。忘记密码时用 root 账号执行 `db.changeUserPassword`。

反向代理 `docker/nginx.conf` 关键片段：

```nginx
server {
  listen 80;
  server_name prompt.example.com;
  return 301 https://$host$request_uri;
}

server {
  listen 443 ssl;
  http2 on;
  server_name prompt.example.com;

  ssl_certificate     /etc/nginx/certs/fullchain.pem;
  ssl_certificate_key /etc/nginx/certs/privkey.pem;
  ssl_protocols TLSv1.2 TLSv1.3;
  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
  client_max_body_size 1m;

  location / {
    proxy_pass http://app:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
    proxy_read_timeout 60s;
  }
}
```

### 8.5 Dockerfile 要点

```dockerfile
# docker/Dockerfile（生产，多阶段）
FROM node:20-alpine AS deps
WORKDIR /app
RUN apk add --no-cache libc6-compat
COPY package.json package-lock.json ./
RUN npm ci

FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -g 1001 -S nodejs && adduser -S nextjs -u 1001
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
```

`next.config.ts` 关键项：

```ts
const nextConfig = {
  output: 'standalone',
  serverExternalPackages: ['mongoose', 'bcryptjs'],
  experimental: { optimizePackageImports: ['lucide-react'] },
};
```

开发镜像 `Dockerfile.dev` 只需 node:20-alpine + `npm ci` + `CMD npm run dev`，源码由 compose bind mount。

`.dockerignore` 至少包含：`node_modules`、`.next`、`.git`、`.env*`、`tests/e2e/.cache`、`*.log`；否则构建上下文会把本机依赖和密钥带进镜像。

### 8.6 环境变量

| 变量 | 环境 | 必填 | 默认/说明 |
| --- | --- | --- | --- |
| `NODE_ENV` | both | ✅ | `development` / `production` |
| `MONGODB_URI` | both | ✅ | dev `mongodb://mongo:27017/promptpp`；prod 带账号并 `authSource=promptpp` |
| `MONGODB_DB` | both | ❌ | 默认 `promptpp`（URI 未带库名时使用） |
| `AUTH_SECRET` | both | ✅ | ≥32 字节随机；轮换会使所有会话失效 |
| `AUTH_URL` / `NEXTAUTH_URL` | both | ✅ | 外部可访问地址，如 `https://prompt.example.com` |
| `AUTH_TRUST_HOST` | prod | ✅ | 反向代理后必须 `true` |
| `APP_URL` | prod | ✅ | 生成分享/邀请链接用 |
| `MONGO_ROOT_PASSWORD` | prod | ✅ | compose 变量，只用于初始化与健康检查 |
| `MONGO_APP_PASSWORD` | prod | ✅ | 应用账号密码，权限仅 `readWrite` 于 `promptpp` 库 |
| `SMTP_*` | prod | ❌ | 找回密码/验证邮箱（M4 可选） |
| `RATE_LIMIT_DISABLED` | dev | ❌ | 本地压测时置 `1` |
| `NEXT_TELEMETRY_DISABLED` | both | ❌ | 建议 `1` |

`.env.example` 只放占位值，不提交真实密钥；`.env*` 全部入 `.gitignore`（`.env.example` 除外）。

### 8.7 Next.js 与 Mongoose 的部署注意事项

1. **连接复用**：Mongoose 在 HMR 下会重复创建连接，必须用全局缓存：

```ts
import mongoose from 'mongoose';
import 'server-only';

type Cache = { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null };
const g = globalThis as typeof globalThis & { __mongooseCache?: Cache };
const cache: Cache = (g.__mongooseCache ??= { conn: null, promise: null });

export async function connectDB() {
  if (cache.conn) return cache.conn;
  cache.promise ??= mongoose.connect(process.env.MONGODB_URI!, {
    dbName: process.env.MONGODB_DB ?? 'promptpp',
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 5000,
    bufferCommands: false,
  });
  cache.conn = await cache.promise;
  return cache.conn;
}
```

2. **只能跑 Node runtime**：Mongoose 不支持 Edge；所有 Route Handler 保持默认 `runtime = 'nodejs'`，不要给 `/api/*` 加 `export const runtime = 'edge'`。
3. **模型重复注册**：`mongoose.models.X ?? mongoose.model('X', schema)`，避免 HMR 报 `OverwriteModelError`。
4. **构建期不连库**：页面/路由里不要做 top-level `await connectDB()`；放到 handler 或 RSC 函数内部，确保 `next build` 不需要数据库。
5. **standalone 与静态资源**：必须分别拷贝 `.next/standalone`、`.next/static`、`public`，否则生产页面 404。
6. **构建期环境变量**：`NEXT_PUBLIC_*` 在 `build` 时固化，改值必须重建镜像；服务端密钥是运行时读取，可重启注入。
7. **健康检查**：`/api/health` 用 1s 超时 `db.admin().ping()`，失败返回 503；docker 与 nginx 都依赖它。
8. **日志**：结构化 JSON（`pino`），字段含 `traceId`、`userId`、`workspaceId`、`route`、`status`、`durationMs`；不记录提示词正文与密码。

### 8.8 运维

| 项 | 做法 |
| --- | --- |
| 索引 | 部署后执行 `npm run db:indexes`（幂等）；生产 `autoIndex: false` |
| 数据迁移 | `migrate-mongo`，迁移文件入库；每次发布前 `status` 检查 |
| 备份 | 每日 03:00 `mongodump --gzip --archive=/backups/promptpp-$(date +%F).gz`，保留 7 天；每周做一次 `mongorestore --dryRun` 演练 |
| 发布 | 构建新镜像 → 迁移 → 起新容器 → 健康检查通过 → nginx reload；保留上一镜像可回滚 |
| 监控 | 最小集：容器存活、`/api/health`、5xx 比例、复制接口 p95；M4 接入 Uptime Kuma 或等价 |
| 证书 | 证书放 `docker/certs`（M4 可用 certbot 容器自动续期） |

---

## 9. 认证与多租户

### 9.1 方案选型

| 方案 | 优点 | 代价 | 结论 |
| --- | --- | --- | --- |
| **Auth.js v5 + Credentials + JWT** | 自托管、与 Next 深度集成、Mongo 可存用户、无外部依赖、Docker 友好 | 登录 UI/限流/找回密码需自己做；无托管 MFA | ✅ **采用** |
| Clerk | 开箱登录、UI 组件、MFA、组织模型 | 外部 SaaS、按 MAU 计费、数据出境与合规问题、离线/内网不可用 | 备选（若 2 周内要上线且能接受付费） |
| Supabase Auth | GoTrue 成熟，RLS 思路清晰 | 引入 Postgres 作为第二数据库，与 Mongo 方案冲突 | 不采用 |
| 完全自研 | 完全可控 | 会话、CSRF、重置、限流全自己写，风险高 | 不采用 |

选择理由：本产品是「自托管 Docker + MongoDB」的技术栈，引入外部认证 SaaS 会破坏部署闭包；Auth.js 的 Credentials + JWT 已覆盖 MVP 所需，且用户表就在 Mongo 里，便于审计与迁移。

### 9.2 认证细节

| 项 | 规格 |
| --- | --- |
| 登录方式 | 邮箱 + 密码；邮箱统一小写、trim |
| 密码存储 | `bcryptjs` cost 12（纯 JS，alpine 无需编译）；后续可迁移 argon2id（`@node-rs/argon2`） |
| 密码规则 | 最少 10 字符，允许任意字符；不做强制大小写/符号；拒绝常见弱密码前 1000 条（可选） |
| 会话 | JWT，`maxAge` 30 天，`updateAge` 24 小时；Cookie `httpOnly`、`secure`（prod）、`sameSite=lax` |
| CSRF | Auth.js 内建 token；业务写接口只接受 JSON + 同源检查 |
| 登录限流 | 10 次 / 10 分钟 /（IP + 邮箱）；超限 429 + `Retry-After` |
| 注册 | `POST /api/v1/auth/register`；唯一索引兜底并发；成功后自动登录 |
| 退出 | `signOut` 清 Cookie；服务端无会话表（JWT 无法单条吊销，M4 可加 `sessionVersion`） |
| 找回密码 | M4 依赖 SMTP；令牌 32 字节、哈希入库、30 分钟有效、一次性 |
| 邮箱验证 | MVP 不做；M4 可选（未验证也可用，仅提示） |

### 9.3 注册时的租户初始化

一次注册在一个服务函数内完成（无事务，按顺序补偿）：

1. 创建 `User`（唯一索引冲突 → `EMAIL_TAKEN` 409）；
2. 创建 `Workspace`：`name = "{昵称}的空间"`，`slug = "ws-" + nanoid(8)`，`ownerId`；
3. 创建 `Membership`：`role=owner`；
4. 创建 3 个顶级分类：「我的模板」「写作」「工作」，`sortOrder = 100/200/300`；
5. `settings.defaultCategoryId = 我的模板`；
6. 返回会话。

任一步失败：删除已创建文档（补偿），返回 500，不留半初始化账号。

### 9.4 授权与数据隔离

```ts
// lib/auth/guards.ts
export async function requireMembership(workspaceId: string) {
  const session = await auth();
  if (!session?.user?.id) throw new ApiError(401, 'UNAUTHENTICATED');
  const membership = await Membership.findOne({
    workspaceId,
    userId: session.user.id,
  }).lean();
  if (!membership) throw new ApiError(404, 'NOT_FOUND'); // 不用 403，避免泄露存在性
  return { userId: session.user.id, workspaceId, role: membership.role };
}

export function assertCanEdit(role: Role) {
  if (role !== 'owner' && role !== 'editor') throw new ApiError(403, 'FORBIDDEN');
}
```

隔离规则（代码评审必查）：

1. 所有集合查询默认带 `workspaceId`；聚合管道第一步 `$match: { workspaceId }`。
2. 关联 id 必须做同租户校验：`categoryId` 属于该 workspace；`versionId` 属于该 `templateId`；`templateId` 属于该 workspace。
3. 客户端传来的 `workspaceId` 不可信，必须换取 `Membership`；无成员资格一律 404。
4. 跨租户访问统一返回 `404 NOT_FOUND`，不返回 403，避免枚举资源。
5. 响应序列化白名单：不返回 `passwordHash`、内部字段、其他用户信息。
6. 测试集必须包含两个用户、两个 workspace 的交叉访问用例（读、写、删、预览版本各一条）。
7. 计数、搜索、排序等次要查询同样加 `workspaceId`，防止旁路泄露。

### 9.5 后续扩展

- **团队空间（M3+）**：成员邀请令牌（32 字节随机、哈希入库、7 天有效），角色 owner/editor/viewer；邀请接受后写入 `Membership`。
- **只读分享（M4+）**：`ShareLink { tokenHash, templateId, expiresAt, revokedAt }`；访问 `/share/[token]` 只读渲染 + 复制；可选择「允许复制」与否。
- **会话吊销**：在 User 上加 `sessionVersion`，JWT 携带该值，改密码时自增，使旧会话失效。

---

## 10. 分阶段里程碑

> 估算按 1 名全职开发者计；人日为上限，不含产品评审与设计返工。

### M0 脚手架（1–2 人日）

**交付**

- Next.js 15 + TypeScript strict + Tailwind v4 + ESLint/Prettier + Vitest；
- `styles/tokens.css`、字体子集、四栏骨架占位、`/api/health`；
- `compose.yml`、`Dockerfile.dev`、`.env.example`、`.gitignore`；
- README 补开发启动说明。

**验收**

- [ ] `docker compose up` 后 `localhost:3000` 可打开四栏骨架；
- [ ] `GET /api/health` 返回 `{status:"ok", db:"ok"}`；
- [ ] `npm run typecheck && npm run lint && npm run test` 全绿；
- [ ] 1440×900 与 1280×800 下四列无横向滚动，首行顶边一致。

### M1 认证 + 数据模型（3–5 人日）

**交付**

- 7 个 Mongoose 模型 + 索引脚本 + 迁移工具；
- Auth.js 登录/注册/退出、密码哈希、登录限流、会话守卫；
- 注册租户初始化（workspace + 3 分类）；
- 分类 CRUD、模板 CRUD、编译函数与 zod schema；
- 统一错误包络、`requireMembership`、种子脚本。

**验收**

- [ ] 新注册用户自动拥有个人 workspace 与 3 个分类；
- [ ] 两个账号交叉读写全部返回 404（7 条用例）；
- [ ] `npm run db:indexes` 幂等，`db.collection.getIndexes()` 与 §4.4 一致；
- [ ] 编译函数 20 组 fixtures 单测通过（含转义、重复 key、emoji、CRLF）；
- [ ] API 契约测试（Supertest/Playwright API）覆盖全部端点状态码。

### M2 四栏 UI（4–6 人日）

**交付**

- 四栏完整布局、顶栏、分类树、模板列表、填写态正文、版本列（空态）；
- 分类/模板新建、重命名、移动、删除交互；
- 搜索、排序、范围切换；加载/空/错误态；响应式抽屉；
- RSC 初始数据 + TanStack Query 接入；
- 对齐与视觉 token 落地。

**验收**

- [ ] 分类与模板 CRUD 全流程可用，刷新后状态保持（URL query 同步）；
- [ ] 1440/1280/1024 三档布局符合 §7.9；
- [ ] 视觉验收清单（§7.5）逐项打勾，截图对比偏差 ≤1px；
- [ ] 工作台首屏 JS ≤180KB gzip；
- [ ] 键盘可达：Tab 顺序、⌘K、↑↓ 列表导航可用。

### M3 编辑、存档与复制（5–7 人日）

**交付**

- 编辑模式开关与状态机、CodeMirror 源码编辑器、token 高亮与元数据浮层；
- 600ms 自动保存 + `rev` 乐观锁 + 409 冲突横幅；
- 主按钮「存档并复制」+ 次按钮「仅复制」：客户端编译、剪贴板 + 兜底弹层、outbox、存档；
- 版本列表（首行 `latest` + 快照）、只读预览、删除；内容哈希去重；复制次数；
- 空位清单、必填校验、长度限制。

**验收**

- [ ] 端到端：新建 → 填写 → 存档并复制 → 第 4 列出现 V1；再次复制不同内容 → V2；
- [ ] 相同内容连续「存档并复制」两次 → 只有 1 个版本，`copyCount=2`；
- [ ] 「仅复制」→ 剪贴板有文本，第 4 列无新行、`copyCount` 不变、无任何网络请求（离线也可用）；
- [ ] 两个标签页同时编辑 → 后保存者收到 409，可载入最新或另存副本；
- [ ] 禁用剪贴板权限（浏览器设置）→ 出现手动复制弹层，存档仍成功；
- [ ] 第 4 列首行常驻 `latest`（当前模板），快照列在其下；无快照时显示空状态文案；
- [ ] 点击 V1 → 第 3 列切换为只读预览（显示该版 blocks + values），模板 `rev` 与内容均不变；
- [ ] 点 `latest` / Esc / 切换模板 → 退出预览，回到进入前的填写态或编辑态；
- [ ] 断网复制 → 文本已复制，恢复网络后 outbox 自动补存档。

### M4 打磨与部署（3–4 人日）

**交付**

- 深色模式、外观设置、字号偏好；
- a11y 审计与修复（对比度、焦点、aria-live、reduced-motion）；
- 生产 compose + nginx + TLS 文档 + 备份脚本；
- 种子模板（6 条示例：周报、商品文案、邮件润色、会议纪要、面试题、小红书文案）；
- 运维文档、故障排查、回滚步骤。

**验收**

- [ ] 生产拓扑一键起，`https://` 可访问，HTTP 自动跳转；
- [ ] `/api/health` 在 Mongo 停机时返回 503，恢复后自动转 200；
- [ ] 备份 → 清库 → 恢复演练成功，数据完整；
- [ ] Lighthouse：Accessibility ≥95、Performance ≥85（本地或测试服）；
- [ ] 深浅色切换无闪白，对比度达标；
- [ ] 6 条种子模板可被新用户直接使用。

**总计**：约 16–24 人日（不含产品评审、视觉精修与上线等待）。

---

## 11. 风险、技术难点与开放问题

### 11.1 风险登记

| # | 风险 | 可能性 | 影响 | 缓解措施 | 预警信号 |
| --- | --- | --- | --- | --- | --- |
| R1 | blank 解析与重建丢字符/错位 | 中 | 高 | blocks 为规范源；`parse(render(x))===x` 单测与随机 fixtures；编辑保存前 round-trip 校验 | 用户反馈复制结果与预览不一致 |
| R2 | 多标签页版本冲突 | 高 | 中 | `rev` 乐观锁 + 409 横幅 + 另存副本 | 409 比例 >2% |
| R3 | 剪贴板权限/Safari 手势限制 | 中 | 高 | 先复制后存档；非安全上下文直接兜底弹层 | 复制失败 toast 增多 |
| R4 | SSR/Client 边界与 hydration 闪烁 | 中 | 中 | server-only DB；编辑器动态加载；主题首帧脚本 | 控制台 hydration warning |
| R5 | 多租户越权 | 低 | 极高 | 统一 guard、关联 id 校验、跨租户测试用例 | 任何 403 被改成 200 |
| R6 | 中文 IME 打断/重复输入 | 中 | 中 | composition 期间暂停解析与保存 | 编辑中文时空位跳动 |
| R7 | 长文本性能（32KB 编辑器/列表） | 低 | 中 | CodeMirror 视口渲染；版本列表虚拟化；PATCH 只传变更 | 输入延迟 >100ms |
| R8 | 版本存储膨胀 | 中 | 低 | 哈希去重；软 200/硬 500；列表只取摘要 | 单模板版本 >100 |
| R9 | Mongoose 连接耗尽/HMR 多连接 | 中 | 高 | 全局缓存；maxPoolSize=10；standalone 单进程 | Mongo 连接数持续上升 |
| R10 | 数据丢失（刷新/断网/误删） | 中 | 高 | 本地草稿、outbox、软删除、备份演练 | 「我填的内容没了」 |
| R11 | 字体体积拖慢首屏 | 低 | 中 | woff2 子集、`font-display: swap`、只加载用的字重 | 首屏字体请求 >300KB |
| R12 | 文案与视觉「过度设计」偏离侘寂 | 中 | 低 | §7.7 清单评审；单屏强调色 ≤5% | 页面出现第二种强调色 |

### 11.2 技术难点拆解

**A. blank 的解析与重建**

- 难点：用户会在源码里输入 `{{`、粘贴带花括号的 JSON、复制 emoji、混用全半角；解析必须幂等且可逆。
- 方案：先转义哨兵 → 正则切分 → 恢复字面量；未知 key 自动建空位并提示；重复 key 共享值；保存前做 round-trip 断言，不一致则拒绝保存并提示「源码包含无法解析的片段」。
- 测试：至少覆盖转义、嵌套花括号、重复 key、空 key、超长 key、emoji、CRLF、纯空白、连续 token。

**B. 版本并发与编号**

- 难点：复制是「分配编号 → 插入版本 → 更新模板」三步；没有事务时可能中途失败。
- 方案：`rev` 只保护模板内容；`versionCounter` 单文档 `$inc` 分配编号；插入失败允许空洞；`lastVersionNo/copyCount` 用 `$set` 兜底。UI 不假设编号连续。
- 备选：启用单节点副本集 + 事务（M3 后若数据一致性要求提高）。

**C. 剪贴板权限**

- Safari 要求 `writeText` 在用户手势的同步调用栈内；若先 `await fetch` 再写，会被拒绝。
- 方案：本地编译是同步的 → 立即 `writeText` → 再发请求；`writeText` 失败时立刻展示全选 textarea；检测 `isSecureContext` 提前提示；请求超时 8s，失败入 outbox。
- 备选：`ClipboardItem` + `navigator.clipboard.write`（兼容性更差，不采用）。

**D. SSR / Client 边界**

- RSC 负责会话、初始数据、权限；客户端负责交互与草稿。
- 禁止在模块顶层连库；`lib/db` 加 `server-only`；编辑器与 CodeMirror 只在客户端动态导入。
- 主题用内联脚本写入 `data-theme`，避免首帧闪烁；`suppressHydrationWarning` 仅用于主题节点。

**E. 中文输入法**

- `compositionstart` 置 `composing=true`，`compositionend` 后 100ms 再解析；期间不触发自动保存、不重排 token 装饰；避免受控组件在组合期回写 value。

**F. 多租户越权**

- 详见 §9.4；把「每个查询都带 workspaceId」做成 code review checklist 与测试基线，而不是依赖开发者记忆。

**G. 长文本与渲染**

- 填写态按 block 渲染（不整体 `innerHTML`）；编辑态 CodeMirror 视口渲染；版本详情按需加载，不进入列表响应。

**H. Next.js 部署**

- standalone 产物路径、构建期不连库、`serverExternalPackages`、连接缓存、健康检查超时，逐项见 §8.7。

**I. 时间与时区**

- 数据库统一 UTC；展示用 `Asia/Shanghai`；相对时间基于客户端时钟，超过 7 天显示绝对日期；版本排序以服务端 `createdAt` 为准。

### 11.3 开放问题与已定决策

| ID | 问题 | 选项 | 结论 | 影响 |
| --- | --- | --- | --- | --- |
| Q-00 | 「mongooseDB」是否确指 MongoDB + Mongoose？ | A. 是；B. 其他数据库 | **A，已确认（2026-12-19）** | 决定 §4/§8 全部数据层 |
| Q-01 | MVP 是否要团队协作（多人共享模板库）？ | A. 不做，仅个人空间；B. 做只读成员；C. 做完整协作 | **A**（schema 已预留） | 影响 M1/M3 范围约 +5 人日 |
| Q-02 | 是否要只读分享链接？ | A. MVP 不做；B. M4 做 | **A**（M4 后评估） | 影响路由与权限模型 |
| Q-03 | 是否做公开模板市场？ | A. 不做；B. 只做官方精选；C. 开放 UGC | **A** | 涉及审核、版权、滥用，工作量 +2 周 |
| Q-04 | 是否引入订阅计费？ | A. MVP 不做；B. 早鸟免费 + 后期 | **A** | 影响限流与配额设计 |
| Q-05 | 空位填写值是否跨设备保存？ | A. 只存本地；B. 存服务端 `PromptDraft` | **A**（M3 再升级 B） | 影响数据模型与隐私说明 |
| Q-06 | 历史版本是否可恢复为当前模板？ | A. 不可恢复，点击版本仅在第 3 列**只读预览**；B. 恢复模板；C. 恢复模板 + 当次值 | **A，已确认（2026-12-19）**；第 4 列首行常驻 `latest` | 已按此改写 §3.4.5 / §3.5.3 / §4.5 / §5 |
| Q-07 | 每次复制都建版本，还是同内容去重？ | A. 去重 + 使用次数；B. 每次都建 | **A，已确认（2026-12-19）**：同内容重复存档按内容哈希去重，仅累计 `copyCount` / 使用次数，不新建版本；「仅复制」不计数、不建档、不写 outbox | 影响历史列表噪音与存储 |
| Q-08 | 是否内置 AI 优化/生成提示词？ | A. MVP 不做；B. 接一个模型做「优化建议」 | **A**；B 作为 M5 | 涉及 API Key、费用、隐私 |
| Q-09 | 移动端优先级？ | A. 只读；B. 可填写；C. 完整编辑 | **A** | 影响响应式与交互设计 |
| Q-10 | 是否配置 SMTP（找回密码/验证）？ | A. 暂不；B. 上线前配 | **B**（若公开发布） | 影响账号恢复体验 |
| Q-11 | UI 是否需要英文？ | A. 仅中文；B. 中英 | **A**（文案抽 key 预留） | 影响文案量与字体 |
| Q-12 | 是否要 JSON 导入/导出？ | A. M4 做导出；B. 不做 | **A** | 便于备份与迁移 |
| Q-13 | 默认分类名与默认落点？ | A. 「我的模板/写作/工作」；B. 仅一个「未分类」 | **A** | 影响首次体验 |
| Q-14 | viewer 复制是否产生版本（记在谁名下）？ | A. 允许，记操作者；B. 不允许 | **A** | M3 后团队场景才相关 |

> Q-00、Q-06 与 Q-07 已定，不再改动地基；其余问题若用户不逐项回复，按「结论」列执行。

---

## 12. 总结与下一步

本规划把产品收敛为一个边界清晰的 MVP：**以「固定模板 + 空位」为核心数据结构，用四栏工作台承载「选分类 → 选模板 → 填写/编辑 → 存档并复制 / 仅复制 → 查看版本快照」的闭环**；关键决策是 Block 结构化存储 + `rawTemplate` 文本镜像、版本只由「存档并复制」产生并按内容哈希去重、「仅复制」纯本地不留档、`rev` 乐观锁防并发覆盖、先写剪贴板后存档、Auth.js + Workspace/Membership 的租户模型，以及一套可量化的侘寂视觉 token（纸色 `#F5F3EE`、墨色 `#2A2823`、1px 线、2px 圆角、999px 胶囊主按钮、4px 基线）。

按 2026-12-19 的用户答复，地基已定：数据层采用 **MongoDB + Mongoose**；版本**不提供恢复/回滚**，点击历史版本只把第 3 列临时替换为只读快照，第 4 列首行常驻 `latest` 表示当前模板（`latest` 本身不计版本号）；操作区改为**两个按钮**——「存档并复制」保存模板、建档并复制，「仅复制」只写剪贴板、不保存不建档不计数。因此写入路径只剩一条——「存档并复制」产生不可变版本，模板的修改只经 PATCH 与 `rev` 递增，历史永不被回写。

Q-07 已于 2026-12-19 确认为**同内容按哈希去重**：同内容重复存档只累计 `copyCount` / 使用次数，不新建版本；「仅复制」不计数、不建档、不写 outbox。地基决策已全部闭合，下一步即进入 M0：用 1–2 天搭起脚手架、docker-compose 与四栏骨架，再按 M1 → M2 → M3 → M4 推进；其中 M3 风险最高（解析、并发、剪贴板三件事叠加），建议在 M2 结束前先写好解析与编译函数的单测基线，再动编辑器。

---

## 附录 A：术语表

| 术语 | 含义 |
| --- | --- |
| hard prompt / 固定模板 | 模板中不随每次使用变化的指令部分（角色、任务、约束、输出格式） |
| blank / 空位 | 模板中留给使用者填写的占位，源码写作 `{{key}}` |
| FILL / EDIT | 编辑模式关闭/开启时的两个界面状态 |
| rev | 模板文档的业务版本号，用于乐观锁 |
| versionNo | 一次「存档并复制」产生的不可变快照编号，每模板独立 |
| 存档并复制 | 主按钮：保存模板（如有改动）→ 写剪贴板 → 建档；唯一会产生版本的路径 |
| 仅复制 | 次按钮：只编译并写剪贴板；不保存、不建档、不计数、不触网 |
| latest | 第 4 列首行常驻项，代表当前模板（含未存档的修改）；无 `versionNo`，点击即退出预览 |
| 预览 PREVIEW | 点击历史版本后第 3 列切换到的只读态；只渲染快照，不写模板、不产生版本 |
| workspace | 租户容器；MVP 中每人一个个人空间 |
| 去重 | 编译文本哈希与最新未删除版本一致时，不新增版本，仅累计使用次数 |

