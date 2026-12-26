---
title: Terraform 与基础设施即代码
slug: terraform-and-iac
date: 2026-10-20
description: 讲清 Terraform 的声明式模型、状态文件与依赖图，以及计划与现实的偏差如何让 IaC 变得不可信。
category: 云原生
tags: [Terraform, IaC, 运维]
---

同一份脚本跑第二遍就失败或者建出重复资源，是命令式做法的老毛病；声明式把「最终要有什么」交出去，由工具算出差异。Terraform 的三段循环里最有价值的是计划那一步，前提是评审的 plan 与实际执行的完全一致。这篇讲状态文件为何既关键又脆弱、依赖与模块怎么组织，以及计划与现实偏离时该怎么办。

## 声明式与命令式的分界

基础设施即代码有两种风格。命令式的思路是「先创建 VPC，再创建子网，再创建实例」，脚本一步一步执行，重复执行就会失败或者产生重复资源。声明式的思路是「我希望最终有这些资源」，工具负责算出当前状态与期望状态的差异。

Terraform 属于后者，它的核心循环是三段：

1. **Refresh**：读取真实资源，刷新状态文件。
2. **Plan**：对比期望配置与状态，生成执行计划。
3. **Apply**：按依赖图执行变更。

这三段里最有价值的是 Plan。它把「会发生什么」提前告诉你，而不是等脚本跑到一半炸了才发现。生产环境的规范做法是 `terraform plan` 的产物在 CI 里被评审，`terraform apply` 只使用评审过的那个 plan 文件。

```bash
terraform init -backend-config=backend.hcl
terraform plan -out=tfplan
terraform show tfplan
terraform apply tfplan
```

`-out=tfplan` 这个参数不是可选的装饰：**不带它，apply 会重新计算一遍计划**，两次计算之间云上的资源可能已经变了，实际执行的动作与评审时看到的不一致。`terraform apply tfplan` 会拒绝执行任何与 plan 文件不一致的操作。

> IaC 的价值不在「少点几次控制台」，而在「变更可评审、可复现、可回滚」。如果只有一个人能 apply、且状态文件在某个同事的笔记本上，那只是把控制台点鼠标换成了命令行点鼠标。

## 状态文件：唯一的真相来源

Terraform 的状态文件（`terraform.tfstate`）记录「配置里的资源地址」到「真实云资源 ID」的映射。这个文件是整个体系里最关键也最脆弱的部分。

必须理解的几点：

- 状态文件里有**敏感数据明文**。数据库密码、密钥、连接串都可能出现在里面。它绝对不能进 Git，必须放远程后端并加密。
- 状态文件是**并发互斥的**。两个人同时 apply 会产生冲突，远程后端通过锁机制（如 S3+DynamoDB、Terraform Cloud）保证互斥。
- 状态与真实资源的绑定是**靠 ID 的**。有人手动删了资源，`terraform plan` 会发现并计划重建；有人手动改了一个属性，plan 会显示差异并试图改回去。

常见的后端方案与它们的取舍：

| 后端 | 锁机制 | 适用场景 | 注意点 |
|---|---|---|---|
| local | 无 | 个人实验 | 绝对不能用于团队与生产 |
| S3 + DynamoDB | DynamoDB 条件写 | AWS 上的主流选择 | 需要单独建锁表并开版本控制 |
| GCS | 对象版本与元数据 | GCP 环境 | 原生支持，无需额外资源 |
| Terraform Cloud / HCP | 平台托管 | 需要审批流与策略检查 | 有成本，且依赖外网 |
| Postgres | 行锁 | 自建数据中心 | 需自行维护数据库与备份 |

远程后端的标准写法：

```text
terraform {
  required_version = ">= 1.5.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.31"
    }
  }
  backend "s3" {
    bucket         = "acme-tfstate"
    key            = "prod/network/terraform.tfstate"
    region         = "ap-southeast-1"
    dynamodb_table = "acme-tfstate-lock"
    encrypt        = true
  }
}
```

`~>` 是悲观版本约束，表示「允许补丁版本升级，不允许次版本升级」。Provider 版本一定要锁住：AWS provider 从 4.x 到 5.x 有大量破坏性变更，某天 `terraform init` 自动升级到新版本然后 plan 出现 50 个意外改动，是很典型的事故。

`required_version = ">= 1.5.0"` 用到了 Terraform 1.5 引入的 `check` 块与 import 改进，如果用 `import` 块管理已有资源，版本下限要提到 1.5。

## 资源、数据源与依赖

```text
variable "vpc_cidr" {
  type        = string
  default     = "10.0.0.0/16"
  description = "VPC 网段"
  validation {
    condition     = can(cidrhost(var.vpc_cidr, 0))
    error_message = "vpc_cidr 必须是合法的 CIDR。"
  }
}

resource "aws_vpc" "main" {
  cidr_block           = var.vpc_cidr
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags = {
    Name = "acme-${var.env}-vpc"
  }
}

resource "aws_subnet" "private" {
  count             = length(var.azs)
  vpc_id            = aws_vpc.main.id
  cidr_block        = cidrsubnet(var.vpc_cidr, 8, count.index)
  availability_zone = var.azs[count.index]
  tags = {
    Name = "acme-${var.env}-private-${count.index}"
  }
}

data "aws_ami" "amazon_linux" {
  most_recent = true
  owners      = ["amazon"]
  filter {
    name   = "name"
    values = ["al2023-ami-2023.*-x86_64"]
  }
}
```

