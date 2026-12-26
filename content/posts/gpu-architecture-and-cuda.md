---
title: GPU 架构与 CUDA 执行模型
slug: gpu-architecture-and-cuda
date: 2026-10-18
description: 从延迟隐藏到吞吐优先的设计差异，讲清 CUDA 的 grid 与 warp 调度、合并访问、占用率取舍和调试时的坑。
category: 计算机基础
tags: [GPU, CUDA, 并行计算]
---

显卡最初只负责把三角形画到屏幕上，如今却成了训练大模型的主力。同样是用晶体管堆出来的芯片，为什么 CPU 长成「少数几个复杂核心」，GPU 却长成「成百上千个简单核心」？答案藏在两者面对的工作负载里：一边是一串前后依赖的指令，一边是一万件互不相干的事。这篇从延迟与吞吐的分岔讲起，再落到 CUDA 的 grid、block、warp 三层执行模型，以及合并访问、分支发散、占用率这些写 kernel 时绕不开的约束。

## 为什么 GPU 长成这个样子

CPU 把晶体管花在分支预测、乱序执行和大缓存上，追求单线程延迟最低；GPU 把晶体管花在算术单元和寄存器堆上，追求单位面积吞吐最高。两条路线对应两种负载：一串前后强依赖的指令，还是一万件互不相干的事。

| 维度 | CPU | GPU |
|---|---|---|
| 设计目标 | 降低单线程延迟 | 提高总吞吐 |
| 核心 | 少量宽核，带乱序与分支预测 | 成百上千个简单核 |
| 控制开销 | 预测器、重排序缓冲占大面积 | 取指与译码被多个 warp 共享 |
| 延迟隐藏 | 靠缓存与预测 | 靠大量驻留 warp 切换 |
| 典型规模 | 8~64 核 | A100：108 个 SM、6912 个 FP32 核；H100 SXM：132 个 SM |

延迟隐藏方式的差别是根本的。CPU 遇到 cache miss 会去乱序执行后面独立的指令；GPU 直接切到另一个已经就绪的 warp，因为驻留的 warp 足够多，总有活可干。所以 GPU 不需要大缓存和复杂预测器，但需要极大的寄存器堆和极多的线程。

## 执行模型：grid、block、warp

CUDA 的线程组织分三层：

- **grid**：一次 kernel 启动的全部线程，`gridDim` 描述它的形状。
- **block**：一个线程块，`blockDim` 描述它的形状；块内线程可以用 `__syncthreads()` 同步、共享同一块 shared memory。
- **warp**：32 个连续线程，硬件调度与发射的最小单位。同一个 warp 的线程在同一拍执行同一条指令，这就是 SIMT。

```c
// 向量加法：每块 256 线程，线程 i 负责元素 i
__global__ void vec_add(const float *a, const float *b, float *c, int n) {
    int i = blockIdx.x * blockDim.x + threadIdx.x;  // 全局线程号
    if (i < n) c[i] = a[i] + b[i];                  // 边界检查不可省
}
// n = 1000000 时：grid = (n + 255) / 256 = 3907，最后一块只有 64 个有效线程
```

一个 block 被整体调度到某个 SM 上，块内线程不保证同时驻留，但同一 warp 的线程一定同时驻留。block 取 256 是工程习惯：正好 8 个 warp，既能填满一个 SM 的发射槽，又能让 SM 同时驻留多个 block 来掩盖延迟。

## 内存层次：合并访问是第一条性能规则

| 存储 | 作用域 | 延迟量级 | 由谁决定 |
|---|---|---|---|
| 寄存器 | 线程私有 | 1 拍 | 编译器分配 |
| shared memory | block 内共享 | 约 20~30 拍 | 程序员显式声明 |
| 全局内存（HBM/GDDR） | 整个 grid | 约 400~800 拍 | 需程序员合并访问 |
| L2 | 全卡共享 | 约 200 拍 | 硬件管理 |
| 常量内存 / 纹理内存 | 只读 | 命中时很快 | 特定场景使用 |

全局内存按 32 字节 sector、128 字节 cache line 传输。一个 warp 的 32 个线程如果访问连续的 32 个 float（共 128 字节），硬件一次事务就能满足，这叫**合并访问**（coalescing）。如果每个线程跨 32 个 float 取数（stride = 32），同样多的数据要拆成 32 次事务，带宽利用率掉到 1/32。

