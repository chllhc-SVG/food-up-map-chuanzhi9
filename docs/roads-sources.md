# 双城离线主干道

两份 JSON 均改编自 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) 的道路数据，按 [Open Data Commons Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。可直接取用完整的[福州道路数据](../data/roads-fuzhou.json)和[武汉道路数据](../data/roads-wuhan.json)。地图库与店铺数据的来源另见项目说明。

## 数据来源与范围

两市使用 Geofabrik 的 2026 年 11 月 1 日省级快照。表中范围按西、南、东、北排列，采用 WGS84 经纬度。道路只供辨认方位，未建立通行关系，也未参与距离或行程顺序计算。

| 城市 | 快照与索引 | 裁切范围 | 折线数 | 顶点数 | 文件字节数 |
| --- | --- | --- | ---: | ---: | ---: |
| 福州 | [福建 PBF](https://download.geofabrik.de/asia/china/fujian-261101.osm.pbf) · [下载页](https://download.geofabrik.de/asia/china/fujian.html) | 119.15, 25.86, 119.46, 26.20 | 2,140 | 9,528 | 218,610 |
| 武汉 | [湖北 PBF](https://download.geofabrik.de/asia/china/hubei-261101.osm.pbf) · [下载页](https://download.geofabrik.de/asia/china/hubei.html) | 114.07, 30.31, 114.54, 30.76 | 2,621 | 14,957 | 343,843 |

福州现有 36 个带坐标条目全部位于裁切框内。武汉 312 个带坐标条目中有 310 个位于框内，「菜香根餐厅(永安正街店)」和「爱尚民宿农家菜」在框外。框内也只绘制部分等级的道路，不能据此判断店铺入口、单行方向、过街方式或实际步行距离。

## 如何重建

浏览地图使用随包的 JSON，无需下载快照。独立重建时将两份 PBF 保留原文件名放入项目的 `.local` 目录。提取脚本使用 Python 3.13.5、pyogrio 0.12.1（GDAL 3.11.4）及 Shapely 2.1.2 验证。下面的命令将结果写入单独的复核目录。

```console
python scripts/extract_roads.py --input .local --out .local/roads-check
```

1. [提取脚本](../scripts/extract_roads.py) 检查源文件的 SHA-256，读取 OSM 的 `lines` 图层，确认坐标系为 EPSG:4326。
2. 保留 `highway` 为 `motorway`、`trunk`、`primary` 的道路作为显示级别 1，保留 `secondary` 为级别 2。按城市矩形裁切，不引入路口推断或自行补线。
3. 对同级、同名的道路按重合端点合并。无名路保留独立线段，用空字符串表示名称。按 0.00008° 容差简化每条折线，经度在前、纬度在后，保留五位小数。移除连续重合点和不足两点的折线。
4. 每组给出 `name`、`level`、`lines`。同级优先排列最长连续段较长的命名道路。组内按简化前的折线长度降序排列。该顺序仅供制图选取道路标签。

## 文件核对

下载时已比对 Geofabrik 提供的[福建校验值](https://download.geofabrik.de/asia/china/fujian-261101.osm.pbf.md5)和[湖北校验值](https://download.geofabrik.de/asia/china/hubei-261101.osm.pbf.md5)。以下 SHA-256 可用于核对原始快照与提取后的文件。

| 文件 | SHA-256 |
| --- | --- |
| `fujian-261101.osm.pbf` | `ef97b7d2050677a8f8c717a0d75d968b715ebe86947402ac7834829d2d1eac24` |
| `hubei-261101.osm.pbf` | `cd99fcdfec2ef2ccd09bb465144702ba5067cad0db7a9942fb0c7a8d8c995c7c` |
| `roads-fuzhou.json` | `9baf3fe872e6d4267db53b17d1ff34cc0864d15da4b477ff1c4a19fad37b7043` |
| `roads-wuhan.json` | `808d05f3ea90e2911781899ead4d37018ba80e4c8553909504187bb00fa54e41` |
