# 人参知识、客户身份与留言

## 统一版块

Blog、博客、knowledge 与人参知识为同一版块，对外只保留人参知识入口。九篇新旧文章的五语正式地址统一为 `/<locale>/knowledge/<slug>/`。旧 `/blog/` 及六篇旧 Blog 路径由 Worker 返回 308，静态构建另保留轻量跳转文件；正式 sitemap 不再收录重复 Blog 页。首页只保留一个文章区。

## 登录与资料

复用现有 Shopify 自定义应用 `Changbaishan Website` 及其已有 `read_customers` 能力，客户资料沿用已有权限；Shopify 发布校验另外要求 `write_app_proxy` 以配置身份回传代理，需商店批准。网站登录经 Shopify 的 `/customer_authentication/login?return_to=...` 建立客户会话，然后使用 `/apps/knowledge-login` 应用代理传回已签名客户 ID。

应用代理设置：prefix `apps`，subpath `knowledge-login`，目标 `https://changbaishanginseng.com/api/auth/shopify-proxy`。验证 HMAC、商店、时间戳、随机 state、浏览器 HttpOnly cookie；代理回传只换取一次性短期 ticket，浏览器回到本站后原子消费 ticket。客户 ID 只能来自有效 Shopify 签名，不能由前端表单指定。通过现有 Admin API 只读取该客户资料。

本站 D1 保存客户 ID、邮箱、Shopify 显示名、公开昵称、首次及最近登录时间。登录不产生营销订阅。默认公开昵称使用名字；没有名字时生成随机 Member 昵称，邮箱不作为默认公开昵称。客户提交留言前可修改公开昵称。网站只保存会话令牌哈希，安全 Cookie 七天到期。Shopify 的订单与账户功能仍由托管客户账户页面提供，本站退出按钮明确表示退出本站。

数据库迁移见 `migrations/0001_community.sql`，为幂等增量建表。生产 Worker 首次访问身份或留言 API 时通过现有 D1 binding 执行同一份建表语句，不依赖本机 Wrangler 登录。失败时不接受身份或留言。`community-schema.mjs` 与 SQL 迁移需同步。

## 留言

总版块及九篇文章均有独立讨论串，不同语言共享同一串。所有人可读；登录后可发表、回复和删除自己的留言。正文最多 2000 字符、公开昵称最多 40 字符且不接受邮箱形式。前端用 textContent 输出纯文本；服务端验证来源、会话、文章、回复对象及所有权。相同用户 nonce 去重。每用户每十分钟最多五次新提交，另有 IP 限流。

后台沿用已有管理员 Bearer 身份，可 `POST /api/admin/comments/<id>/hide` 隐藏留言，不新增对外管理凭据。Shopify 删除/擦除客户通知会清理对应本站资料、会话及级联留言。五语隐私政策已追加说明。

## 检查与运行边界

`npm run build && npm test` 包括真实 SQLite 的登录 state、签名、回放、资料保存、未登录拒绝、跨站拒绝、重复提交、回复、所有权删除、过期与退出回归。单元测试使用伪造的测试商店和假资料，不等于实际用户已成功登录。生产验收必须额外核对真实签名回传、客户资料保存和真实会话留言。

官方参考：
- https://shopify.dev/docs/storefronts/themes/sign-in
- https://shopify.dev/docs/apps/build/online-store/app-proxies/authenticate-app-proxies
