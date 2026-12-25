# 商户编号对齐（导入 + 2026-12-24 迁移）

产品规则：**一行商户编号 = 一家商户**；简称相同、编号不同不合并；编号为空不入库。

## 日常导入

逻辑在 `server/importService.ts` + `server/merchantImportMatch.ts`：

- 仅按 `merchant_code`（文本、去首尾空格、保留前导 0）匹配或新建商户。
- 不按「简称 + 业务员」兜底。
- 空编号：跳过并在导入结果中统计 `skippedEmptyMerchantCode`。
- 邮箱自动导入走同一 `importTransactionFile` 路径。

## 自检

```bash
JWT_SECRET=your-secret npm run test:import-matching
JWT_SECRET=your-secret npx tsx tools/verify-migrate-merchant-code-1224-fixture.ts
```

## 2026-12-24 历史迁回（仅副本库）

**不会在发版或 `initSchema` 时自动执行。** 默认 dry-run，必须加 `--apply` 才写库。

```bash
export DATABASE_PATH=/path/to/production-copy.db
export JWT_SECRET=...

# 仅预览
npm run migrate:merchant-code-1224 -- \
  --report-54516685 data/fixtures/54516685_機构交易數據報表_2026-12-24.xlsx \
  --report-54516643 data/fixtures/54516643_機构交易數據報表_2026-12-24.xlsx

# 确认后写入（先备份）
npm run migrate:merchant-code-1224 -- --apply \
  --report-54516685 ... \
  --report-54516643 ...
```

步骤：按两份机构报表订单号迁回 `transactions` / `card_failure_events`（当日窗口为 `[00:00:00, 次日 00:00:00)`）→ 合并 spec 中 6 组重复编号（历史预警迁到保留商户，同期 label 合并且保留 acknowledged）→ 重算当日日汇总 → **仅**用 `recomputeCurrentPeriodAlertsForMerchants` 刷新当前周/月预警槽位（不删除 `7/6周`、`10月` 等历史行）→ 若无重复编号则尝试 `merchant_code` 唯一索引。

完整预览与保留 id 见仓库内 `spec-merchant-code-align.md`（或 PR 附件）。

## Schema 说明

- 启动时 `migrateMerchantsDropNameSalesUnique()` 会去掉旧的 `UNIQUE(name, sales_name)`，以便同一简称下多个编号共存。
- `merchant_code` 唯一索引仅在迁移脚本合并完成后调用 `tryCreateMerchantCodeUniqueIndex()`；若仍有重复编号会拒绝创建并打印原因。