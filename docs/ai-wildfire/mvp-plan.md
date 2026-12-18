---
outline: [2, 3]
---

# Loonterra 森林火灾发生预测模型：MVP 研发计划

> 目标：用**最少的资源和资金**，做出一个**可以 demo 的区域型森林火灾发生预测模型**。范围是 Alberta 和 BC 两省，最后用 Okanagan 地区做验证。
>
> 背景知识见 [加拿大森林火险系统](/ai-wildfire/cffdrs) 和 [森林火灾预测的机器学习算法](/ai-wildfire/ml-algorithms)。
>
> 数据源的链接和许可是 2026 年 12 月核实的。许可会变，正式商用前每一项都要再确认一次。

::: tip 给 AI 助手：先读这里
这份文档是 MVP 的**唯一计划来源**。接手工作时按这个顺序读：

1. [Part 1](#part-1-目标和范围)：要做什么、已经定了什么
2. [Part 5 的"必须遵守的规则"](#必须遵守的规则)：哪些事不能做
3. [Part 5 的"任务清单"](#任务清单)：找到第一个没完成的任务，从那里接着做
4. 做完一个任务后，更新任务清单里的状态，并在 [进度记录](#进度记录) 里写一行

Part 2–4 讲的是"为什么这么做"，Part 5 讲的是"具体怎么做"。两者有冲突时，以 Part 5 为准，并把冲突记到 [待确认的问题](#待确认的问题) 里。给 Tony 写说明时，用通俗易懂的中文。
:::

## Part 1：目标和范围

### 已经确定的决策

| 问题 | 决定 |
|---|---|
| 范围 | **Alberta + BC 一起训练** |
| 验证 | 最后用 **Okanagan 地区**单独验证 |
| 预测什么 | **未来 3 天**内会不会着火 |
| 合作 | 暂时**不和 OKIB 合作**，只用公开数据 |
| 模型 | LightGBM，人为火、雷击火分开建模 |
| 天气 | **只用历史实测天气**（ERA5-Land 等），MVP 不用天气预报 |
| 数据年份 | **2006–2025**，不用 2026 年及以后的数据 |
| 数据切分 | 训练 2006–2021、调参 2022–2023、测试 2024–2025（按年份切） |
| 评估指标 | PR-AUC + 前 1%、2%、5%、10% 召回率 |
| Demo | 回放模式：在测试年份里挑一天，假装是"今天" |
| 不做的 | 无人机调度（第二层）、深度学习、付费数据、天气预报 |

### 预测什么

```
一条数据：  一个 10km × 10km 的格子，在某一天（第 0 天）
输入：      第 0 天及以前能知道的信息（天气、FWI、雷电、道路……）
答案：      第 1、2、3 天内，这个格子里有没有发生至少 1 起火（1 / 0）
```

为什么是"**3 天内**"而不是"明天"：雷击后火可能在地下闷烧几天才被发现（潜伏火），火灾记录里的"发现日期"也不一定是真正的起火日期。用 3 天的窗口，这些时间上的误差就不会把标签弄错。

举个例子：

```
7 月 10 日（第 0 天）：格子 A 被雷打了 15 次，DMC 很高
7 月 12 日（第 2 天）：格子 A 发现一起雷击火
→ 7 月 10 日这条数据的答案 = 1
→ 7 月 9 日这条数据的答案也 = 1（第 3 天发现，也在 3 天窗口里）
```

**MVP 阶段只用第 0 天及以前的信息**，不用天气预报。以后可以接上天气预报，给第 1–3 天提供"未来的天气"，预计能明显提升效果（见 Part 3 第 4 步的"上限实验"和 Part 4 的"MVP 之后再做的事"）。

### 怎么算"预测得好"

不用准确率，用这两个指标：

```
主指标：PR-AUC
  → 比较模型好坏，不受阈值影响
  两个词先搞懂：
    精确率（Precision）= 标"危险"的格子里，真着火的比例（报警准不准）
    召回率（Recall）   = 真着火的格子里，被标"危险"的比例（漏没漏）
  阈值（Threshold）从高往低调 → 标出的格子越来越多 → 召回率上升、精确率通常下降
  把每个阈值下的（召回率, 精确率）连成一条曲线，曲线下面积就是 PR-AUC（0~1，越大越好）
  例：每 1000 个格子-天里只有 2 个着火
      瞎猜的 PR-AUC ≈ 0.002（= 着火比例）
      模型 PR-AUC = 0.05 → 看着小，其实比瞎猜好 25 倍
  为什么不用准确率（Accuracy）：全猜"不着火"也有 99.8% 准确率，毫无意义

业务指标：前 K% 召回率（Recall at Top K%），K 取 1%、2%、5%、10% 四档
  → 每天只标出风险最高的 K% 格子，能抓到多少比例的火
  例：两省约 1.6 万个格子，测试年份里一共 3000 条"答案 = 1"的数据（格子-天）
      （下面的命中数只是示意）

  档位   每天标出的格子   被标出的"答案 = 1"   召回率   随便标能抓到
  前 1%       160              900           30%        约 1%
  前 2%       320             1250           42%        约 2%
  前 5%       800             1900           63%        约 5%
  前 10%     1600             2400           80%        约 10%

  为什么要四档：不同的人力预算对应不同档位
    → 巡查人手很紧，只能盯 1% 的格子：看"前 1%"
    → 人手宽裕，能覆盖 10%：看"前 10%"
  四档连起来看，就能知道"多投入一倍巡查，能多抓多少火"
```

**目标不定绝对数字**，而是和**基线**比：

```
基线 1：只用 FWI 一个数打分（"火险指数越高越危险"）
基线 2：逻辑回归 + FWI 各指标
MVP 成功的标准：LightGBM 在 PR-AUC 和四档召回率上都明显超过两个基线
```

### Demo 要展示什么

MVP 用的是历史数据，所以 demo 采用"**回放模式**"：选测试年份里的某一天，假装"现在就是那一天"，看模型当时会怎么预测，再和后来真实发生的火对照。

```
Demo 页面（一个网页小应用）：
  ① 地图：Alberta + BC 的 10km 风险地图，选一天，显示未来 3 天的着火风险
  ② 对照：把这 3 天里真实发生的火点叠在地图上，看是不是落在红色区域
  ③ 解释：点一个格子，用 SHAP 显示"为什么这里风险高"（比如：前 3 天对流强 + DMC 高）
  ④ 成绩单：模型和 FWI 基线的 PR-AUC、前 1%/2%/5%/10% 召回率对比
  ⑤ Okanagan 专页：放大到 Okanagan 地区，单独显示验证成绩
```

最有说服力的展示是挑一个真实的大火日：**看模型是不是提前几天就把那片区域标红了**。

## Part 2：数据

### 一句话总结

> 火灾记录给答案，天气和 FWI 给主要线索，雷电、可燃物、道路和日历再补充线索，全部对齐到"格子 × 天"，拼成一张大表，交给 LightGBM。

| # | 数据 | 用来填哪些列 | 来源 |
|---|---|---|---|
| 1 | **历史火灾记录** | 答案（标签） | Alberta、BC 历史火灾数据 |
| 2 | **历史天气** | 气温、湿度、风速、降雨、积雪 | ERA5-Land |
| 3 | **火险指数 FWI** | FFMC、DMC、DC、ISI、BUI、FWI | 用第 2 类自己算 |
| 4 | **雷电** | 雷暴强度、闪电次数 | ERA5 的 CAPE；2018 年后加 GOES GLM |
| 5 | **可燃物** | 针叶林、草地等占比 | FBP 可燃物类型图 |
| 6 | **人类活动 + 日历** | 道路、人口、周末、节假日 | 国家道路网、人口普查、`holidays` |

第 1、2 类最重要，其余 4 类让模型更准。每一类的链接和许可见下面的总表。

### 数据源总表

#### 标签：历史火灾

| 数据 | 链接 | 许可 | 费用 | 备注 |
|---|---|---|---|---|
| **加拿大国家火灾数据库（Canadian National Fire Database，CNFDB）**，火点数据 | [下载页](https://cwfis.cfs.nrcan.gc.ca/datamart/download/nfdbpnt) · [元数据](https://cwfis.cfs.nrcan.gc.ca/datamart/metadata/nfdbpnt) | [加拿大开放政府许可（Open Government Licence – Canada）](https://open.canada.ca/en/open-government-licence-canada)；元数据里还提到一份最终用户协议，要读一下 | 免费 | 全国统一格式，有起火原因；官方说明数据"不完整、也不是没有错误" |
| **Alberta 历史野火数据**（2006–2025） | [数据页](https://open.alberta.ca/opendata/wildfire-data) · [数据字典](https://open.alberta.ca/dataset/a221e7a0-4f46-4be7-9c5a-e29de9a3447e/resource/1b635b8b-a937-4be4-857e-8aeef77365d2/download/fp-historical-wildfire-data-dictionary-2006-2023.pdf) | [Alberta 开放政府许可（Open Government Licence – Alberta）](https://open.alberta.ca/licence) | 免费 | 比 CNFDB 更详细，Alberta 部分优先用它 |
| **BC 历史火灾事件位置**（BC Wildfire Fire Incident Locations – Historical） | [Open Canada 页面](https://open.canada.ca/data/en/dataset/e2dadc60-292f-4d98-b42b-56ca9e4fe694) | BC 开放政府许可（Open Government Licence – British Columbia） | 免费 | 包含"疑似火、烟雾误报"等，**要过滤只留真正的火**；每年 4 月 1 日更新上一季 |
| **NASA FIRMS 卫星火点**（VIIRS / MODIS） | [FIRMS](https://firms.modaps.eosdis.nasa.gov/) | [NASA 地球科学数据使用政策](https://www.earthdata.nasa.gov/learn/use-data/data-use-policy)：无使用限制，强烈要求注明引用 | 免费 | 用来核对和补充标签，不作为主标签 |

#### 天气和火险指数

| 数据 | 链接 | 许可 | 费用 | 备注 |
|---|---|---|---|---|
| **ERA5-Land 逐小时数据**（约 9km） | [CDS 数据页](https://cds.climate.copernicus.eu/datasets/reanalysis-era5-land) | CC BY 4.0（页面标注"CC-BY licence"） | 免费，要注册账号 | 气温、湿度、风、降雨、积雪，**主要天气来源** |
| **ERA5 单层逐小时数据**（约 25km） | [CDS 数据页](https://cds.climate.copernicus.eu/datasets/reanalysis-era5-single-levels) | CC BY 4.0（同上） | 免费 | 取**对流有效位能（Convective Available Potential Energy，CAPE）**和对流降水，当作雷电的替代指标 |
| **CEMS 火险指数历史数据**（基于 ERA5 算好的 FWI 等） | [EWDS 数据页](https://ewds.climate.copernicus.eu/datasets/cems-fire-historical-v1) | 在数据页上确认（Copernicus 许可） | 免费 | 用来**核对**自己算的 FWI，或者偷懒直接用 |
| **CWFIS 数据集市**（加拿大官方的每日 FWI 等格网产品） | [CWFIS Datamart](https://cwfis.cfs.nrcan.gc.ca/datamart) | 加拿大开放政府许可 | 免费 | 可选，用来对照官方 FWI |

#### 雷电

| 数据 | 链接 | 许可 | 费用 | 备注 |
|---|---|---|---|---|
| **GOES 卫星闪电成像仪**（Geostationary Lightning Mapper，GLM），L2 闪电数据 | [AWS 开放数据](https://registry.opendata.aws/noaa-goes/)（文件夹前缀 `GLM-L2-LCFA`） · [NOAA 数据目录](https://catalog.data.gov/dataset/noaa-goes-r-series-geostationary-lightning-mapper-glm-level-2-lightning-detection-events-g) | NOAA 开放数据："可以随意使用"，要求注明出处，不能暗示 NOAA 背书 | 免费 | **2018 年前后才开始有**；高纬度地区的覆盖情况需要实际检查 |
| 加拿大雷电探测网（Canadian Lightning Detection Network，CLDN） | 联系加拿大环境与气候变化部（ECCC） | 需询问 | **可能收费** | 精度最好；MVP 不用，等用数据证明雷电特征值钱再考虑 |

#### 可燃物、人类活动、边界

| 数据 | 链接 | 许可 | 费用 | 备注 |
|---|---|---|---|---|
| **FBP 可燃物类型 2024**（30m） | [geo.ca 记录](https://app.geo.ca/en-ca/map-browser/record/4e66dd2f-5cd0-42fd-b82c-a430044b31de) · [CWFIS 元数据](https://cwfis.cfs.nrcan.gc.ca/datamart/metadata/fbp) | 加拿大开放政府许可（在记录页上确认） | 免费 | 官方说明这张图不适合直接用于实际火灾指挥，当特征用没问题 |
| **国家道路网（National Road Network，NRN）** | [Open Canada 页面](https://open.canada.ca/data/en/dataset/3d282116-e556-400c-9306-ca1a3cada77f) | 加拿大开放政府许可 | 免费 | 按省下载 |
| **2021 年人口普查边界和人口** | [边界文件](https://open.canada.ca/data/dataset/ef70dc3b-1069-4037-9bce-61f47e628a1d) · [普查小区边界](https://www150.statcan.gc.ca/en/catalogue/92-169-X) | [加拿大统计局开放许可（Statistics Canada Open Licence）](https://www.statcan.gc.ca/en/reference/licence) | 免费 | 算每个格子的人口 |
| **原住民土地法定边界**（Aboriginal Lands of Canada Legislative Boundaries） | [Open Canada 页面](https://open.canada.ca/data/en/dataset/522b07b9-78e2-4819-b736-ad9208eb1067) | 加拿大开放政府许可 | 免费 | 用来画出 Okanagan 验证区域 |

#### 日历

| 数据 | 链接 | 许可 | 费用 |
|---|---|---|---|
| 加拿大和各省节假日（Python `holidays` 库） | [GitHub](https://github.com/vacanza/holidays) | MIT | 免费 |

### 软件工具

全部是开源免费，许可都允许商用：

| 工具 | 用途 | 许可 |
|---|---|---|
| [xclim](https://github.com/Ouranosinc/xclim) | 从天气数据计算 FWI 各指标（内置加拿大 FWI 系统） | Apache 2.0 |
| [cdsapi](https://github.com/ecmwf/cdsapi) | 从哥白尼平台批量下载 ERA5 | Apache 2.0 |
| [xarray](https://github.com/pydata/xarray) | 处理网格天气数据 | Apache 2.0 |
| [GeoPandas](https://github.com/geopandas/geopandas) | 处理火点、道路、边界等地图数据 | BSD-3 |
| [pandas](https://github.com/pandas-dev/pandas) | 表格数据 | BSD-3 |
| [LightGBM](https://github.com/microsoft/LightGBM) | 主力模型 | MIT |
| [scikit-learn](https://github.com/scikit-learn/scikit-learn) | 逻辑回归基线、评估指标、概率校准 | BSD-3 |
| [SHAP](https://github.com/shap/shap) | 解释模型 | MIT |
| [Optuna](https://github.com/optuna/optuna) | 自动调参 | MIT |
| [Streamlit](https://github.com/streamlit/streamlit) | 做 demo 网页 | Apache 2.0 |
| [Folium](https://github.com/python-visualization/folium) | 在 demo 里画交互地图 | MIT |

### 许可要注意的地方

```
① 几乎所有数据都要求"注明出处"：demo 和产品里要有一个"数据来源"页面，
  按每个许可要求的格式列出来
② 不要用 Google Earth Engine 做核心流程：它商用要付费授权
③ CNFDB 的元数据提到一份"最终用户协议"，BC 数据写着"不能用于法律目的"，
  正式商用前要读原文
④ NOAA 要求不能暗示 NOAA 背书 Loonterra 的产品
```

## Part 3：怎么做

### 第 1 步：数据管道

```
① 画格子：Alberta + BC 全境切成 10km × 10km，约 1.6 万个格子
② 时间：  2006–2025 年，每年火灾季（4 月–10 月，约 214 天）
③ 标签：  把火点放进格子，按"未来 3 天内有没有火"打标签
④ 特征：  把天气、FWI、雷电等数据都对齐到"格子 × 天"
```

数据量估算：

```
1.6 万格子 × 214 天 × 20 年 ≈ 6800 万行
→ 不着火的行随机只留 10%，剩下约 700 万行，32GB 内存的电脑就能处理
```

**标签清洗**（最值得花时间的地方）：

| 问题 | 处理 |
|---|---|
| BC 数据里有"疑似火、烟雾误报" | 只留确认的真实火灾 |
| 计划烧除（Prescribed Burn） | 删掉 |
| 同一场火被记录两次（CNFDB 和省数据重复） | Alberta 用省数据、BC 用省数据，CNFDB 只用来核对 |
| 位置落在湖里、省界外 | 删掉或修正 |
| 起火原因不明 | 单独一类，先不进人为火 / 雷击火模型 |

**检查点**：清洗完以后，每年的火灾数量要和两省政府公布的年度统计大致对得上。

**FWI 自己算**：用 xclim 从 ERA5-Land 算 FFMC、DMC、DC、ISI、BUI、FWI。注意 FWI 要用**当地正午**的天气算，每年春天 DC 的起始值也要处理好（见 [可燃物湿度辅助系统](/ai-wildfire/cffdrs#part-3-可燃物湿度辅助系统简介-给-fwi-打补丁)）。算完和 CEMS 的 FWI 数据对照一下，差太多就说明哪里算错了。

### 第 2 步：特征

| 类别 | 特征 | 来源 |
|---|---|---|
| 干燥程度 | FFMC、DMC、DC、ISI、BUI、FWI | 自己算 |
| 天气 | 正午气温、湿度、风速，24 小时降雨 | ERA5-Land |
| 过去几天 | 距离上次明显降雨几天、过去 7 天降雨量、FFMC 3 天变化 | 自己算 |
| 雷电（替代） | 当天和过去 3 天的最大 CAPE、对流降水 | ERA5 |
| 雷电（实测，2018 年后） | 当天和过去 3 天的闪电次数 | GOES GLM |
| 季节 | 一年中的第几天、积雪化完了多少天 | ERA5-Land |
| 可燃物 | 格子里各类可燃物的占比（针叶林、草地……） | FBP 可燃物图 |
| 人类活动 | 道路总长度、离最近道路的距离、人口 | NRN、人口普查 |
| 日历 | 是不是周末、是不是长周末 | `holidays` |
| 地区 | 属于 Alberta 还是 BC | 边界 |

注意：**不要用"这个格子历史上着过几次火"**这种特征，除非只用训练年份来算，否则就是数据泄漏。

### 第 3 步：基线

```
基线 1：FWI 打分。每天按 FWI 从高到低给格子排序
基线 2：逻辑回归 + FWI 各指标
→ 算出两个基线在测试年份的 PR-AUC 和前 1%/2%/5%/10% 召回率，这是"及格线"
```

### 第 4 步：LightGBM

```
数据切分（按年份）：
  训练集：2006–2021 年
  验证集：2022–2023 年（用来调参数、选阈值；2023 年是破纪录的火灾年，正好检验极端情况）
  测试集：2024–2025 年（最后只用一次）

两个模型：
  人为火模型：标签只算人为原因的火
  雷击火模型：标签只算雷击原因的火
  最终风险 ≈ 人为火概率 + 雷击火概率

处理不平衡：不着火的行只留 10% + 类别权重
概率校准：  用验证集做校准，让"10%"真的代表 10%
调参：      Optuna 跑一个晚上就够，不要花太多时间
```

两个额外实验，回答"值不值得花钱"的问题：

```
雷电实验：只用 2018 年以后的数据，比较"CAPE 替代"和"GLM 实测"差多少
  → 差得多，说明值得研究付费的 CLDN 数据
  → 差得少，就继续用免费的

上限实验：把第 1–3 天"真实发生的"天气当成"完美的天气预报"加进特征
  → 看效果能提升多少，就知道以后接天气预报大概能带来多大的提升
```

### 第 5 步：Okanagan 验证

```
验证区域：Okanagan 保留地边界向外扩 50km 的范围（边界来自"原住民土地法定边界"数据）
验证方法：
  ① 用正常训练好的模型，只在这个区域的测试年份算指标
  ② "搬家测试"：训练时把这个区域的数据全部去掉，再在这个区域测试
     → 看模型搬到一个没见过的地方还准不准
```

Okanagan 和 Alberta 的规律很不一样（人为火更多、夏末高发、居民区和公路边多），如果 Okanagan 的成绩明显比全省差，优先检查人类活动类特征够不够细。

注意：区域小、测试年份里的火灾数量少，指标会**波动很大**。汇报时要同时给出火灾样本数，比如"测试期间该区域共 40 起火"，不要只报一个百分比。

### 第 6 步：做 Demo

```
工具：Streamlit 做网页 + Folium 画地图
数据：提前把测试年份每天的预测结果算好存起来，demo 只负责读取和显示
      → 不需要服务器实时算，普通电脑就能跑
内容：Part 1 "Demo 要展示什么"里的 5 项
```

## Part 4：资源、风险和以后的事

### 资源估算

```
数据：     0 元（全部免费公开数据）
软件：     0 元（全部开源）
算力：     一台 32GB 内存的电脑；没有的话，租普通 CPU 云服务器，每月几十加元
存储：     两省 20 年的 ERA5 数据，大约几十 GB 到上百 GB（取决于下载多少变量）
人力：     最大的成本。数据整理通常占整个项目 60–70% 的时间
```

### 主要风险

| 风险 | 应对 |
|---|---|
| 标签质量差（发现日期 ≠ 起火日期、重复记录） | 3 天预测窗口 + 认真清洗 + 和官方年度统计对照 |
| 雷电数据不够好 | 先用免费的 CAPE + GLM，用"雷电实验"决定要不要买 CLDN |
| 2018 年以前没有 GLM 实测雷电 | 雷击火模型先用 CAPE 替代；GLM 版本只在 2018 年后训练和比较 |
| Okanagan 样本太少，指标不稳定 | 同时报样本数；以"搬家测试"为主要依据 |
| 自己算的 FWI 有错 | 和 CEMS、CWFIS 的官方 FWI 对照 |
| 数据许可理解错 | 商用前逐条读许可原文，必要时请律师看 |

### MVP 之后再做的事

```
① 接天气预报：给第 1–3 天提供预报天气，从"回放"变成"真的预测未来"
   首选候选：NOAA GEFSv12（2000–2019 回算预报 + 2020 年 9 月起的业务预报，同一个模型、免费、可商用）
   训练和上线要用同一个模型的预报；Google Maps 天气 API 没有历史预报，不能用来训练
   测试时必须用"当时真实发布的预报"，不能用事后的真实天气
② 缩小格子：Okanagan 等重点区域试 5km 或更细
③ 加卫星植被数据：比如植被指数，改善春季草地火的预测
④ 和 OKIB 等社区合作：拿到本地数据后，遵守原住民数据主权的 OCAP® 原则
⑤ 第二层（无人机调度）：等试点位置等商业问题定下来再做
```

## Part 5：执行规格（给写代码的人和 AI）

Part 1–4 讲"为什么"，这一部分把每件事定死成"具体怎么做"，照着做就不用再讨论。标着"**默认**"的地方是暂定的做法，有更好的理由可以改，改了要记到 [进度记录](#进度记录)。

### 关键定义

**格子（Grid）**

```
范围：    Alberta + BC 两省陆地
投影：    加拿大 Albers 等积投影（Canada Albers Equal Area Conic，ESRI:102001）
          → 用"等积"投影，每个格子的面积都一样是 100 km²
大小：    10km × 10km，约 1.6 万个格子
格子编号：cell_id，按行列编号，例如 "r0123_c0456"
属于哪个省：格子面积一半以上在哪个省就算哪个省（默认）
不要的格子：一半以上是水面或省界外的格子（默认）
```

**一天（Day）和预测时间**

```
时区：      用当地标准时间（Local Standard Time，LST），不用夏令时
            BC = UTC−8，Alberta = UTC−7（ERA5 是 UTC 时间，要换算）
预测时间：  第 0 天结束时（23:59 LST）出预测
能用的信息：第 0 天 24:00 以前已经发生的一切
火灾季：    每年 4 月 1 日 – 10 月 31 日，共 214 天
```

**标签（答案）**

```
label_all(格子 c, 第 0 天 d) = 1  如果第 d+1、d+2、d+3 天里，格子 c 至少发现 1 起火
                             = 0  否则
"哪一天"看火灾记录里的发现日期（Discovery Date）
第 0 天当天发现的火，不算进这一行的答案

分原因的标签：
  label_human     只算人为原因的火
  label_lightning 只算雷击原因的火
  原因不明的火：  只算进 label_all，不进两个分模型（默认）
```

一个例子：

```
格子 A 在 7 月 12 日发现一起雷击火
→ 7 月 9 日、10 日、11 日这三行：label_all = 1，label_lightning = 1，label_human = 0
→ 7 月 12 日这一行：答案只看 13–15 日，跟这起火无关
```

**评估指标的计算方法**

```
PR-AUC：    用 scikit-learn 的 average_precision_score，在完整的测试集上算（不降采样）
前 K% 召回率：
  ① 每一天，把这一天所有格子按风险从高到低排序
  ② 取前 K% 的格子（K = 1、2、5、10）
  ③ 召回率 = 所有天里"被选中且答案 = 1"的行数 ÷ 所有"答案 = 1"的行数
  计数单位是"格子-天"，不是"起火次数"
```

### 大表的格式

最终产出一张表，每一行 = 一个格子 × 一天。存成 Parquet 文件（按年份分文件）。

| 列名 | 含义 | 单位 | 来源 |
|---|---|---|---|
| `cell_id` | 格子编号 | — | 格子 |
| `date` | 第 0 天的日期 | — | — |
| `province` | `AB` 或 `BC` | — | 边界 |
| `split` | `train` / `valid` / `test` | — | 按年份 |
| `doy` | 一年中的第几天 | 1–366 | 日历 |
| `is_weekend` | 第 0 天是不是周末 | 0/1 | 日历 |
| `is_holiday` | 第 0–3 天里有没有法定假日 | 0/1 | `holidays` |
| `temp_noon` | 正午气温 | °C | ERA5-Land |
| `rh_noon` | 正午相对湿度 | % | ERA5-Land（用气温和露点算） |
| `wind_noon` | 正午风速 | km/h | ERA5-Land |
| `precip_24h` | 前一天正午到当天正午的降雨 | mm | ERA5-Land |
| `precip_7d` | 过去 7 天累计降雨 | mm | 自己算 |
| `days_since_rain` | 距离上次 ≥ 2mm 降雨的天数（默认阈值） | 天 | 自己算 |
| `snow_free_days` | 今年积雪化完后过了多少天 | 天 | ERA5-Land |
| `ffmc` `dmc` `dc` `isi` `bui` `fwi` | FWI 系统 6 个指标 | — | xclim 自己算 |
| `ffmc_chg_3d` | FFMC 和 3 天前相比的变化 | — | 自己算 |
| `cape_max_0d` `cape_max_3d` | 当天、过去 3 天的最大 CAPE | J/kg | ERA5 |
| `cp_0d` `cp_3d` | 当天、过去 3 天的对流降水 | mm | ERA5 |
| `glm_flash_0d` `glm_flash_3d` | 当天、过去 3 天的闪电次数；2018 年以前留空 | 次 | GOES GLM |
| `pct_conifer` `pct_deciduous` `pct_mixed` `pct_grass` `pct_slash` `pct_nonfuel` | 格子里各类可燃物的面积占比 | 0–1 | FBP 可燃物图 |
| `road_km` | 格子里道路总长度 | km | NRN |
| `dist_road_km` | 格子中心到最近道路的距离 | km | NRN |
| `population` | 格子里的人口 | 人 | 2021 年人口普查 |
| `label_all` `label_human` `label_lightning` | 答案 | 0/1 | 火灾记录 |

LightGBM 能直接处理空值，所以 2018 年以前的 GLM 列留空就行，不用填 0（填 0 会被误以为"没打雷"）。

### 代码和文件结构

代码放在单独的仓库里，不放在这个笔记网站的仓库（仓库名待定）。建议的结构：

```
loonterra-wildfire-mvp/
├── configs/mvp.yaml          # 年份、格子大小、阈值等参数，全部写在这里
├── data/
│   ├── raw/<数据源>/          # 原始下载，永远不改
│   ├── interim/               # 清洗后的中间结果（火点、日天气……）
│   └── processed/             # 最终大表 table_<年份>.parquet
├── src/
│   ├── grid.py                # 第 1 步：画格子
│   ├── labels.py              # 第 1 步：火灾清洗 + 打标签
│   ├── weather.py             # 第 1 步：ERA5 下载和对齐
│   ├── fwi.py                 # 第 1 步：算 FWI
│   ├── lightning.py           # 第 2 步：CAPE、GLM
│   ├── static_features.py     # 第 2 步：可燃物、道路、人口
│   ├── build_table.py         # 第 2 步：拼成大表
│   ├── baselines.py           # 第 3 步
│   ├── train.py               # 第 4 步
│   └── evaluate.py            # 指标计算（所有步骤共用同一份）
├── reports/                   # 每一步的检查结果和成绩
└── app/                       # 第 6 步：Streamlit demo
```

环境：Python 3.11 以上，用到的库见 Part 2 的"软件工具"。

### 任务清单

状态：⬜ 没开始　🟡 进行中　✅ 完成

| 编号 | 任务 | 产出 | 怎么算做完 | 状态 |
|---|---|---|---|---|
| T0 | 建代码仓库、写好 `configs/mvp.yaml` | 仓库 + 配置文件 | 目录结构和上面一致 | ⬜ |
| T1 | 画格子 | `grid.parquet`（cell_id、省份、几何形状） | 格子数约 1.6 万；画在地图上和两省边界对得上 | ⬜ |
| T2 | 下载并清洗火灾记录 | `fires_clean.parquet`（日期、位置、原因、cell_id） | 每年火灾数量和两省官方年度统计大致对得上；人为 / 雷击 / 不明三类的比例写进报告 | ⬜ |
| T3 | 打标签 | 每个"格子 × 天"的 3 个标签 | 答案 = 1 的比例算出来写进报告（预计远低于 1%） | ⬜ |
| T4 | 下载 ERA5-Land、ERA5 | `data/raw/era5*` | 2006–2025 年 4–10 月全部下载完，没有缺的天 | ⬜ |
| T5 | 算 FWI | 每个格子每天的 6 个指标 | 和 CEMS 的 FWI 对照，相关系数高、没有明显偏差 | ⬜ |
| T6 | 雷电特征 | CAPE、对流降水；2018 年后的 GLM | 检查 GLM 在两省北部有没有覆盖 | ⬜ |
| T7 | 不随时间变的特征 | 可燃物、道路、人口 | 每个格子都有值 | ⬜ |
| T8 | 拼大表 | `table_<年份>.parquet` | 列和"大表的格式"一致；没有用到第 0 天以后的信息 | ⬜ |
| T9 | 基线 | 两个基线在调参集（2022–2023）上的成绩 | 成绩写进报告 | ⬜ |
| T10 | LightGBM（人为火 + 雷击火） | 两个模型 + 校准 | 在调参集上明显超过两个基线 | ⬜ |
| T11 | 雷电实验 | CAPE vs GLM 的对比 | 结论写进报告 | ⬜ |
| T12 | 上限实验 | 加"完美天气"后的提升 | 提升多少写进报告 | ⬜ |
| T13 | 测试集最终成绩 | 2024–2025 的成绩单 | 只跑一次；和基线一起汇报 | ⬜ |
| T14 | Okanagan 验证 | 正常测试 + 搬家测试 | 成绩和火灾样本数一起汇报 | ⬜ |
| T15 | Demo | Streamlit 网页 | Part 1 "Demo 要展示什么"的 5 项都有 | ⬜ |

顺序：T0 → T1 → T2、T3（先做，最快看到数据质量）→ T4–T7（可以并行）→ T8 → T9 → T10–T12 → T13 → T14 → T15。

### 必须遵守的规则

```
① 不用 2026 年及以后的任何数据
② 测试集（2024–2025）只在 T13 用一次；调参、选特征、选阈值只看 2022–2023
③ 特征只能用第 0 天 24:00 以前的信息；任何"未来的"东西都不能进特征
   （唯一的例外是 T12 上限实验，它的结果只做参考，不当正式成绩）
④ MVP 不用天气预报
⑤ 不用付费数据；不用 Google Earth Engine 做核心流程
⑥ 不用"这个格子历史上着过几次火"这类特征，除非只用训练年份来算
⑦ 不着火的行降采样（只留 10%）只在训练集做；调参集和测试集保持完整
   → 降采样会让模型输出的概率偏高，所以必须用完整的调参集做概率校准
⑧ 所有指标都用 src/evaluate.py 同一份代码算，基线和模型用同一把尺子
⑨ 改了任何"已经确定的决策"或"默认"做法，要更新本文档，并在进度记录里写原因
```

### 待确认的问题

| 问题 | 现在的默认做法 | 什么时候必须定 |
|---|---|---|
| 代码仓库叫什么、放在哪 | 待定 | T0 之前 |
| 原因不明的火怎么处理 | 只算进 `label_all` | T3 之前 |
| Okanagan 验证区域用哪几块保留地 | OKIB 所有保留地合并，向外扩 50km | T14 之前 |
| CNFDB 最终用户协议、BC "不能用于法律目的"条款 | 先用，商用前读原文 | 正式商用前 |
| GLM 在两省北部的覆盖情况 | 先检查再决定 | T6 |
| "明显降雨"的阈值 | 2mm | T8 之前可调 |

### 进度记录

每完成一个任务，或改了一个决策，就在下面加一行（最新的写在最上面）。

| 日期 | 任务 | 结果 / 变化 |
|---|---|---|
| 2026-12-17 | 计划 | 定下 MVP 只用历史天气；评估加上前 1%/2%/5%/10% 四档召回率；补全执行规格（Part 5） |

## 术语表

### 回放模式 {.ignore-header}
回放模式（Hindcast），拿历史上的某一天当成"现在"，看模型当时会怎么预测，再和后来真实发生的情况对照。

### 基线 {.ignore-header}
基线（Baseline），用来对比的简单方法，比如只用 FWI 打分。新模型至少要比基线好，才说明有进步。

### 前 K% 召回率 {.ignore-header}
前 K% 召回率（Recall at Top K%），每天只标出风险最高的 K% 格子，真实发生的火里有多少比例落在被标出的格子里。本项目看 K = 1%、2%、5%、10% 四档。

### PR-AUC {.ignore-header}
精确率-召回率曲线下面积（Area Under the Precision-Recall Curve），不受阈值影响的综合指标，适合"着火很少"的不平衡数据。

### 概率校准 {.ignore-header}
概率校准（Probability Calibration），修正模型输出的概率，让"10%"真的代表大约 10% 的情况会着火。

### 数据泄漏 {.ignore-header}
数据泄漏（Data Leakage），训练时模型无意中"看到"了测试时的答案信息，导致测试成绩虚高。

### 潜伏火 {.ignore-header}
潜伏火（Holdover Fire），雷击后先在地下闷烧几天，之后才冒出明火的火。

### CAPE {.ignore-header}
对流有效位能（Convective Available Potential Energy），衡量大气有多"不稳定"、多容易形成雷暴，这里当作雷电的替代指标。

### GLM {.ignore-header}
闪电成像仪（Geostationary Lightning Mapper），美国 GOES 气象卫星上的仪器，从太空探测闪电。

### 开放政府许可 {.ignore-header}
开放政府许可（Open Government Licence），加拿大联邦和各省发布开放数据用的许可，一般允许商用，要求注明出处。
