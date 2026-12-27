import type { Book } from '@/lib/books';

/** 《Web 应用安全》：从信任边界出发组织防护、验证与授权。 */
export const webApplicationSecurityBook: Book = {
  slug: 'web-application-security',
  title: 'Web 应用安全',
  subtitle: '密码学、身份与输入边界：Web 系统的威胁建模和分层防护',
  category: '信息安全',
  audience:
    '适合具备 Web 开发、HTTP 和数据库基础的读者。建议先理解密码学原语能提供的性质，再进入身份认证和输入处理；隔离与供应链部分需要基本的 Linux 和软件交付知识。示例用于解释受控环境中的防护原理，实际测试须限于自有系统或明确授权范围。',
  preface: [
    'Web 应用接收不可信输入，代表不同身份访问资源，并通过网络与浏览器、数据库和第三方服务协作。安全设计的起点是标出信任边界：哪些数据可以被用户控制，哪一个组件负责认证和授权，某项秘密能访问什么，以及错误处理是否会泄露信息。',
    '本书先讨论哈希、加密与口令存储，再进入令牌、授权和传输校验，随后分析注入、请求伪造、反序列化与竞态条件，最后讨论拒绝服务、隔离、秘密和供应链。章节按安全性质与失效机制组织，而不是把工具命令当作防护本身。',
    '密码学原语、框架过滤器和网关规则都不能脱离上下文提供绝对安全。编码必须结合输出位置，签名必须结合声明校验，授权必须在每一次资源访问时执行，输入过滤也不能替代参数化查询与网络隔离。本书强调可验证的防护条件和残余风险，示例不构成对未授权系统的操作指引。',
  ],
  references: [
    { title: 'The Web Application Hacker’s Handbook, 2nd ed.', author: 'Dafydd Stuttard, Marcus Pinto', note: 'Web 威胁模型、输入处理与会话安全的经典参考' },
    { title: 'Cryptography Engineering', author: 'Niels Ferguson, Bruce Schneier, Tadayoshi Kohno', note: '密码学协议、实现与工程误用' },
    { title: 'OWASP Application Security Verification Standard', author: 'OWASP', note: '可验证的应用安全控制要求' },
    { title: 'RFC 6749、RFC 6750、OpenID Connect Core 1.0', author: 'IETF / OpenID Foundation', note: 'OAuth 2.0、Bearer Token 与 OIDC 的规范来源' },
    { title: 'OWASP Cheat Sheet Series 与 CWE', author: 'OWASP / MITRE', note: '注入、认证、秘密管理及弱点的防护参考' },
  ],
  parts: [
    {
      title: '第一部分 密码学与秘密',
      subtitle: '完整性、机密性、口令与密钥生命周期',
      chapters: [
        { slug: 'hash-and-hmac', title: '哈希与 HMAC：不同安全性质的边界' },
        { slug: 'symmetric-asymmetric-crypto', title: '对称加密与非对称密码' },
        { slug: 'password-storage', title: '口令存储：盐、慢哈希与成本参数' },
        { slug: 'secrets-management-vault', title: '秘密管理与动态凭证' },
      ],
    },
    {
      title: '第二部分 身份与会话',
      subtitle: '认证、授权、签名令牌与传输信任',
      chapters: [
        { slug: 'oauth2-oidc', title: 'OAuth 2.0 与 OIDC：授权和认证' },
        { slug: 'jwt-attacks-and-best-practice', title: 'JWT：签名验证、声明与存储' },
        { slug: 'tls-pitfalls-cert-validation', title: 'TLS 客户端的证书与身份校验' },
      ],
    },
    {
      title: '第三部分 输入与执行边界',
      subtitle: '代码、数据、请求来源与操作原子性',
      chapters: [
        { slug: 'xss-and-csrf', title: 'XSS 与 CSRF：浏览器中的两类信任混淆' },
        { slug: 'cors-explained', title: '跨域资源共享与浏览器的读取边界' },
        { slug: 'sql-injection', title: 'SQL 注入与参数化查询' },
        { slug: 'ssrf-and-request-forgery', title: '服务端请求伪造与目的地控制' },
        { slug: 'deserialization-vulnerability', title: '反序列化与对象构造边界' },
        { slug: 'race-condition-and-toctou', title: '竞态条件与 TOCTOU' },
      ],
    },
    {
      title: '第四部分 隔离与韧性',
      subtitle: '限制权限、缩减信任与控制失效范围',
      chapters: [
        { slug: 'privilege-escalation-linux', title: 'Linux 权限边界与提权防护' },
        { slug: 'sandbox-and-isolation', title: '沙箱与隔离：命名空间和系统调用边界' },
        { slug: 'ddos-and-ratelimit-defense', title: '拒绝服务与分层流量防护' },
        { slug: 'supply-chain-security-sbom', title: '软件供应链、SBOM 与构建溯源' },
      ],
    },
  ],
};
