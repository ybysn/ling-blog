---
title: ELF 文件格式拆解
slug: elf-file-format
date: 2026-10-22
description: 拆开 Linux 上的标准可执行格式，看清 ELF 头、节表与段表的双层结构，以及符号表、重定位和动态段如何支撑链接与运行。
category: 计算机基础
tags: [ELF, 二进制, Linux]
---

同一个 .o 文件，链接器按节来读，加载器按段来读，动态链接器又去翻动态段，三套视角叠在一个文件里，是 ELF 最难一眼看明白的地方。这篇从一个文件的三种角色讲起，逐层拆开 64 字节的 ELF 头、节表与段表之间的粒度差异，再落到符号表、字符串表、重定位与动态段如何支撑链接和运行，最后用几条命令带你实际看一遍。

## 一个文件，三种视角

ELF（Executable and Linkable Format）1999 年被选为 Unix 标准格式，它同时扮演三个角色：**可重定位文件**（`.o`，给链接器读）、**可执行文件**（给加载器读）、**共享对象**（`.so`，给动态链接器读）。同一个格式能扮演三种角色，靠的是文件里两套并存的视图。

第一套是**节（section）**视图，给链接器和调试工具用，粒度细：`.text`、`.data`、`.rodata`、`.symtab`、`.rela.text`、`.debug_info`。第二套是**段（segment）**视图，给加载器用，粒度粗：`PT_LOAD`、`PT_INTERP`、`PT_DYNAMIC`。节表描述「文件里每一块是什么」，段表描述「哪些块要以什么权限映射到内存」。

```text
文件布局（以典型的动态链接可执行文件为例）
0x0000  ELF 头 (64 字节)
0x0040  程序头表 (Program Header Table)
        .interp / .note / .gnu.hash / .dynsym / .dynstr
        .rela.dyn / .rela.plt / .init / .plt / .text / .fini
        .rodata / .eh_frame / .data / .got / .got.plt / .bss(不占文件)
        节表 (Section Header Table)
        符号表 / 字符串表 / 调试信息
```

> 用 `readelf -S` 看到的是节视图，用 `readelf -l` 看到的是段视图。两者不是一一对应：一个 `PT_LOAD` 段往往包含多个节，而 `.bss` 在任何段里都没有文件内容，只有 `p_memsz > p_filesz`。

## ELF 头：64 字节里的全部元信息

x86-64 的 `Elf64_Ehdr` 结构固定 64 字节：

| 偏移 | 字段 | 含义 | 典型值 |
|---|---|---|---|
| 0x00 | `e_ident[16]` | 魔数与属性 | `7f 45 4c 46 02 01 01 00` |
| 0x10 | `e_type` | 文件类型 | 1=ET_REL, 2=ET_EXEC, 3=ET_DYN |
| 0x12 | `e_machine` | 目标架构 | 0x3e=x86-64, 0xb7=AArch64 |
| 0x18 | `e_entry` | 入口虚拟地址 | 通常是 `_start` |
| 0x20 | `e_phoff` | 程序头表偏移 | 0x40 |
| 0x28 | `e_shoff` | 节表偏移 | 文件尾部 |
| 0x36 / 0x38 | `e_phentsize` / `e_phnum` | 程序头条目大小与条目数 | 56 / 13 |
| 0x3a / 0x3c | `e_shentsize` / `e_shnum` | 节头条目大小与条目数 | 64 / 31 |

`e_ident` 的前 4 字节 `0x7f 'E' 'L' 'F'` 是魔数，第 5 字节 `EI_CLASS` 区分 32/64 位（`01`/`02`），第 6 字节 `EI_DATA` 区分字节序（`01` 小端，`02` 大端）。这两个字节决定了后面所有字段怎么解析——如果 `EI_DATA` 读错，头里的数字会全是乱码。

`e_type` 的取值直接决定这个文件能干什么：`ET_REL` 是还没链接的 `.o`，不能执行；`ET_EXEC` 是固定地址的可执行文件（非 PIE）；`ET_DYN` 是位置无关的，**PIE 可执行文件和 `.so` 都用它**，区别只在有没有 `PT_INTERP`。所以「`.so` 和 PIE 可执行文件长得一样」不是巧合。

## 节表与段表：粒度差异带来的约束

