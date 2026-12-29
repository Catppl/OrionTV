# OrionTV「热门内容」接口兼容性修复计划

状态：已实施，客户端修改与 Android release 构建已完成  
范围：只修改 OrionTV 客户端，不修改、不部署 MoonTV/LunaTV 服务端。

## 1. 问题描述

使用 MoonTV 服务登录 OrionTV 后，首页的「热门剧集」（用户反馈为「热门搜索」）显示：

> 服务器内部错误，请联系管理员

同一个 MoonTV 服务通过网页登录后，可以正常看到热门内容。

## 2. 当前实现与初步原因

当前客户端没有独立的「热门搜索」接口；首页的「热门剧集」实际是豆瓣热门内容请求：

- `stores/homeStore.ts` 将分类配置为 `type: "tv", tag: "热门"`。
- `services/api.ts` 请求 `/api/douban?type=tv&tag=热门&pageSize=20&pageStart=0`。
- MoonTV/LunaTV 当前网页首页使用的是分类接口和豆瓣 CDN 配置；网页默认通常走 `cmliussss-cdn-tencent` 或其他代理，而不是直接请求豆瓣。
- 服务端 `/api/douban` 路由会直接请求 `movie.douban.com/j/search_subjects`。当服务端访问豆瓣被限制、返回非 JSON、超时或接口格式变化时，会返回 HTTP 500。
- OrionTV 的 API 层把所有非 2xx 响应转换为 `HTTP error! status: 500`，首页再统一显示「服务器内部错误」，因此当前提示无法反映真正的上游错误。

因此，最可能的根因是：**网页端和 OrionTV 使用了不同的豆瓣数据路径，网页走代理/CDN 能成功，OrionTV 走服务端直连豆瓣的旧接口失败。**

另有一个需要一并检查的次要问题：客户端会保存 `Set-Cookie`，但后续请求没有明确使用保存的 Cookie，也没有统一设置 `credentials: "include"`。这可能造成会话请求不一致，通常表现为 401，而不是本次看到的 500。

## 3. 客户端-only 修复策略

### 3.1 使用与网页一致的豆瓣数据格式

在 `services/api.ts` 增加客户端豆瓣数据访问层，统一输出当前 `DoubanResponse` 格式：

```ts
{
  code: 200,
  message: "获取成功",
  list: []
}
```

客户端优先使用网页端对应的豆瓣 CDN 请求：

- 电视剧：`m.douban.cmliussss.net` 的 `recent_hot/tv` 接口。
- 电影：`m.douban.cmliussss.net` 的 `recent_hot/movie` 接口。
- 如果 CDN 请求失败，再尝试 MoonTV 的 `/api/douban/categories` 或现有 `/api/douban` 接口。

这样不需要修改 MoonTV 服务端，即使服务端无法直接访问豆瓣，客户端仍可走与网页类似的 CDN 路径。

### 3.2 兼容不同 MoonTV 版本

客户端应按以下顺序处理：

1. 请求配置的豆瓣 CDN，成功后直接返回标准化数据。
2. CDN 不可用时尝试 `/api/douban/categories`，适配新版 MoonTV/LunaTV。
3. 分类接口不存在或失败时回退到现有 `/api/douban`，兼容旧版 MoonTV。
4. 所有路径失败后显示「豆瓣数据源暂时不可用」，不要显示成 MoonTV 主服务故障。

回退逻辑需要避免重复请求过多，单次页面加载最多尝试每种路径一次，并设置超时和取消请求。

### 3.3 完善客户端 Cookie 处理

在 `services/api.ts` 和认证流程中：

- 统一设置 `credentials: "include"`。
- 登录成功后使用 Cookie 管理器或明确的 Cookie 请求策略保存会话。
- 自动登录和 401 重试时，确保重试请求使用新 Cookie。
- 切换服务器地址时清理旧 Cookie，避免不同 MoonTV 实例之间串用会话。

该部分只修改 OrionTV，不要求 MoonTV 服务端改变认证接口。

### 3.4 保留真实错误信息

修改 `_fetch()` 的错误处理，使错误对象保留 HTTP 状态码、服务端返回的 `error/details`，以及网络、超时和 JSON 解析错误。

