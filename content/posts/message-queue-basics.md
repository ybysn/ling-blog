---
title: 消息队列：解耦、削峰与可靠性投递
slug: message-queue-basics
date: 2026-11-10
description: 消息队列解决的三个问题、消息丢失的三个环节、重复消费与顺序性，以及死信队列与幂等设计。
category: 系统设计
tags: [消息队列, 分布式, 系统设计]
---

峰值请求涌进来的那一刻，订单系统只吃得下很小一部分，中间加一层队列就把压力摊平了。但消息队列真正难的地方不在解耦与削峰，而在一条消息从发出到消费之间可能丢在哪三段、重复了怎么办、顺序要不要保证。这些可靠性问题要逐段拆开，死信队列、堆积处理与选型也在其中。

## 为什么要引入消息队列

消息队列不是"看起来架构更高级"的装饰，它解决的是三个具体的工程问题。

**解耦。** 下单成功后要通知库存、发券、发短信、写报表。如果下单接口里同步调用这四个服务，任何一个挂了都会影响下单，新增一个下游就要改一次代码。改成发一条"订单已创建"的消息，下游各自订阅，下单接口只依赖 MQ 一个组件。

**削峰。** 秒杀 10 万 QPS 打进来，订单系统只能处理 2000 QPS。中间加一层队列，请求先写进队列立刻返回，消费者按自己的节奏拉取，把 10 万的压力摊平成 2000 的持续处理。前提是峰值可以延迟处理——下单不能延迟，但发短信、算积分可以。

**异步。** 用户注册后要发欢迎邮件、初始化积分账户、同步到数据仓库，这些都不需要在响应里等。主流程只做必须同步的事。

## 核心模型

| 概念 | 含义 | Kafka 对应 | RabbitMQ 对应 |
|---|---|---|---|
| 主题 | 消息的逻辑分类 | Topic | Exchange + Queue |
| 分区/队列 | 并行与顺序的最小单位 | Partition | Queue |
| 消费者组 | 一组消费者协作消费 | Consumer Group | Consumer |
| 位点 | 消费进度 | Offset | Delivery Tag / ack |
| 堆积 | 未消费的消息量 | Lag | Queue Depth |

拉模型（Kafka、RocketMQ）由消费者主动拉取，消费者可以自己控制速率，慢下来时消息在 broker 堆积而不是压垮消费者。推模型（RabbitMQ 默认）由 broker 推给消费者，实时性好，但需要靠 prefetch 限流。

## 消息丢失的三个环节

"消息丢了"听起来是单一问题，实际要拆成三段分别排查。

**1. 生产者到 broker。** 发送请求发出去了，但网络抖动或 broker 写盘失败，生产者不知道。

```java
// Kafka：必须等所有同步副本确认，才算发送成功
Properties props = new Properties();
props.put("acks", "all");                       // 而不是默认的 acks=1
props.put("retries", 3);
props.put("enable.idempotence", true);          // 重试导致的重复由 broker 去重
props.put("delivery.timeout.ms", 30000);
KafkaProducer<String, String> producer = new KafkaProducer<>(props);

producer.send(new ProducerRecord<>("order-created", orderId, payload),
    (metadata, e) -> {
        if (e != null) {
            log.error("send failed, orderId={}", orderId, e);   // 落本地表补偿
        }
    });
```

坑：`acks=1` 时 leader 写完就返回，如果 leader 在同步给 follower 前宕机，消息就丢了。`acks=all` 配合 `min.insync.replicas=2` 才安全。

**2. broker 自身。** 消息在内存里还没落盘就宕机。Kafka 靠多副本（`replication.factor >= 3`）保证，RabbitMQ 需要队列和消息都声明持久化（`durable=true`、`deliveryMode=2`）。只开持久化不做副本，磁盘坏了照样丢。

**3. 消费者。** 最常见的丢法：消息一拿到就自动 ack，业务处理到一半抛异常，消息已经确认过了，broker 不会再投。