节表每项 64 字节，字段是 `sh_name`（名字在 `.shstrtab` 里的偏移）、`sh_type`、`sh_flags`（`SHF_WRITE`/`SHF_ALLOC`/`SHF_EXECINSTR`）、`sh_addr`（运行期虚拟地址）、`sh_offset`、`sh_size`、`sh_link`、`sh_info`、`sh_addralign`、`sh_entsize`。

段表每项 56 字节，字段是 `p_type`、`p_flags`（PF_R/W/X）、`p_offset`、`p_vaddr`、`p_paddr`、`p_filesz`、`p_memsz`、`p_align`。

一个关键约束：**段的 `p_align` 决定映射粒度**。x86-64 上常见 `p_align = 0x1000`，即段在文件里的偏移和虚拟地址必须同余模页大小。这是 `p_vaddr % 0x1000 == p_offset % 0x1000` 的原因，也是为什么 `.text` 前面常有一大段填充——为了对齐到页边界。

`.bss` 是特例：它 `sh_type = SHT_NOBITS`，文件里不占任何字节，只在内存中通过 `p_memsz - p_filesz` 的差值出现。所以「全局变量多定义几个大数组，文件体积不变」的现象有据可查。

段与节的映射关系还有一个后果：**同一段内的所有节共享同一组页权限**。`.text` 和 `.rodata` 通常落在同一个 `PF_R|PF_X` 段里，`.data` 和 `.got` 落在 `PF_R|PF_W` 段里。想做到 W^X（可写与可执行互斥）就得让编译器把节排布好，这也是 `-z separate-code` 这类链接选项存在的原因。

## 符号表与字符串表

`.symtab` 每项 24 字节：

```text
Elf64_Sym {
  st_name;   // 名字在 .strtab 中的偏移
  st_info;   // 高 4 位 BIND：LOCAL/GLOBAL/WEAK；低 4 位 TYPE：OBJECT/FUNC/SECTION
  st_other;  // 可见性：DEFAULT/HIDDEN/PROTECTED
  st_shndx;  // 所在节的索引，SHN_UNDEF=0 表示未定义，SHN_ABS=0xfff1 表示绝对值
  st_value;  // .o 里是节内偏移，可执行文件里是虚拟地址
  st_size;   // 符号大小，对函数是机器码长度
}
```

`st_info` 的拆分方式是 ELF 里典型的「位域打包」风格：`ELF64_ST_BIND(i) = i >> 4`，`ELF64_ST_TYPE(i) = i & 0xf`。反汇编工具里看到 `FUNC GLOBAL DEFAULT` 之类的输出，都是这两组位解出来的。

`symtab` 只服务于调试和链接，**运行时不需要**，`strip` 会删掉它和调试节；`.dynsym` 才是在动态链接时必须保留的那部分，它只有全局符号的子集，体积小得多。这一点解释了为什么 strip 过的可执行文件仍然能被动态链接器正常工作。

## 重定位与动态段

重定位表项 24 字节，`Elf64_Rela` 有 `r_offset`、`r_info`、`r_addend` 三个字段，`r_info` 又是打包：`ELF64_R_SYM(i) = i >> 32` 取符号表索引，`ELF64_R_TYPE(i) = i & 0xffffffff` 取重定位类型。常见类型：

| 类型 | 值 | 含义 |
|---|---|---|
| `R_X86_64_64` | 1 | 绝对地址 64 位，用于 `.data` 里的指针 |
| `R_X86_64_PC32` | 2 | 相对 PC 的 32 位偏移，用于 call/jmp |
| `R_X86_64_PLT32` | 4 | 调用外部函数，走 PLT |
| `R_X86_64_RELATIVE` | 8 | 基址相对，PIE 里填 `base + addend` |
| `R_X86_64_GLOB_DAT` | 6 | GOT 项，填全局符号地址 |

`.dynamic` 段是一串 `(tag, val)` 对：`DT_NEEDED` 列出依赖的 `.so` 名字（字符串在 `.dynstr` 里），`DT_STRTAB`/`DT_SYMTAB` 给动态链接器指路，`DT_RELA`/`DT_PLTRELSZ` 定位重定位表，`DT_FLAGS` 里的 `DF_BIND_NOW` 标记「启动时全部解析」。