首页根据错误类型显示：

- 401：认证失效，请重新登录。
- 403：当前账号没有访问权限。
- 404：当前 MoonTV 版本不支持该接口。
- 豆瓣 CDN/上游失败：豆瓣数据源暂时不可用。
- MoonTV API 失败：MoonTV 接口暂时不可用。

### 3.5 OrionTV 适配新版分类接口

将首页热门内容从旧的：

```text
/api/douban?type=tv&tag=热门&pageSize=20&pageStart=0
```

改为新版分类接口，例如：

```text
/api/douban/categories?kind=tv&category=tv&type=tv&limit=20&start=0
```

电影、电视剧和综艺分别使用 MoonTV 网页端对应的 `kind/category/type` 参数。

客户端应优先使用网页端对应的分类参数和响应格式；如果服务端分类接口仍然失败，则按 3.1 的 CDN 回退策略处理。

## 4. 计划修改文件

### OrionTV 客户端

- `services/api.ts`
  - 增加分类接口方法。
  - 统一 Cookie/credentials 处理。
  - 保留 HTTP 响应体和状态码。
- `stores/homeStore.ts`
  - 将热门内容请求切换到兼容接口。
  - 对豆瓣数据源错误使用独立错误类型或明确提示。
- `stores/settingsStore.ts` / `stores/authStore.ts`
  - 复核登录后 Cookie 保存、恢复和请求携带流程。
- 必要时新增 API 单元测试，覆盖 200、401、403、404、500 和非法 JSON 响应。

不会修改 MoonTV/LunaTV 仓库、服务端路由、服务端配置或部署文件。

## 5. 实施步骤

1. 在网页开发者工具中确认网页实际使用的豆瓣 CDN、接口路径和响应格式。
2. 在 OrionTV 中抽象豆瓣数据源方法，统一参数和返回类型。
3. 实现豆瓣 CDN 请求，并转换 `items`/`subjects` 两种响应格式。
4. 实现 `/api/douban/categories` 和旧 `/api/douban` 的兼容回退。
5. 修改首页热门内容调用新的兼容方法。
6. 完善 Cookie、401 重试和错误响应解析。
7. 增加 API 单元测试，并使用实际 MoonTV 服务验证登录、热门内容、分页和退出登录。

## 6. 验证计划

### API 验证

- 登录成功后，热门内容请求返回 HTTP 200。
- 返回 JSON 包含 `code` 和 `list`，且 `list` 可以为空但不能触发解析异常。
- 豆瓣 CDN 和 MoonTV 接口都不可用时，客户端显示明确的数据源错误，不显示误导性的主服务器故障。
- Cookie 过期后，自动重新登录并成功重试一次。

### 客户端验证

- 首页「热门剧集」可以加载内容。
- 电视剧、电影、综艺分类均可正常切换。
- 下拉/滚动分页不会重复加载或陷入无限请求。
- 未登录、登录失败、服务端 401、上游 500 的提示分别正确。

### 回归验证

- 搜索、播放、收藏、播放记录和退出登录不受影响。
- `yarn lint` 通过。
- 相关 Jest 测试通过。
- `yarn typecheck` 不新增错误。
- 不需要修改或重新部署 MoonTV/LunaTV 服务端。

## 7. 验收标准

满足以下条件即可认为修复完成：

1. 同一个 MoonTV 服务在网页和 OrionTV 中都能显示热门内容。
2. OrionTV 不再只依赖 MoonTV 服务端直连豆瓣这一条路径。
3. 客户端能兼容新版分类接口和旧版豆瓣接口。
4. 登录后的后续 API 请求能够稳定使用有效会话。
5. 豆瓣上游失败时，提示准确指向豆瓣数据源，而不是笼统显示 MoonTV 服务器故障。
6. MoonTV/LunaTV 服务端代码和配置无需任何改动。

## 8. 待 review 决策

- 是否接受客户端直接访问 `m.douban.cmliussss.net` 作为首选路径？
- 是否需要把 CDN 地址做成 OrionTV 设置项，以便未来替换代理？
- 如果用户所在网络无法访问该 CDN，是否只保留 MoonTV API 回退，还是允许配置自定义豆瓣代理地址？

