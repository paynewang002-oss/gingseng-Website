# 结账失败反馈说明

本次改动基于用户要求：根据实际失败环节显示不同提示，方便通过截图排查；浏览器建议覆盖 Windows、Android、iPhone 等设备，不突出特定浏览器。

## 如何看反馈截图

提示包含三部分：对应失败情况的说明与建议、客服邮箱、反馈信息。例如：

> 等待结账服务响应超时。请稍后重试，或更换网络后再试。
>
> 如需帮助，请将本提示截图发送至 service@changbaishanginseng.com。
>
> 反馈信息：CK-SHOP_TIMEOUT · HTTP 504 · ID … · Ray … · 2026-12-07T…Z

`CK-` 后是错误代码；`HTTP` 是官网接口响应状态；`ID` 是服务器生成的请求编号；`Ray` 是 Cloudflare 请求编号；末尾是客户端记录的 UTC 时间。没有收到服务器响应时，部分编号不会出现。不要据客户端时间单独推断精确服务器时刻。

前端不展示后端原始异常、Shopify 原始消息或任何结账链接。后端不把上游内部状态直接暴露给顾客。

## 错误代码对应表

| 代码（省略 CK-） | 已观察到的情况 | 排查方向 |
|---|---|---|
| OFFLINE / NETWORK_ERROR | 浏览器报告离线，或向官网请求结账时发生连接异常 | 核对用户网络、App 内浏览器、拦截工具及访问线路；不能仅据此断言 Shopify 不可达 |
| CLIENT_TIMEOUT | 官网结账请求在客户端等待超过 25 秒 | 结合当时 Ray、服务器日志判断请求是否到达和是否已创建购物车 |
| REQUEST_BLOCKED / EDGE_CHALLENGE | 官网请求返回未分类的 403，或明确带有 Cloudflare challenge 标记 | 根据 Ray 核对安全事件；不会把普通 403 自动写成某条规则误拦 |
| ORIGIN_REJECTED | 官网没有接受请求的 Origin | 从正式官网重新打开页面，核对浏览器请求来源 |
| RATE_LIMITED | 本站同一 IP 十分钟固定窗口内超过 30 次创建请求；无 JSON 的 429 也归入请求限流提示 | 避免连续点击；有服务器 ID 时可对应日志确认本地限流；只有 HTTP 429 时还需判断是边缘层还是应用层 |
| SHOP_RATE_LIMITED | Shopify 返回 HTTP 429，或 HTTP 200 内含 GraphQL THROTTLED | 检查 Shopify 调用、流量及买家识别；不要仅凭 HTTP 200 认为成功 |
| SHOP_REQUEST_BLOCKED | Shopify 返回 403 或 430 | 核对上游安全拒绝及调用方式；与用户直接访问 Shopify 失败分别判断 |
| SHOP_TIMEOUT | 服务器等待 Shopify 响应超时 | 检查服务器至 Shopify 的连接与上游状态 |
| SHOP_CONNECTION_FAILED | 服务器请求 Shopify 时发生连接异常 | 检查服务器出口和 Shopify 服务；不能归因为顾客浏览器 |
| SHOP_AUTH_ERROR / SHOP_NOT_CONNECTED / SHOP_INACTIVE / SERVICE_CONFIGURATION | 对应认证、连接配置或店铺状态异常 | 由运营方核对相关配置和权限 |
| CHECKOUT_NOT_READY | 官网结账开关或必要的连接配置尚未就绪 | 核对生产环境设置 |
| CATALOG_NOT_READY | 前端未获得可结账的实时商品目录 | 核对商品接口、重载页面 |
| INVALID_CART / CART_UNAVAILABLE | 购物袋参数无效，或 Shopify 未接受商品、规格或数量 | 核对具体商品、规格、数量；提示不会直接断言缺货 |
| CART_CHANGED | Shopify 实际接受的商品或数量与请求不一致 | 刷新并核对购物袋，确认商品可售情况 |
| CHECKOUT_STORAGE_ERROR / STORAGE_UNAVAILABLE | 结账限流检查所需的数据库不可用或查询失败 | 检查 D1 绑定、额度与运行状态 |
| INVALID_RESPONSE / SHOP_RESPONSE_INVALID / CHECKOUT_URL_INVALID | 浏览器收到的响应、Shopify 数据或结账链接无法识别或校验 | 根据服务器编号定位数据异常；不会展示原始响应 |
| INVALID_CURRENCY / INVALID_CONSENT / INVALID_JSON / JSON_REQUIRED / BODY_TOO_LARGE | 官网验证请求信息时失败 | 重新加载页面，核对前端版本和请求格式 |
| REDIRECT_FAILED | 已取得链接，但执行浏览器跳转时抛出异常 | 核对 App 内浏览器等导航限制 |
| SHOP_UNAVAILABLE / SERVICE_UNAVAILABLE / HTTP_ERROR / CHECKOUT_FAILED | 已遇到其他服务错误，或证据不足以细分 | 保留编号并进一步查证，不把推测写成结论 |

## 日志与边界

Worker 对自己处理到的结账失败记录 `checkout_failed` 事件，含请求编号、错误代码、HTTP 状态及可用的安全上游状态、请求编号、错误枚举。不记录请求体、用户邮箱、IP、密钥、购物车内容、结账链接或原始上游消息。

wrangler.jsonc 配置了 Workers Logs，并关闭通用 invocation logs。配置随 Worker 发布生效。日志保留与采样仍受 Cloudflare 套餐和平台限制。用截图中的 `ID` 查询 `requestId` 即可关联应用记录；使用 `Ray` 查询边缘安全事件。被 Cloudflare 在 Worker 前拦截的请求不会产生本应用的错误日志。

跳转完成后，新打开的 Shopify 域名是否加载成功，官网无法跨域监听。`REDIRECT_FAILED` 只用于执行跳转时实际抛出异常，不能用来检测跳转后出现的网络错误页。

本次没有自动重试创建购物车，也没有修改支付方式、配送、库存或安全规则。错误分类本身不能保证消除原有故障。

## 验证

`npm test` 使用本地模拟验证 Shopify 430、429、GraphQL THROTTLED、超时、数据库故障、商品拒绝、参数错误、HTML 拦截响应、浏览器连接异常、跳转异常和正常结账。不会向真实 Shopify 创建订单或购物车。

五种语言的全部分类文案由 content/checkout-ui.mjs 提供，并由构建过程写入页面。

实现参考：[Shopify 响应与错误代码](https://shopify.dev/docs/api/usage/response-codes)、[Cloudflare Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)。
