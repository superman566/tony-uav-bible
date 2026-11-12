---
outline: [2,3]
---

# ROS 2 + PX4

> 参考：[PX4 官方 ROS 2 User Guide](https://docs.px4.io/main/en/ros2/user_guide)

## Part 1：为什么需要"中间件"

### 两边说的不是同一种"语言"

> **一句话理解：PX4 和 ROS 2 各有一套传消息的方法，互相听不懂，所以中间要有一个"翻译官"。**

- **PX4 内部**用 **uORB** 传消息。它是飞控内部的"对讲机系统"，姿态估计、电机控制等模块靠它互相发消息。
- **ROS 2** 默认用 **DDS（Data Distribution Service，数据分发服务）** 传消息（ROS 2 的通信方式见 [ROS 2 基础](/ros-px4/ros2-basics)）。

两边规则不一样，不能直接对话。连接它们的"翻译官"叫**中间件（Middleware）**。

**打个比方**：PX4 只会说"方言"（uORB），ROS 2 只会说"普通话"（DDS），中间件负责把方言翻译成普通话，再把普通话翻译回方言。

### PX4 提供的两种中间件

PX4 有两种可选的中间件：

| | uXRCE-DDS | Zenoh |
|---|---|---|
| 成熟度 | 默认方案，稳定，资料多 | 较新，PX4 v1.17 中仍属实验性 |
| ROS 2 端要改吗 | 不用，照常用默认 DDS | 要把 RMW 换成 `rmw_zenoh` |
| 中间需要跑什么 | uXRCE-DDS Agent（代理） | Zenoh 路由器 `zenohd` |
| 优势 | 和 ROS 2 默认生态完全兼容 | 更省带宽，适合无线、远距离网络 |

**建议先学 uXRCE-DDS**。官方 User Guide 主要讲的就是这条路线，本文也以它为主。Zenoh 的架构和它到底能快多少，见 [Part 3](#part-3-另一个选项-zenoh)。

## Part 2：uXRCE-DDS（重点）

### uXRCE-DDS 是什么

> **一句话理解：它是专门给飞控这种"小芯片"用的迷你版 DDS。**

把名字拆开看：

```
u（micro，微型）
+ XRCE（eXtremely Resource Constrained Environments，资源极度受限的环境）
+ DDS
= 能在小芯片上跑的 DDS
```

飞控芯片的内存只有几百 KB 到几 MB，跑不动完整的 DDS（完整 DDS 是给电脑设计的）。所以 uXRCE-DDS 把工作拆成两半：**轻活留在飞控上，重活交给电脑**。

### 架构图：一条消息怎么从 PX4 走到 ROS 2

![uXRCE-DDS 架构：PX4 中的 uORB 话题经 Client、Agent 到达 ROS 2 节点](/images/ros2/architecture_xrce-dds_ros2.svg)

图分为左右两大块。

**左边：PX4（飞控上）**

- **uORB topic（uORB 话题）**：PX4 内部的消息，比如位置、姿态、电池电量。
- **μXRCE-DDS client（客户端）**：PX4 里的一个模块（`uxrce_dds_client`），非常轻量。它负责把 uORB 消息打包发出去，也接收外面发进来的消息。

**右边：电脑或机载电脑（Companion Computer）上**

- **μXRCE-DDS agent（代理）**：一个独立程序（`MicroXRCEAgent`），替飞控说完整的 DDS。
- **ROS 2 和 ROS 2 node（ROS 2 节点）**：你自己写的程序，像订阅普通 ROS 2 话题一样订阅飞控数据。
- **FAST-DDS**：右边整块底部的标签。ROS 2 默认使用的 DDS 实现叫 eProsima Fast DDS，Agent 也是用它和 ROS 2 网络打交道。

**中间的两条连线**

- **下方黄色框 UART/UDP/TCP/CUSTOM（传输方式）**：Client 和 Agent 之间用什么线路传数据。
  - **UART（串口）**：真机上常用，飞控的 TELEM 口用线连到机载电脑。
  - **UDP（网络）**：仿真（SITL）时常用，PX4 和 Agent 跑在同一台电脑上，走网络端口。
  - TCP、CUSTOM：其他传输方式，初学可以不管。
- **上方 CDR / FAST-CDR（序列化格式）**：消息在线路上传输的"打包格式"，见下一节。

**一句话串起来**：

```
uORB 话题 → Client（打包）→ 串口/UDP → Agent（拆包，转成 DDS）→ ROS 2 节点
```

反方向也一样：ROS 2 节点发出的命令，沿同一条路回到 PX4 的 uORB 话题。

### 类比：老板和秘书

🏢 老板（飞控）很忙，只会说简单的话，所以配了个秘书（Agent）。老板跟秘书说一句"汇报一下位置"，秘书就去整个公司（ROS 2 网络）正式发通知。公司里有人要给老板下命令，也是先交给秘书，秘书再简短地转告老板。

- 老板 = PX4 + Client
- 秘书 = Agent
- 老板和秘书之间的电话线 = 串口 / UDP
- 公司全员群 = ROS 2 网络

### CDR：消息是怎么"打包"的

> **一句话理解：CDR（Common Data Representation，通用数据表示）是一种把数据变成一串字节的规则，两边按同样的规则打包、拆包。**

把数据变成字节串叫**序列化（Serialization）**，把字节串还原成数据叫**反序列化（Deserialization）**。

**数字例子**：飞控要发一个高度值 `z = 1.5`（float，4 字节）。

```
z = 1.5
  → 按 IEEE 754 浮点格式，1.5 = 0x3FC00000
  → 按 CDR（小端序 Little-Endian）排成字节： 00 00 C0 3F
  → 这 4 个字节通过串口/UDP 发出去
  → Agent 收到 00 00 C0 3F，按同样规则还原 → z = 1.5
```

只要两边用同一个规则（CDR），数据就不会被"翻译错"。图里 PX4 那边写 CDR，Agent 那边写 FAST-CDR，**FAST-CDR 是 eProsima 实现 CDR 的库**，规则是同一套。

### 话题在 ROS 2 里长什么样

PX4 的 uORB 话题桥接到 ROS 2 后，会自动加上统一前缀：

| 方向 | ROS 2 话题前缀 | 例子 |
|---|---|---|
| PX4 → ROS 2（飞控发出的数据） | `/fmu/out/` | uORB `vehicle_odometry` → `/fmu/out/vehicle_odometry` |
| ROS 2 → PX4（发给飞控的命令） | `/fmu/in/` | `/fmu/in/trajectory_setpoint` → uORB `trajectory_setpoint` |

（fmu = Flight Management Unit，飞行管理单元，就是飞控本身。）

**例子**：你写一个 ROS 2 节点，订阅 `/fmu/out/vehicle_odometry`，就能拿到飞机当前的位置和速度；往 `/fmu/in/trajectory_setpoint` 发一个目标点，飞机就会往那里飞（前提是处于 Offboard 模式）。

两个要点：

- **不是所有 uORB 话题都会桥接**。要桥接哪些话题，写在 PX4 源码的 `dds_topics.yaml` 里。
- ROS 2 这边要认识这些消息的格式，需要 **`px4_msgs`** 这个 ROS 2 包，而且它的消息定义要和你用的 PX4 版本对得上。版本不一致时，可能会出现话题能看到、数据却解析不出来的情况。

### 启动 Agent 的两种常见方式

Agent 要按 Client 使用的传输方式来启动：

```bash
# 仿真（SITL）：走 UDP，PX4 默认连本机 8888 端口
MicroXRCEAgent udp4 -p 8888

# 真机：走串口，设备名和波特率按实际接线填写
MicroXRCEAgent serial --dev /dev/ttyUSB0 -b 921600
```

Agent 和 PX4 连上之后，在另一个终端执行 `ros2 topic list`，就能看到一串 `/fmu/out/...` 和 `/fmu/in/...` 话题。

## Part 3：另一个选项 Zenoh

> **一句话理解：Zenoh 是另一种发布/订阅（Publish/Subscribe）协议，思路是"大家都改说同一种新语言"，而不是"配个秘书翻译"。**

### 架构图

![PX4 Zenoh 架构：PX4 Zenoh-Pico 节点把 uORB 话题发布为 ROS 2 话题，经 Zenoh 路由器到达使用 rmw_zenoh 的 ROS 2 节点](/images/ros2/architecture-px4-zenoh.svg)

图中从左到右：

- **uORB Topic α/β/γ**：PX4 内部的 uORB 话题。
- **PX4 Zenoh-Pico Node（PX4 Zenoh-Pico 节点）**：PX4 里的 `zenoh` 模块，基于 **Zenoh-Pico**（给小芯片用的迷你版 Zenoh）。它**在飞控上就直接**把 uORB 话题变成 ROS 2 话题（ROS2 Topic α/β/γ），不需要再经过 Agent 翻译。
- **UART / TCP / UDP（传输方式）**：飞控和电脑之间的连接方式。注意：Zenoh 本身支持串口，但 PX4 的 Zenoh 节点**还没实现 UART**，目前要用网线（以太网）走 TCP/UDP。
- **Zenoh Router（Zenoh 路由器）`zenohd`**：跑在 Linux 电脑上，像邮局一样负责"谁要什么消息"的匹配和转发。
- **Zenoh RMW implementation（`rmw_zenoh`）+ ROS Middleware (RMW) API**：ROS 2 的底层通信层（RMW，ROS Middleware，ROS 中间件层）从默认的 DDS 换成了 Zenoh。ROS 2 Jazzy 起官方支持。
- **ROS 2 Node**：你写的 ROS 2 节点，代码不用改，只是底层换成了 Zenoh。

和 uXRCE-DDS 的图对比，最大的区别是**翻译发生的位置**：

```
uXRCE-DDS：uORB → Client（只打包）→ Agent（翻译成 DDS）→ ROS 2（DDS）
Zenoh：    uORB → Zenoh-Pico 节点（直接变成 ROS 2 话题）→ zenohd（转发）→ ROS 2（rmw_zenoh）
```

🏢 **类比**：uXRCE-DDS 是"老板配秘书"，老板只说简单的话，秘书负责对全公司正式发通知。Zenoh 是"全公司统一改用一个新的聊天软件"，老板自己就能直接发消息，中间的服务器（zenohd）负责把消息送到订阅的人手里。代价是全公司（ROS 2 这边）都要换软件（`rmw_zenoh`）。

### 选 Zenoh 到底能快多少？

> **一句话结论：目前没有"PX4 + Zenoh 对比 PX4 + uXRCE-DDS"的公开测试数据。从通用 ROS 2 的测试看，Zenoh 的优势主要在 Wi-Fi/4G 等无线网络和"发现开销"上；有线网络下它并不比 DDS 快，有时还更慢。**

PX4 官方文档只说 Zenoh 是 "fast and lightweight"（快速、轻量），没有给出任何对比数字。下面是两份通用 ROS 2 测试的结果（**不是 PX4 的测试**，对比对象也是 CycloneDDS，不是 PX4 用的 Fast DDS），可以当作参考方向。

#### 1. 发现开销：省掉 97% 以上

**发现（Discovery）** 是指节点刚启动时，互相广播"我是谁、我发什么话题、我收什么话题"的过程。DDS 的发现过程要发很多包，在 Wi-Fi 上很容易把网络堵住。

Zenoh 官方博客做过一个实验：一台 TurtleBot3 机器人在 Wi-Fi 上跑 SLAM，电脑上开 RViz2，统计启动阶段发现过程产生的流量：

| 方式 | 包数 | 总字节数 | 比 DDS 少 |
|---|---|---|---|
| DDS | 686 | 251,576 | — |
| Zenoh（冷启动） | 31 | 6,617 | 97.4% |
| Zenoh（最佳配置） | 1 | 82 | 99.97% |

**换算成直观的数字**：DDS 光是"打招呼"就发了约 246 KB，Zenoh 冷启动只发了约 6.5 KB。不过这是 Zenoh 开发团队自己测的，而且只有一个场景。

#### 2. 延迟：无线网络下明显更快，有线网络下反而稍慢

2023 年一篇论文（arXiv 2309.07496）在以太网、Wi-Fi、4G 下对比了 CycloneDDS 和 Zenoh。消息频率 10 Hz，使用可靠（Reliable）QoS，下表是平均延迟（毫秒）：

| 网络 | 消息大小 | CycloneDDS | Zenoh（TCP） | 谁更快 |
|---|---|---|---|---|
| 以太网 | 1 KB | 1.29 | 1.98 | DDS 快约 35% |
| 以太网 | 1 MB | 19.28 | 32.88 | DDS 快约 41% |
| Wi-Fi | 1 KB | 51.40 | 14.82 | **Zenoh 快约 3.5 倍** |
| Wi-Fi | 64 KB | 606.50 | 452.51 | Zenoh 快约 25% |
| Wi-Fi | 1 MB | 发不过去 | 5960 | 只有 Zenoh 能发 |
| 4G | 1 KB | 58.80 | 72.11 | DDS 稍快 |
| 4G | 256 KB | 发不过去 | 7459 | 只有 Zenoh 能发 |

**怎么读这张表**：

- **有线（以太网）**：DDS 用 UDP 多播（Multicast），本来就很快，Zenoh 没有优势。
- **Wi-Fi**：小消息（比如飞控状态这种 1 KB 量级的数据），Zenoh 延迟从约 51 ms 降到约 15 ms。
- **大消息 + 差网络**：DDS 在 Wi-Fi 上发 1 MB、在 4G 上发 256 KB 时已经传不过去，Zenoh 还能传，只是很慢。
- 论文里的机器人实验（TurtleBot 4，Wi-Fi）中，通过 Zenoh 控制的机器人轨迹漂移误差最小。

#### 3. 放到 PX4 场景里看

先分清无人机系统里有**两段**通信：

```
① 飞控 ←→ 机载电脑：一根线（串口或网线），距离几厘米，很稳定
② 机载电脑 ←→ 地面站 / 其他飞机：Wi-Fi、4G、数传，不稳定
```

- **第①段**：两种方案都够快。Zenoh 在这段上看不出明显提升，而且 PX4 的 Zenoh 节点目前还不支持串口，只能用网线。
- **第②段**：这里才是 Zenoh 发挥优势的地方，比如地面站在 Wi-Fi 上看 ROS 2 话题，或者多架飞机组网。

**什么时候值得考虑 Zenoh**：

- 整套 ROS 2 系统要跨 Wi-Fi/4G 通信，或者有多架飞机、多台电脑，DDS 的发现流量已经造成卡顿。
- 你的 ROS 2 是 Jazzy 或更新版本。

**什么时候继续用 uXRCE-DDS**：

- 初学，或只有"飞控 + 一台机载电脑"的单机场景。
- 飞控和机载电脑之间只能接串口。
- 用的是 ROS 2 Humble。

### 使用 Zenoh 前要知道的限制

PX4 官方文档列出的几个坑（截至 PX4 v1.17，Zenoh 仍标为 **实验性（Experimental）**）：

- **还不支持串口**：PX4 的 Zenoh 节点目前只能走 TCP/UDP，飞控需要有以太网口（例如 Pixhawk 6X）。
- **ROS 2 版本不互通**：Jazzy 起会把消息类型的哈希值写进话题的 key，所以默认配置不兼容 Humble。改成兼容 Humble，又会不兼容 Jazzy。PX4 ROS 2 Interface Library 也不支持 Humble。
- **飞控闪存（Flash）不够**：只有部分固件目标（如 `px4_fmu-v6xrt`）默认带 Zenoh。其他板子可能要删掉 `uxrce_dds_client` 等模块才能装进去。
- **没有身份认证**：Zenoh 传输层不认证，能连上的人就能直接读写 uORB，网络必须隔离（例如飞控和机载电脑之间单独拉一根网线）。
- **改配置要重启**：修改网络或话题映射后要重启飞控。

> 资料来源：[PX4 Zenoh 文档](https://docs.px4.io/main/en/middleware/zenoh)、[Comparison of Middlewares in Edge-to-Edge and Edge-to-Cloud Communication for Distributed ROS2 Systems（arXiv 2309.07496）](https://arxiv.org/html/2309.07496v4)、[Zenoh 博客：Minimizing Discovery Overhead in ROS2](https://zenoh.io/blog/2021-03-23-discovery/)

## 术语表

### uORB {.ignore-header}

PX4 内部的发布/订阅消息系统，飞控各模块靠它互相传数据。

### 中间件（Middleware） {.ignore-header}

夹在两个系统之间、负责转换和传递消息的软件。这里指连接 PX4 与 ROS 2 的桥梁。

### DDS（Data Distribution Service，数据分发服务） {.ignore-header}

ROS 2 默认使用的通信标准，负责节点之间的话题发布与订阅。

### uXRCE-DDS（Micro XRCE-DDS） {.ignore-header}

面向资源受限设备的迷你版 DDS，采用"客户端 + 代理"结构。它是 PX4 桥接 ROS 2 的默认方案。

### 客户端（Client） {.ignore-header}

运行在 PX4 中的 `uxrce_dds_client` 模块，负责收发打包后的 uORB 消息。

### 代理（Agent） {.ignore-header}

运行在电脑或机载电脑上的 `MicroXRCEAgent` 程序，替飞控在 DDS 网络中收发消息。

### Fast DDS {.ignore-header}

eProsima 公司的 DDS 实现，ROS 2 和 Agent 默认使用它。

### CDR（Common Data Representation，通用数据表示） {.ignore-header}

把数据序列化成字节串的规则。Fast-CDR 是它的一个实现库。

### 序列化（Serialization） {.ignore-header}

把内存中的数据（如 `z = 1.5`）变成可以传输的字节串（如 `00 00 C0 3F`）。反过来叫反序列化（Deserialization）。

### 机载电脑（Companion Computer） {.ignore-header}

装在无人机上、和飞控连接的额外电脑（如树莓派、Jetson），通常在上面运行 ROS 2 和 Agent。

### px4_msgs {.ignore-header}

包含 PX4 消息定义的 ROS 2 包。版本需要与 PX4 固件匹配。

### Zenoh {.ignore-header}

一种轻量的发布/订阅/查询协议，是 PX4 桥接 ROS 2 的另一个选项（实验性）。

### Zenoh-Pico {.ignore-header}

给微控制器等小芯片用的迷你版 Zenoh。PX4 的 `zenoh` 模块基于它实现。

### Zenoh 路由器（Zenoh Router，zenohd） {.ignore-header}

运行在 Linux 电脑上的 Zenoh 转发程序，负责匹配发布者与订阅者并转发消息。

### 发现（Discovery） {.ignore-header}

节点启动时互相告知"我是谁、发什么话题、收什么话题"的过程。DDS 在无线网络上的发现流量较大，是 Zenoh 主要优化的地方。

### 多播（Multicast） {.ignore-header}

一次发送、同一网络里多个接收方同时收到的传输方式。DDS 默认靠 UDP 多播做发现，在有线网络上很高效，在 Wi-Fi 上容易丢包和拥堵。

### RMW（ROS Middleware，ROS 中间件层） {.ignore-header}

ROS 2 中可替换的底层通信层。默认是 DDS，也可以换成 `rmw_zenoh`。
