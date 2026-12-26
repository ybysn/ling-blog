---
title: SQL 注入：从原理到防御
slug: sql-injection
date: 2026-11-12
description: 用一个可复现的登录绕过例子讲清 SQL 注入，说明三类利用手法，以及参数化查询与最小权限的正确姿势。
category: 信息安全
tags: [SQL注入, 安全, 数据库]
seeAlso: [xss-and-csrf, password-storage, secrets-management-vault, ssrf-and-request-forgery]
aliases: [SQL 注入, SQLi]
---

把 `' OR '1'='1` 填进密码框就能登进别人的账号，连密码哈希都没派上用场。原因只有一个：用户输入被当成语句的一部分拼接，数据于是被解析成代码。这篇用一个可复现的例子拆开这个过程，说明注入点的位置如何决定危害、三类常见利用手法各自能做什么，以及预编译参数化查询与最小权限为什么是正确姿势，二阶注入又为什么难查。

## 注入是怎么发生的

SQL 注入的根因只有一个：**把用户输入当成了 SQL 语句的一部分来拼接**，导致数据被解析成代码。这和 XSS 的成因是同一类问题——注入。

一个经典的可复现例子：

```java
// 危险写法：字符串拼接
String sql = "SELECT id, name FROM users WHERE name = '" + name
           + "' AND password = '" + password + "'";
Statement st = conn.createStatement();
ResultSet rs = st.executeQuery(sql);
if (rs.next()) { loginSuccess(); }
```

正常输入 `name=ling`、`password=123456` 时，拼出的语句是：

```sql
SELECT id, name FROM users WHERE name = 'ling' AND password = '123456'
```

但攻击者输入 `name=ling`、`password=' OR '1'='1`，语句变成：

```sql
SELECT id, name FROM users WHERE name = 'ling' AND password = '' OR '1'='1'
```

`OR '1'='1'` 恒真，查询返回了用户记录，登录绕过。注意这里连密码哈希都没派上用场——注入绕过了整个校验逻辑。

## 注入点的位置决定危害

不是只有 `WHERE` 条件能注入。任何拼接用户输入的地方都是注入点：

| 注入位置 | 典型危害 |
|---|---|
| `WHERE` 子句 | 绕过认证、拖取数据 |
| `ORDER BY` 列名 | 无法用参数化，必须白名单校验 |
| `LIMIT` 后的数字 | 参数化在部分驱动里支持，需确认 |
| `INSERT` 的列名/表名 | 表名无法参数化，只能白名单 |
| `IN (...)` 列表 | 需动态生成占位符 `?, ?, ?` |
| 存储过程内部拼接 | 同样的规则，别以为存过就安全 |

一个特别常见的坑是 `ORDER BY`：`ORDER BY ?` 在多数驱动里会被当成一个字符串字面量，导致排序失效；很多人就退回字符串拼接，然后被注入。正确做法是白名单映射：

```java
// 白名单映射，不接受任意列名
private static final Map<String, String> SORT_COLUMNS = Map.of(
    "date", "created_at",
    "price", "price",
    "hot", "view_count"
);

String column = SORT_COLUMNS.getOrDefault(sortKey, "created_at");
String sql = "SELECT * FROM products ORDER BY " + column + " LIMIT ?";
```

## 三类常见利用手法

**1. 联合查询（UNION based）。** 在注入点闭合原语句，用 `UNION SELECT` 附加查询，直接把其他表的数据拼到结果集里。

```sql
-- 假设查询返回 2 列
SELECT id, name FROM users WHERE name = '' UNION SELECT username, password FROM admins -- 
```

末尾的 `--` 是注释，把原语句剩下的部分（包括引号和条件）注释掉。列数必须匹配，攻击者先用 `ORDER BY 1,2,3` 试出列数。

**2. 报错注入（Error based）。** 让数据库在错误信息里带出数据，比如 MySQL 的 `extractvalue`、`updatexml`，SQL Server 的 `convert`。

```sql
SELECT * FROM users WHERE id = 1 AND extractvalue(1, concat(0x7e, (SELECT version())));
```

**3. 盲注（Blind）。** 页面不回显数据也不报错，只能通过"真/假"的差异推断。布尔盲注靠 `AND SUBSTRING(...) = 'a'` 逐位猜；时间盲注靠 `AND SLEEP(5)` 判断是否执行。

```sql
-- 布尔盲注：如果第一个字符是 '5'，页面正常，否则页面空
SELECT * FROM users WHERE id = 1 AND SUBSTRING((SELECT version()), 1, 1) = '5'

-- 时间盲注：响应慢 5 秒说明条件为真
SELECT * FROM users WHERE id = 1 AND IF(SUBSTRING((SELECT version()),1,1)='5', SLEEP(5), 0)
```

盲注速度慢但足够自动化，sqlmap 这类工具几秒钟就能跑出结果。

## 防御：预编译参数化查询

这是唯一被广泛验证有效的根本手段。原理是 SQL 语句的**结构**先发给数据库编译，参数值随后单独传输，永远不参与语法解析。所以即使参数里带着引号和 `OR 1=1`，也只是被当成一个字符串值。

