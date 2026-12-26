import type { Book } from '@/lib/books';

/** 《计算机网络》：以自顶向下的阅读顺序组织，机制分析结合 RFC 与抓包。 */
export const computerNetworksBook: Book = {
  slug: 'computer-networks',
  title: '计算机网络',
  subtitle: '从应用协议到分组交换：互联网的分层、传输与互联',
  category: '网络与协议',
  audience:
    '适合具备基本计算机系统知识的读者。可以从应用层开始按本书顺序阅读，也可先读第一部分的分层与分组交换，再按兴趣进入传输层和网络层。阅读协议章节时，配合报文格式、状态迁移与抓包记录，而不是只记端口号。',
  preface: [
    '计算机网络把通信拆成一组彼此协作的问题：如何命名主机和进程，如何跨越许多独立网络转发分组，如何在不可靠的信道上提供可靠的字节流，又如何让应用以统一的接口使用这些能力。分层不是背诵层次名称，而是理解每层向上一层作出的承诺及其无法保证的事情。',
    '本书采用自顶向下的组织方式：从 HTTP、DNS 等日常应用出发，经可靠传输与拥塞控制，进入路由、寻址和链路，最后回到安全与系统观测。协议演进放在机制之后讨论，由此可以解释 HTTP/2、QUIC 和 HTTP/3 为何改变传输层的传统分工。',
    '协议字段、状态和行为以 RFC 为准，Linux 与浏览器示例用于观察而不是替代规范。安全相关章节讨论协议防护和部署边界，要求读者在自己有权管理的网络与系统中进行验证。',
  ],
  references: [
    { title: 'Computer Networking: A Top-Down Approach, 8th ed.', author: 'James F. Kurose, Keith W. Ross', note: '自顶向下的章节顺序与核心问题组织' },
    { title: 'Computer Networks, 6th ed.', author: 'Andrew S. Tanenbaum, Nick Feamster, David Wetherall', note: '分层、链路与物理介质的系统参考' },
    { title: 'TCP/IP Illustrated, Volume 1, 2nd ed.', author: 'Kevin R. Fall, W. Richard Stevens', note: 'TCP/IP 协议行为与报文分析' },
    { title: 'RFC Editor', author: 'Internet Engineering Task Force', note: 'HTTP、TCP、IP、DNS、TLS 等协议的规范原文；rfc-editor.org' },
    { title: 'Wireshark User’s Guide 与 tcpdump(1)', author: 'Wireshark / The Tcpdump Group', note: '分组捕获与分析的实验参考' },
  ],
  parts: [
    {
      title: '第一部分 网络与应用',
      subtitle: '分层、进程通信与常见应用协议',
      chapters: [
        { slug: 'network-layers-osi-tcpip', title: '网络分层与分组交换' },
        { slug: 'socket-programming', title: '套接字：进程使用网络的接口' },
        { slug: 'http-versions', title: 'HTTP 的演进：从持久连接到多路复用' },
        { slug: 'http-caching', title: 'Web 缓存：新鲜度、验证与一致性' },
        { slug: 'dns-resolution', title: 'DNS：名称解析、层级与缓存' },
        { slug: 'smtp-imap-email-protocols', title: '电子邮件：SMTP、POP3 与 IMAP' },
        { slug: 'cdn-and-p2p', title: '内容分发：CDN 与对等网络' },
      ],
    },
    {
      title: '第二部分 传输层',
      subtitle: '多路分解、可靠传输、流量与拥塞控制',
      chapters: [
        { slug: 'reliable-transfer-sliding-window', title: '可靠数据传输：确认、重传与滑动窗口' },
        { slug: 'tcp-handshake-and-teardown', title: 'TCP 连接管理：建立、终止与状态迁移' },
        { slug: 'congestion-control', title: '拥塞控制：从慢启动到拥塞避免' },
        { slug: 'bbr-and-cubic-congestion', title: 'CUBIC 与 BBR：两类拥塞信号' },
        { slug: 'tcp-bufferbloat-and-tuning', title: '带宽时延积与缓冲区膨胀' },
        { slug: 'websocket-vs-sse', title: '实时应用：长轮询、SSE 与 WebSocket' },
      ],
    },
    {
      title: '第三部分 网络层',
      subtitle: '寻址、路由与自治系统之间的互联',
      chapters: [
        { slug: 'ip-addressing-cidr', title: 'IP 寻址、子网与无分类编址' },
        { slug: 'nat-dhcp-icmp', title: '地址转换、动态配置与 ICMP' },
        { slug: 'ipv6-address-and-ndp', title: 'IPv6：地址结构与邻居发现' },
        { slug: 'routing-algorithms', title: '路由选择：链路状态与距离向量' },
        { slug: 'bgp-and-as', title: '边界网关协议与自治系统' },
      ],
    },
    {
      title: '第四部分 链路与物理介质',
      subtitle: '成帧、差错检测、交换与比特传输',
      chapters: [
        { slug: 'data-link-layer-crc', title: '数据链路层：成帧、差错检测与 CRC' },
        { slug: 'ethernet-switch-arp', title: '以太网、交换机与 ARP' },
        { slug: 'physical-layer-encoding', title: '物理层：编码、调制与信道容量' },
      ],
    },
    {
      title: '第五部分 传输演进与安全',
      subtitle: '新型传输、身份认证与名称安全',
      chapters: [
        { slug: 'http2-frame-and-multiplexing', title: 'HTTP/2：帧、流与头部压缩' },
        { slug: 'quic-protocol-details', title: 'QUIC：在用户态重组传输能力' },
        { slug: 'tls-handshake', title: 'TLS 握手：密钥建立与身份验证' },
        { slug: 'tls-certificates-and-ca', title: '数字证书与公开密钥基础设施' },
        { slug: 'dnssec-and-doh', title: 'DNSSEC、DoH 与 DoT：真实性和保密性' },
        { slug: 'wireguard-vpn-protocol', title: 'WireGuard：网络层加密隧道' },
      ],
    },
  ],
  appendix: [
    { slug: 'network-troubleshooting-tools', title: '附录 A 分层网络观测与排障' },
    { slug: 'proxy-explained', title: '附录 B 正向代理与反向代理' },
    { slug: 'proxy-protocol-and-l4-l7', title: '附录 C 四层与七层转发及 PROXY protocol' },
    { slug: 'arp-spoofing-and-mitm', title: '附录 D ARP 欺骗与链路层防护' },
  ],
};
