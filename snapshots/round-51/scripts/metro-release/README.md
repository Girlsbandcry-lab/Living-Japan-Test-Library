# 首都圈地区包构建

## SDQ20261206.4 地点纠偏

从 `4998e412` 母库读取原始地点、地理关系和逐条激活词，从 `87fb9319` 地区包读取已安装块。第五章核准的正式、储备、剔除编号和更名收在 `round50-ids.json`。在新的空目录生成候选，再从该目录逐项读回。

```text
node scripts/metro-release/round50-places.mjs build <母库region-packs> <上一版region-packs-v2> <新region-packs-v2>
node scripts/metro-release/verify-region-v2.mjs <工程根目录> <母库region-packs> <新region-packs-v2>
node scripts/metro-release/verify-round50-places.mjs <上一版region-packs-v2> <新region-packs-v2>
```

旧程序的 `catalog.json` 固定为 v20261206.3。新程序、预览和维护器默认读取工程 `data/region-pack-source.json` 指定的 `catalog-reserve-delta.json`。两个目录共用同一组不可变清单和内容块。选装更新应先随地区包发布，验证两个目录后再发布指向新入口的程序。

默认包的更新包含正式行、对应激活词、储备编号的地区归属。选装包的独立更新包含按区压缩的储备行。两个包各补一块。搜索字段沿用正式编译时的名称、别称与分类规则。以后做地点维护时，编辑文件的 `districts` 列正式行，`reserveDistricts` 列选装行，`removed` 列停用编号。可通过 `activationRows` 原样带回正式词。选装地点不加入正式激活词表。

## 地区包 v2

首次迁移取地区提交 `4998e41213b3d57f7b376a10ed764dc31ed35147` 的 `region-packs`，地图资产取工程提交 `b4e39d1f`。生成目录和原资料目录分开。两次读回分别核对物理块，以及地点、父子关系、坐标、简介、许可、旧编号与激活模式。

```text
node scripts/metro-release/build-region-v2.mjs <原地图工程> <旧region-packs> <新region-packs-v2>
node scripts/metro-release/verify-region-v2.mjs <原地图工程> <旧region-packs> <新region-packs-v2> catalog.json
```

后续维护直接读取已生成的 v2。选择文件形如 `{"ids":["000QA","00RXF"]}`。抽出的文件按行政区保存原编号和完整地点字段，供正式地点编辑、储备转正使用。需要撤下的正式编号放进 `removed`；特殊触发词可以在 `activationRows` 提供完整登记模式。修改后填写 `version` 与 `notice` 即可指定新版本及公告。

```text
node scripts/metro-release/region-v2-maintain.mjs extract <现行region-packs-v2> <选择文件> <新编辑文件>
node scripts/metro-release/region-v2-maintain.mjs apply <现行region-packs-v2> <编辑文件> <新的空发布目录>
```

后续每次热修只运行上面一条 `apply` 命令。它读取当前新版入口，将旧入口及它引用的清单、内容块原样带到新目录，最后只写新版入口。新版预览默认随工程配置，明确回放旧资料时可设 `LIVING_JAPAN_REGION_CATALOG=catalog.json`。

单区优先换数据块。多区合计差异达到相应块成本或 1.5 MB 时归并，其余情况下只保留一份当前热修。对现有热修执行 `apply`，使用 `{"districts":{},"removed":[]}` 并追加 `--compact`，可主动归并。发布目录最后写入，先在新位置核对有效行与激活模式。用过的不可变内容块可由新目录直接复用。

## SDQ20261206.1 的 42 册一句话、译名与分类

从地区分支 `802ff6af1214efbd84c577acf1a71d5b4bc243a0` 的独立工作副本开始，提供交接单指定的原始 v4.2 ZIP，以及一个空临时目录。使用 Python 3 与 Node.js，工程 Git 历史需包含 v20261205.3。构建程序校验原包和三份 JSON，再在地区副本中替换首都圈清单、目录和内容块。第二条命令使用同一组路径，从成品中逐条复读，再重新计算搜索索引。

```text
python scripts/metro-release/r46.py <region-packs> <v4.2原始ZIP> <临时目录>
python scripts/metro-release/r46_verify.py <region-packs> <v4.2原始ZIP> <临时目录>
```

536,034 个地区主记录中有 16,562 个命中交付表，另外 35 个编号由程序内置作品提供。这 35 个编号中，两家属于特色店轨，一家有显式分类补丁。独立验证的 `verified-r46.json` 记录全部 35 个编号、23 处桥梁及各目录的实际覆盖数。ZIP 和临时构建目录留在仓库外。

在工程目录用 `update-v42-author-work.mjs` 文件首行列出的参数读入上一版内置作品、两册系与分类表。`build-v42-curated.mjs` 从新分包和特色店册重建广域精选。用同一版已安装的地区清单运行 `scripts/build-capital-medium-map.mjs` 的全量构建、`--place-directory-only` 和 `--verify-positions`。地图、搜索和浏览器的实测结果见[本轮交接](../../docs/轮次交接/46_Round46_全量一句话v4_2与交互精修.md)。

## SDQ20261130.1 分包构建

以地区分支的 `a5027916`（首都圈 `SDQ20261126.3`）独立工作副本为输入。需要本工程源码、Node.js、Python 3、Git，以及用户交付的 `metro-point-fixes-SDQ20261130.json`。原补丁表留在本地。实收文件为 6,830,491 字节，SHA-256 为 `898ba9443dced46248defe819ff1b63b934ab0f9870e8a83cc071ab77ae93e90`。脚本还对三个数据段分别校验，键递归排序，数组保持原序，用无空格 UTF-8 JSON 计算。

在工程根目录执行下列命令。第一个路径指向独立工作副本中的 `region-packs`，第二个指向实收补丁，第三个选空的临时目录，两个命令使用同一组路径。

```text
python scripts/metro-release/rebuild.py <region-packs> <补丁JSON> <临时目录>
python scripts/metro-release/verify.py <region-packs> <补丁JSON> <临时目录>
```

构建程序读取全部 536,034 个点位，先对照旧分类、旧名及单子关系，再用交付的 `applyMetroPointFixesToRows` 更新点位。关系处理同时更新孩子、原容器及外层容器。轻量目录、同级地点、视口索引、激活词及地图副本按成品点位同步。名称与分类搜索使用原分包工程的生成器，从全量轻量目录和地理目录重新编译。

再次校验会直接解码成品，检查十份清单引用的全部压缩块和内部资源，核对其他九份清单与已发布基线相同。它会逐条核对 18,623 个分类、596 处单子关系、84 个新旧名称，并重新生成搜索与分类索引进行逐片比对。回执在临时目录的 `verified-release.json`。

地区清单的来源地点数按点位登记的来源计算。设施与普通点位数按最终类型另行计算。激活索引沿用已发布包的名称行数，按各个前缀下的实际记录计数。每行可以含多个输入字形；查找词总数另列为 `lookupTerms`。