```java
// 正确写法：PreparedStatement 参数绑定
String sql = "SELECT id, name FROM users WHERE name = ? AND password_hash = ?";
try (PreparedStatement ps = conn.prepareStatement(sql)) {
    ps.setString(1, name);
    ps.setString(2, sha256(password));
    try (ResultSet rs = ps.executeQuery()) {
        if (rs.next()) { loginSuccess(); }
    }
}
```

几个容易踩的坑：

- **用了 PreparedStatement 但还在拼字符串**，比如 `"WHERE name = '" + name + "'"` 再 `prepareStatement`，这没有防护作用，注入依然成立。
- **MyBatis 的 `${}` 是字符串替换，`#{}` 才是参数绑定**。用 `${}` 拼用户输入等于裸奔。

```xml
<!-- 安全：使用 #{} -->
<select id="findUser" resultType="User">
  SELECT * FROM users WHERE name = #{name}
</select>

<!-- 危险：${} 直接字符串替换，可注入 -->
<select id="findUserUnsafe" resultType="User">
  SELECT * FROM users WHERE name = '${name}'
</select>
```

- **动态表名/列名**无法参数化，必须用白名单。用正则校验"只允许字母数字下划线"也不够，要精确匹配已知集合。
- **`IN` 子句**要动态生成占位符：
  ```java
  String placeholders = ids.stream().map(i -> "?").collect(Collectors.joining(","));
  String sql = "SELECT * FROM orders WHERE id IN (" + placeholders + ")";
  ```

## 防御：其他层次

参数化是核心，但不是全部。纵深防御的几层：

1. **最小权限**。应用连接数据库的账号不要用 root，只给业务需要的表授予 `SELECT/INSERT/UPDATE`，不给 `DROP`、`FILE`、跨库访问。这样即使被注入，损失也被限制。
2. **关闭详细报错**。生产环境不要返回 SQL 异常栈，错误页统一处理。报错注入和"报错帮助调试注入点"都靠这个。
3. **输入校验是辅助，不是替代**。ID 应该是数字就校验数字，能挡住一部分攻击，但不能作为唯一防线——参数化必须做到位。
4. **WAF 是缓解不是根治**。规则匹配容易被注释、编码、大小写变形绕过。
5. **用 ORM 也要清楚它生成了什么**。Hibernate 的 HQL 拼接、JPA 的 `createNativeQuery` 拼字符串、Django 的 `extra()`，都会引入注入。ORM 不自动等于安全。

## 二阶注入：先存进去，后来才被拼

还有一种更隐蔽的形态：第一次请求时输入被正确参数化地存进了数据库，看起来完全安全；但后续某个功能把这条**已存储的数据**取出来当字符串拼进新语句，注入就在第二次发生了。

典型路径：用户注册时把昵称填成 `a' OR '1'='1`，注册接口用参数化插入，没有问题。之后"按昵称批量导出报表"的功能写了 `"SELECT * FROM orders WHERE owner_name = '" + nickname + "'"`，此时这条数据已经不像"用户输入"了，但它依然携带恶意内容。

防御结论是一样的：**参数化要覆盖所有拼 SQL 的地方，不能因为数据来源是"自己数据库"就放松**。数据一旦从不可信输入流转而来，无论中间过了几层存储，都还是不可信数据。

## 注入之后能做什么

讨论危害时不要停在"拖库"。拿到注入点之后，攻击者通常按这个顺序试探：

1. **探测**：数据库类型与版本、当前用户名、当前库名。`SELECT @@version`、`SELECT user()`、`SELECT database()`。
2. **扩展**：`information_schema.tables` / `columns` 列出所有表结构，`GROUP_CONCAT` 拼成一行带走。
3. **提权**：MySQL 的 `INTO OUTFILE` 写 WebShell（前提是 `secure_file_priv` 未限制、目录可写）、SQL Server 的 `xp_cmdshell` 直接执行系统命令。
4. **横向**：读到数据库里其他系统的凭证，或者利用数据库所在机器作为跳板。

所以**最小权限和禁用危险功能**不是可选项：`secure_file_priv`、`FILE` 权限、`xp_cmdshell` 这些开关在生产环境都应该收紧。

## 怎么自查

代码审计时 grep 这几个模式，命中就要人工确认：

```bash
# Java 项目里的高危模式
grep -rn "createStatement\|executeQuery(.*+\|prepareStatement(.*+" --include=*.java .

# MyBatis 里的字符串替换
grep -rn '\${' --include=*.xml src/main/resources/
```

自动化扫描可以用 OWASP ZAP、sqlmap 自测，但**扫描只能发现一部分**，参数化要在写代码时就做到。

最后提醒一点：注入不止 SQL。同一套"数据被当成代码"的模型还适用于命令注入（`Runtime.exec` 拼参数）、LDAP 注入、NoSQL 注入（MongoDB 的 `$where`、`$ne`）。MongoDB 里 `{"password": {"$ne": null}}` 就是经典的绕过手法，对应做法是校验参数类型，拒绝对象类型的输入。

## 参考资料

- OWASP · SQL Injection Prevention Cheat Sheet
- OWASP Top 10 2021 · A03:2021 Injection
- 《SQL 注入攻击与防御》（第 2 版）· Justin Clarke
- MySQL 官方文档：Prepared Statements