```java
// RabbitMQ：手动 ack，处理成功再确认
channel.basicConsume("order-queue", false, (tag, delivery) -> {
    try {
        handle(new String(delivery.getBody(), StandardCharsets.UTF_8));
        channel.basicAck(delivery.getEnvelope().getDeliveryTag(), false);
    } catch (Exception e) {
        // 处理失败：拒绝并重新入队（注意死循环，见下文）
        channel.basicNack(delivery.getEnvelope().getDeliveryTag(), false, true);
    }
}, tag -> {});
```

一个折中方案是"先入库再 ack"：把消息体写入本地消息表，成功即 ack，后续业务从表里读。这样即使业务失败也能靠定时任务重试，避免消息丢失。

## 重复消费与幂等

几乎所有的可靠性配置都会带来重复：`acks=all` 加重试，可能投两次；消费者处理完但 ack 前宕机，消息会被重新投递。所以**"至少一次"是默认保证，"恰好一次"需要额外成本**（事务或幂等）。

幂等的常见做法：

1. **唯一键去重**。消息带一个全局唯一的 `messageId`，消费前插一张去重表，主键冲突就跳过。
2. **业务状态机**。订单状态只能从"待支付"到"已支付"，第二次收到同样的消息时状态机直接拒绝。
3. **数据库唯一约束**。给"同一订单只允许一条流水"加唯一索引，重复插入失败即视为已处理。

```sql
-- 去重表：主键冲突说明已经处理过
CREATE TABLE mq_dedup (
    message_id VARCHAR(64) NOT NULL PRIMARY KEY,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT IGNORE INTO mq_dedup (message_id) VALUES ('a1b2c3');
-- affected_rows = 0 表示重复消息，直接跳过
```

坑：去重表要定期清理，否则会无限膨胀；清理窗口必须大于消息的最长重投间隔。

## 顺序性

Kafka 只保证**分区内**有序。如果业务要求"同一订单的创建、支付、取消按顺序处理"，必须用订单号做分区键，让同一个订单的消息落进同一分区。

```java
// 用订单号做 key，保证同一订单进同一分区
producer.send(new ProducerRecord<>("order-events", order.getId(), event));
```

更严格的做法是用单分区单消费者（吞吐会降下来），或者业务层按消息里的版本号判断是否乱序。跨分区保序需要业务自己在消费端做缓冲排序，成本很高，一般不建议。

## 死信队列与重试

消费失败的消息不能无限重投。标准的做法是分几级重试：第一次失败后延迟 5 秒重试，第二次延迟 30 秒，第三次延迟 5 分钟，超过最大次数就投进**死信队列（DLQ）**，等人工介入或事后补偿。

```yaml
# RabbitMQ：队列绑定死信交换机，超过 TTL 或多次拒绝后转入 DLQ
order-queue:
  x-dead-letter-exchange: dlx.exchange
  x-dead-letter-routing-key: order.dead
  x-message-ttl: 30000
  x-max-retries: 3
```

死信队列必须配监控告警。没有告警的死信队列等于垃圾场，出了问题没人知道。

## 消息堆积怎么办

堆积往往意味着消费能力不足或者消费逻辑出问题，处理顺序是：

1. **先看是不是卡住了**。消费者反复报错、陷入死循环、依赖的下游超时，这些不是扩容能解决的。
2. **再考虑扩容消费者**。Kafka 里消费者数量不能超过分区数，加机器之前先加分区（注意加分区会打乱 key 到分区的映射，影响顺序性）。
3. **临时应急**：写一个只做转储的消费者，把消息快速搬到临时存储，把主链路疏通，事后慢慢消化。

## 选型速记

- **Kafka**：吞吐优先，适合日志、埋点、事件流；单机十万级；延迟毫秒级；不支持延迟消息和事务性消息的复杂语义。
- **RabbitMQ**：路由灵活，适合业务消息；吞吐万级；有 exchange 类型和死信机制，运维简单。
- **RocketMQ**：事务消息、延迟消息、消息回溯支持较好，国内业务系统用得多。

不管选哪个，真正决定系统可靠性的是：生产者确认、持久化与副本、手动 ack、幂等消费这四件事是否都做到了。

## 参考资料

- Apache Kafka 官方文档：Design 与 Producer Configs
- RabbitMQ 官方文档：Reliability Guide
- 《Kafka 权威指南》· Neha Narkhede 等
- Enterprise Integration Patterns · Gregor Hohpe（消息通道与死信通道模式）
