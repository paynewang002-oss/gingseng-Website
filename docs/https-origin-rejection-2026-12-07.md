# HTTP 入口引发结账来源校验失败

## 已确认的请求

用户反馈截图显示 CK-ORIGIN_REJECTED / HTTP 403，时间为北京时间 2026-12-07 13:47:51。

Cloudflare Workers Logs 中找到了同一事件：

- 应用请求编号：95973137-5040-4932-b1c5-698316601266。
- Ray：a6613cec9b8eed39（截图处理节点为 SJC）。
- 版本：2ec3cc18-af68-4cf9-b78e-4017fe6f26d4。
- 实际请求：POST http://changbaishanginseng.com/api/checkout。
- 应用错误：ORIGIN_REJECTED，HTTP 403。

旧日志没有记录原始 Origin 头，不能宣称读到了该头的精确值。请求 URL 使用 HTTP 已由日志确认；以同站 HTTP Origin 复现得到相同错误，而 HTTPS 来源通过了这项校验。

## 复现与根因

修复前，HTTP 首页和商品页直接返回 200，没有升级为 HTTPS。使用同站 HTTP Origin 提交空购物袋返回 ORIGIN_REJECTED / 403；相同空购物袋通过 HTTPS 提交返回 INVALID_CART / 400，说明已通过来源校验并进入参数校验。

Worker 的可信来源只包含 https://changbaishanginseng.com 和 https://www.changbaishanginseng.com。浏览器从 HTTP 页面发起相对路径的结账请求，会因 HTTP 与 HTTPS 来源不一致而被拒绝，尚未调用 Shopify。由此解释了这次失败，以及 HTTPS 访问者可以正常继续的差异。

Cloudflare 后台进一步确认：Always Use HTTPS 原来关闭，Automatic HTTPS Rewrites 原来开启。后者只处理适用的资源链接，不能代替页面入口升级。

## 处理

1. 已在域名 SSL/TLS → Edge Certificates 开启 Always Use HTTPS，刷新控制台后状态仍为开启。它在边缘层覆盖域名的 HTTP 请求，无需让所有静态资源都经过 Worker。
2. Worker 对自身处理到的正式域名 HTTP 请求增加 HTTPS 308 跳转，保留主机、路径和查询参数，作为代码层补充。localhost 开发不受此跳转影响。
3. 保留 HTTPS 来源白名单，不放行 HTTP、null、缺失或无关的 Origin。
4. 来源拒绝日志补充 requestScheme 和 sourceOriginKind 分类，不记录完整 Origin、Referer、IP 或客户资料，方便区分未来的类似错误。

已经打开的旧 HTTP 标签页需要关闭后重新访问安全链接。浏览器的 HTTP 与 HTTPS 本地购物袋存储相互独立，重开后可能需要重新加入商品；没有通过查询参数传递原购物袋或客户信息。旧 HTTP POST 的自动重定向不能代替从 HTTPS 页面重新发起结账。

## 验证

本地回归覆盖：正式主域名及 www 的 HTTP 页面/API 升级、路径和查询参数保留、HTTP/opaque/缺失/仿冒来源仍拒绝、两个正式 HTTPS 来源正常结账、本地 HTTP 开发正常。另按截图中的商品组合进行线上结账链接验证，不提交订单或付款。

今后分享官网链接统一使用 https://changbaishanginseng.com/。
