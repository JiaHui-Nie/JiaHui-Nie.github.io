# BIN 数据说明

本目录的 BIN 数据由公开数据集
[Techbuddie-Solutions/binlist-data](https://github.com/Techbuddie-Solutions/binlist-data)
整理而来，原数据集以 **CC BY 4.0** 许可发布，许可证全文见 `LICENSE-CC-BY-4.0.txt`。

## 数据范围

- 卡组织：Visa、Mastercard、UnionPay、American Express、JCB、Diners Club、Discover、Maestro、RuPay。
- 记录数：404,049 条（原始数据集共 458,051 条，本目录只保留上述卡组织）。
- 字段：卡组织、卡片类型、卡片分类、发卡银行、发卡国家/地区。
- 原始数据集的可见更新日期：2025-02-11。

## 目录结构

```
data/
  index.json              号段索引：前两位 → 可能的卡组织文件
  official-ranges.json    各卡组织公开主号段，仅用于查询结果校验
  <scheme>/<prefix>.json  某一卡组织、某一两位号段的 BIN 记录
```

每个号段文件是一个以 BIN 为键的对象，值为：

```json
["DEBIT", "CLASSIC", "ISSUING BANK", "US", "UNITED STATES"]
```

字段顺序：`type`、`category`、`issuer`、`alpha_2`、`country`。

## 转换说明

- 原始 CSV 中的 `brand` 映射为目录名，例如 `CHINA UNION PAY` → `unionpay`，
  `DINERS CLUB INTERNATIONAL` → `diners`。
- 按 BIN 前两位拆分文件；查询时只加载命中的号段，避免一次加载全部数据。
- 原始 `category` 字段保留不变；页面的「卡片种类 / 卡片等级」是在前端根据该字段推断的，
  并非数据源直接提供的独立字段。
- 原始数据中部分记录缺少发卡行、国家或卡片分类，页面会显示「未收录」。

## 官方号段校验

`official-ranges.json` 只保存各卡组织公开资料中的主号段，查询时用来判断 BIN 是否落在对应卡组织的公布范围内：

- **Visa**：4
- **Mastercard**：51–55、2221–2720
- **American Express**：34、37
- **JCB**：3096–3102、3112–3120、3158–3159、3337–3349、3528–3589
- **Diners Club**：3000–3059、3095、3600–3699、3800–3999
- **Discover**：6011、622126–623796、624000–626999、628200–628899、644000–658999
- **UnionPay**：62、81

主要来源：

- [Visa 8-Digit BIN Expansion FAQ](https://usa.visa.com/content/dam/VCOM/global/partner-with-us/documents/na-enca-visa-numerics-faq-merchants.pdf)
- [Mastercard 2-Series BIN Implementation](https://www.mastercard.us/content/dam/mccom/en-us/documents/merchant-2-series-BIN-impact-checklist-aug-2016.pdf)
- [American Express 商户指南](https://www.americanexpress.com/content/dam/amex/hk/ch/merchant/pdfs/HK_Merchant_Welcome_Pack_CN_0818.pdf)
- [Discover Global Network IIN Range Summary](https://www.discoverglobalnetwork.com/content/dam/discover/en_us/dgn/docs/IPP-VAR-Enabler-Compliance.pdf)
- [银联国际：银联卡卡号以 62 开头](https://www.unionpayintl.com/cardholderServ/globalCard/kr/global_3/10050502?type=1)

校验结果只说明「号段是否一致」，不会改写发卡行、发卡地区、卡片类型等字段。
Maestro、RuPay 未配置官方主号段，页面会显示「暂未收录」。

## 为什么没有直接使用卡组织官方全量数据

各卡组织的完整 BIN 表通常只向持牌机构、商户或合作伙伴开放，并附带「不得再分发/不得创建衍生作品」等条款：

- Visa 完整数据通过 VBASS 提供；Visa 印度 Simplified BIN Table 明确禁止复制、分发和创建衍生作品。
- Mastercard SBART / BIN Lookup 需要登录、申请或付费，条款禁止再分发。
- 银联卡表只向成员机构开放；Amex、JCB 的 BIN 文件在商户/合作伙伴后台。

因此本页只在公开 BIN 数据集之上增加官方号段校验，不嵌入受限制的官方全量表。

## 免责声明

公开 BIN 库不是卡组织官方注册表，号段会被重新分配，银行也会合并或更名。
查询结果仅供学习、开发和排查参考，不构成支付路由、风控或合规决策依据。