> 写 GPU 代码时先问"我的 warp 读的地址连续吗"，再问"这个算法够不够并行"。前者决定性能上限，后者决定值不值得用 GPU。

二维问题通常要先转置或分块。矩阵乘法里按行取 A、按列取 B 的朴素写法，B 的访问就是跨步的；把 B 的一个 tile 先搬进 shared memory，块内再按行读，就把跨步访问换成了合并访问。这是 shared memory 存在的首要理由，其次才是数据复用。

## 分支发散与占用率

**warp 发散**（divergence）：一个 warp 内 32 个线程走 `if` 的不同分支时，两条路径要串行执行，各执行一遍再合并，只有走对应路径的线程有效。按线程号奇偶分支的代码，等于把吞吐直接砍半。

> 条件在 warp 内一致时，硬件只走一条路径，发散是免费的；一旦不一致，两条路径都要付钱。

**占用率**（occupancy）：一个 SM 上驻留的 warp 数占硬件上限的比例，受三样资源限制——每线程寄存器数、每 block 的 shared memory 用量、每 SM 的 block 数上限。寄存器用得多，能驻留的 warp 就少，掩盖延迟的能力就弱。`nvcc -Xptxas -v` 能看到寄存器用量和是否发生 spill，Nsight Compute 能给出实测占用率。

取舍很直接：shared memory 开得越大，每个 SM 能放的 block 越少，占用率越低，但块内复用越多、全局访存越少。到底哪边赢只能实测，靠直觉猜通常猜错。

## 常见坑

- **`__syncthreads()` 只同步一个 block 内的线程**，且要求块内所有线程都到达。把它写在线程数不足的分支里，就是死锁。
- **block 之间没有默认的同步手段**。需要跨块协调时只能靠原子操作加标志位、或拆成多次 kernel 启动。依赖调度顺序的代码在换卡之后会随机出错。
- **shared memory 有 bank 冲突**。32 个 bank 按 4 字节宽度组织，同一条指令里两个线程访问同一 bank 的不同地址就要排队。把二维 tile 的宽度补成 33 而不是 32，是矩阵转置里最经典的一行改动。
- **不要用 `cudaMemcpy` 逐小块搬运**。主机与设备之间的拷贝按传输大小和是否锁页决定带宽，锁页内存（`cudaMallocHost`）能明显提高吞吐；数据量小、调用次数多时，传输开销会超过计算本身。
- **kernel 启动是异步的**。主机端打印错误时看到的可能是上一个 kernel 的失败。调试时在启动后加 `cudaGetLastError()`，或直接 `cudaDeviceSynchronize()` 把错误逼到现场。
- **越界写不会立刻报错**。它可能写进相邻数组，几万次迭代后才以数值错误的形式暴露。用 `compute-sanitizer` 定位。
- **小任务不值得上 GPU**。kernel 启动开销在微秒量级，数据量只有几 MB 时，PCIe 传输加启动开销通常吃掉全部收益。
- **浮点累加顺序**。并行归约改变了加法次序，浮点不满足结合律，结果与串行版本逐位不同。需要可复现性时用固定的归约树，或改用 double 累加。

## 小结

GPU 是"用延迟隐藏换吞吐"的机器：靠海量 warp 掩盖访存延迟，靠 SIMT 摊薄指令控制成本。写 CUDA 的胜负手不在算得巧，而在两件事——访存是否合并、warp 是否整齐。这两点做对了，占用率和指令吞吐才有讨论的意义；做错了，任何算法层面的优化都救不回来。

把 GPU 的编程模型收成一句话：**先让每个 warp 的 32 个线程步调一致地读连续地址，再让 SM 上驻留足够多的 warp 去等内存**。CUDA 的 grid/block 划分、shared memory 分块、寄存器预算，全都是为这两句话服务的。

## 参考资料

- NVIDIA · CUDA C++ Programming Guide（docs.nvidia.com/cuda/cuda-c-programming-guide）
- NVIDIA · NVIDIA A100 Tensor Core GPU Architecture Whitepaper（GA100 架构，108 个 SM）
- David B. Kirk, Wen-mei W. Hwu · Programming Massively Parallel Processors（第 4 版）
- NVIDIA · Nsight Compute 与 compute-sanitizer 官方文档
