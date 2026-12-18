# 前端界面设计规范

适用于管理后台（桌面为主，兼顾移动端抽屉）。写页面前先读本文件；提交前按第 5 节在真实浏览器验收。

## 1. 布局与信息层级
- 不套盒：禁止卡片里再嵌卡片、禁止多余的边框和分隔线。
- 不加标语、副标题、二级标签或解释界面的文字；功能说明（如配置帮助）保留，但同一信息只出现一次。
- 用对齐和留白分层，不用文字和线条解释结构。

## 2. 视觉、色彩与留白
- 整体参照 Apple 官网的极简风格。
- 配色 90:10：九成面积为中性黑白灰，一成用单一强调色标记核心操作或关键状态。
- 不使用渐变（数据图表的填充渐变除外）、高饱和色、霓虹色和复杂阴影；浮层靠背景色 + 边框区分层级。
- 类型/分类徽章一律用中性色（`border-border/60 bg-muted/40 text-foreground`）；只有成功/警告/危险等语义状态才允许彩色，且不得滥用。统计卡图标底色统一为 `bg-primary/10 text-primary`，头像不再按邮箱 hash 生成彩色。
- 色板为纯中性灰阶：`--foreground: 0 0% 4%`、`--muted-foreground: 0 0% 41.6%`（= #6A6A6A）、`--primary: 0 0% 9.4%`（= #181818）、`--border/--input: 0 0% 90%`；深色主题同样为灰阶。语义色仅限 destructive（红）、success（绿）、warning（琥珀）。
- 字重与明度对比：标题更粗更深，正文更细更浅。
- 留白取常规网页的 1.5 倍，宁可留空，不要填满。

## 3. 字体、网格与图标
- 字体：规范建议使用 Geist；本项目中文界面使用 HarmonyOS Sans SC（合理例外，保持不变）。
- 字号字重：标题 18px / 600–700（页面大标题可更大）；正文 16px 或 14px / 400–500。禁止 `text-xs`（12px）、`text-[10px]`、`text-[11px]`，图表轴标签与 tooltip 同样不低于 14px。
- 文字色：主文本 #181818，次文本 #6A6A6A（由 `--foreground` / `--muted-foreground` 提供）。
- 间距网格：所有间距均为 4px 的整数倍，不允许 0.5 步进（2/6/10/14px 等）。
- 圆角统一按组件层级取值（8 / 12 / 16 / 24px），新代码不再使用 bare `rounded` 或 `rounded-sm`：
  - `rounded-full`：头像、开关、进度条、状态圆点等圆形元素。
  - `rounded-md`（8px）：按钮、输入框、文本域、下拉触发器、徽章、菜单项、Tab 项、行内代码与 kbd、卡片/弹窗内的分组小块、消息气泡尾角。
  - `rounded-lg`（12px）：卡片、页面表格/列表面板、Popover/Select/Dropdown/Command/Tooltip 浮层、TabsList/分页/分段控件容器、36–48px 图标底。
  - `rounded-xl`（16px）：桌面端 Dialog 模态框、聊天消息气泡主体。
  - `rounded-2xl`（24px）：登录页品牌大卡片。
  - 移动端全屏 Dialog 用 `rounded-none`；骨架屏圆角与所替代元素保持一致。
- 图标：规范建议使用 Reicon（18px 字形、1.5px 描边、24×24 透明框）；本项目沿用 lucide-react，但描边统一为 1.5px（见 `index.css`），尺寸收敛到 8/12/16/20/28px。

## 4. 交互与桌面菜单
- 按意图显示控件：所有表格行的次要操作默认隐藏（`md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100`），hover / focus 时才出现；移动端无 hover，保持常显。
- 桌面多级菜单需同时实现打开延时、关闭延时和安全三角形；当前侧边栏为单级导航，暂不涉及。若新增二级菜单必须补齐。
- 浮层叠加：Radix 弹窗/抽屉/菜单统一 `z-50`，靠打开顺序层叠；sonner 提示 z 极高但本体 `pointer-events: none`，仅关闭/操作按钮可点（`index.css`）。
- 点击 sonner 提示的按钮不得连带关闭 Radix 弹窗：`DialogContent` / `SheetContent` 已在 `onPointerDownOutside` / `onInteractOutside` 中拦截（见 `isSonnerInteraction`）。新增模态浮层时必须沿用。
- 隐藏的行操作要同时 `pointer-events: none`，避免点到看不见的按钮；下拉打开期间靠 `has-[[data-state=open]]` 保持可见可点。

## 5. 渲染验收
- 以浏览器真实渲染结果为准，不以代码里的计算值为准。
- 写完后用 `bun run dev:mock` 打开页面，检查对齐、换行、留白和重叠；确认无误后再提交。
- 本机可用 `/usr/bin/chromium` 配合 Playwright 截图（无需下载浏览器）。