动态链接器查找依赖库的顺序大致是：`DT_RPATH`（仅当没有 `DT_RUNPATH` 时生效）、环境变量 `LD_LIBRARY_PATH`、`DT_RUNPATH`、`/etc/ld.so.cache`、默认系统目录。前两者里的 RPATH 与 RUNPATH 写在 ELF 的 `.dynamic` 里，后几项在系统上。一个常见故障是编译机上 `DT_RPATH` 指向了构建目录，部署到别处后依然去旧路径找库，报出莫名其妙的版本冲突。用 `readelf -d` 查看 `RPATH`/`RUNPATH` 是否存在，是排查这类问题的第一步。

> `LD_DEBUG=bindings ./app` 是排查动态链接最直接的手段，它把每一次符号解析和 GOT 回填都打印出来；`LD_DEBUG=libs` 则显示 `.so` 的搜索路径和加载顺序。遇到「明明装了库却找不到」时，先用 `LD_TRACE_LOADED_OBJECTS=1 ./app` 或 `ldd` 确认实际解析到的路径。

## 动手看一遍

```bash
# 头部与魔数
xxd -l 16 ./app
# 00000000: 7f45 4c46 0201 0100 0000 0000 0000 0000  .ELF............

file ./app        # ELF 64-bit LSB pie executable, x86-64, dynamically linked, stripped
readelf -h ./app  # ELF 头字段
readelf -l ./app  # 段表：注意 LOAD 段的 VirtAddr 与 Off 同余
readelf -S ./app  # 节表
readelf -sW ./app | grep main   # 符号表，-W 不截断
objdump -d --no-show-raw-insn ./app  # 反汇编
```

一个常见的自检：`readelf -l ./app` 的输出里 `LOAD` 段的 `Offset` 和 `VirtAddr` 最后三位十六进制必须相同。如果不相同，说明程序头表被破坏了，内核会直接返回 `ENOEXEC`。

## 常见坑

**`readelf` 与 `objdump` 的分工**。`readelf` 读 ELF 结构本身，不依赖架构支持；`objdump` 要反汇编，需要工具链认识目标架构。交叉编译产物在 x86 机器上查结构用 `readelf`，反汇编用对应前缀的 `objdump` 或 `llvm-objdump`。

**节表可以被删**。可执行文件运行时只需要程序头表，节表纯属「给工具看的」。`strip --strip-all` 之后 `readelf -S` 只剩必要节，但文件照样能跑。反过来，有人手工裁剪节表会导致 `gdb` 找不到行号信息，但程序不崩。

**入口不是 `main`**。`e_entry` 指向 `_start`，是 `crt1.o` 里的几十条汇编，负责清 `rbp`、取 `argc/argv`、对齐栈再调 `__libc_start_main`。在 `_start` 上设断点时，栈还没准备好。

**`e_ident[EI_OSABI]` 与兼容性**。这个字节在 Linux 上是 0（System V），FreeBSD 上是 9。它影响 `ld.so` 的语义细节，一般不用手改，但做二进制兼容层时得注意。

**大小端与位宽混用**。`EI_CLASS` 和 `EI_DATA` 是解析其余所有字段的前提，写 ELF 解析器时必须先读这 2 个字节再决定用 `Elf32_` 还是 `Elf64_` 结构体、要不要做字节序翻转。这一步写错的典型症状是 `e_phnum` 变成一个巨大的数。

## 小结

ELF 的核心是「节给工具看，段给内核看」的双视图设计：节表细到每个功能块，段表粗到每个页权限。理解 `e_type`、`p_align`、`st_info`、`r_info` 这几处位域打包和 `ET_DYN` 的双重身份，就掌握了 `readelf` 大部分输出的含义。工程实践中真正需要查格式的场景有三类：写加载器或动态链接器、做二进制分析与加固检查、排查链接错误——这三类都能靠 `readelf` 加上 `LD_DEBUG` 定位到具体字段。

## 参考资料

- System V Application Binary Interface · ELF 规范（Linux Foundation 版）
- man 手册：`elf(5)`、`readelf(1)`、`execve(2)`
- 《程序员的自我修养：链接、装载与库》· 俞甲子等，第 3 章
- Linux 内核文档 · Documentation/execution/elf.rst（内核视角的 ELF 加载流程）