`resource` 是「要创建的东西」，`data` 是「读现成的东西」。数据源不产生变更，但它让配置可以引用外部信息（AMI ID、已有 VPC、可用区列表），避免硬编码。

依赖关系不需要手写。`aws_subnet` 引用了 `aws_vpc.main.id`，Terraform 会自动推断出「先建 VPC 再建子网」。`depends_on` 只在隐式依赖无法表达时使用（比如资源之间没有属性引用、但存在创建顺序要求）。**滥用 `depends_on` 会让并行度下降**，plan 时间变长。

`count` 和 `for_each` 的选择有个重要区别：`count` 的地址是 `aws_subnet.private[0]`，一旦中间删掉一个元素，后面的索引全部前移，Terraform 会认为「第一个子网变了、最后一个被删了」，导致删除重建。`for_each` 用 map 的键做地址，删掉一个键只影响那一个资源。**除了「全有或全无」的开关，一律用 `for_each`**。

> 写 IaC 的心智模型是「描述终态」，而不是「写一条操作序列」。一旦开始想着「先做 A 再做 B」，通常说明依赖关系没表达清楚，或者这段逻辑本该交给配置管理工具而不是 Terraform。

## 模块与仓库组织

```text
module "network" {
  source  = "./modules/network"
  vpc_cidr = "10.0.0.0/16"
  azs      = ["ap-southeast-1a", "ap-southeast-1b", "ap-southeast-1c"]
  env      = "prod"
}
```

模块化的取舍很实际：模块能复用和封装，但过度抽象会让调用方看不懂实际创建了什么。经验是**模块的输入变量不要超过十个**，超过就说明这个模块承担了太多职责。

仓库组织上，小团队用一个仓库按环境分目录最省事：

```text
infra/
├── modules/{network,eks,rds}/
├── envs/
│   ├── staging/{main.tf,backend.hcl,terraform.tfvars}
│   └── prod/{main.tf,backend.hcl,terraform.tfvars}
```

每个环境一个独立状态文件，这样 `staging` 的 apply 不会影响 `prod`。**千万不要所有环境共用一个状态文件**——一次误操作就会同时改掉所有环境，且 plan 的输出会非常庞大。

## 常见坑

**Plan 里出现 `-/+` 是重建，不是更新**。资源属性如果被标记为「不可变更」（比如安全组 ID、子网的可用区、RDS 的实例类在某些版本上），Terraform 只能删掉重建。对数据库、存储桶这类有状态资源，看到 `-/+` 一定要停下来确认，必要时加 `lifecycle { prevent_destroy = true }` 兜底：

```text
resource "aws_db_instance" "main" {
  identifier     = "acme-prod"
  engine         = "postgres"
  engine_version = "16.2"
  instance_class = "db.r6g.large"
  # ... 其余字段略

  lifecycle {
    prevent_destroy = true
    ignore_changes  = [password]
  }
}
```

`ignore_changes` 是处理「由外部系统管理的属性」的标准手段：密码由密钥管理服务轮换、实例规格由自动伸缩改过，这些字段写进 `ignore_changes` 才不会每次 plan 都提示要改回去。它的副作用是 Terraform 从此不再管这个字段，写错列表会让真实变更被静默跳过。

**漂移（drift）**。有人通过控制台改了安全组、扩了实例规格，Terraform 并不知道。下次 plan 会显示「把安全组改回原样」。这在紧急止血时很危险：你以为在部署新功能，plan 里却在回滚昨晚的应急变更。对策是给控制台操作设审计和告警，并且养成「每次 plan 都完整读一遍」的习惯，而不是只看最后的 `Plan: 3 to add`。

**`terraform import` 之后状态与配置不一致**。import 只把资源写进状态，不会生成配置。导完必须对照 `terraform plan` 把配置补齐，否则下一次 apply 会把资源改成配置里描述的样子，包括把已有标签清空。

**for_each 与未知值的冲突**。`for_each` 的键必须在 plan 阶段已知，如果用了 `data` 源的结果做 `for_each`，会出现 `The "for_each" value depends on resource attributes that cannot be determined until apply`。解法是把这段拆成两次 apply，或者用 `terraform_data`（1.4+ 的内置资源）作为中间层。

**本地 exec provisioner 不该用**。`provisioner "local-exec"` 执行的命令不受 Terraform 管理，失败了也不会回滚，且 `terraform destroy` 时不会执行。真正需要「配置完资源再跑脚本」的场景，应该用云厂商的 `user_data` 或者专门的配置管理工具（Ansible、cloud-init）。

**State 被误删**。删掉状态文件再 apply，Terraform 会尝试创建一批已经存在的资源，结果是一堆 `already exists` 错误。恢复手段是从版本化的后端（S3 的 object versioning）里找回旧版本，或者用 `terraform import` 逐个重建状态。**S3 后端的版本控制必须开**，这是唯一的保险。

**敏感值仍然会进 plan 输出**。`sensitive = true` 只隐藏 CLI 输出，plan 文件里依然是明文。CI 里保存 plan artifact 要注意权限，或者用 OIDC 短期凭据 + 加密的 artifact 存储。

## 参考资料

- Terraform 官方文档：Terraform Language、State、Backends（developer.hashicorp.com/terraform）
- Terraform 官方文档：`for_each` vs `count`、Module Composition
- AWS Provider 5.x Upgrade Guide（破坏性变更清单）
- Terraform 1.5 Release Notes：`import` 块与 `check` 块
