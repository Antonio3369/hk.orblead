import { db, runTransaction } from "./db.js";
import { recomputeAlertsForMerchants } from "./alertsEngine.js";
import { SUMMARY_TABLE, recomputeTxnDailySummariesForDays } from "./txnDailySummary.js";

/** 将 absorb 商户上的数据并入 keep，并删除 absorb（空商户行） */
export function mergeMerchantRecords(keepId: number, absorbId: number): void {
  if (keepId === absorbId) return;

  const absorbDays = db
    .prepare(
      `SELECT DISTINCT substr(txn_time, 1, 10) as day FROM transactions WHERE merchant_id = ?`
    )
    .all(absorbId) as { day: string }[];
  const keepDays = db
    .prepare(
      `SELECT DISTINCT substr(txn_time, 1, 10) as day FROM transactions WHERE merchant_id = ?`
    )
    .all(keepId) as { day: string }[];
  const affectedDays = [
    ...new Set([...absorbDays, ...keepDays].map((r) => r.day).filter(Boolean)),
  ];

  runTransaction(() => {
    db.prepare(`UPDATE transactions SET merchant_id = ? WHERE merchant_id = ?`).run(keepId, absorbId);
    db.prepare(`UPDATE card_failure_events SET merchant_id = ? WHERE merchant_id = ?`).run(
      keepId,
      absorbId
    );
    db.prepare(`UPDATE follow_ups SET merchant_id = ? WHERE merchant_id = ?`).run(keepId, absorbId);
    db.prepare(`UPDATE crm_leads SET merchant_id = ? WHERE merchant_id = ?`).run(keepId, absorbId);

    db.prepare(
      `DELETE FROM leader_follow_up_reads WHERE merchant_id = ? AND EXISTS (
         SELECT 1 FROM leader_follow_up_reads k
         WHERE k.leader_user_id = leader_follow_up_reads.leader_user_id
           AND k.merchant_id = ? AND k.type = leader_follow_up_reads.type
           AND k.ref_key = leader_follow_up_reads.ref_key
       )`
    ).run(absorbId, keepId);
    db.prepare(`UPDATE leader_follow_up_reads SET merchant_id = ? WHERE merchant_id = ?`).run(
      keepId,
      absorbId
    );

    db.prepare(
      `DELETE FROM admin_follow_up_reads WHERE merchant_id = ? AND EXISTS (
         SELECT 1 FROM admin_follow_up_reads k
         WHERE k.admin_user_id = admin_follow_up_reads.admin_user_id
           AND k.merchant_id = ? AND k.type = admin_follow_up_reads.type
           AND k.ref_key = admin_follow_up_reads.ref_key
       )`
    ).run(absorbId, keepId);
    db.prepare(`UPDATE admin_follow_up_reads SET merchant_id = ? WHERE merchant_id = ?`).run(
      keepId,
      absorbId
    );

    const absorbAlerts = db
      .prepare(`SELECT id, period, current_label FROM alerts WHERE merchant_id = ?`)
      .all(absorbId) as { id: number; period: string; current_label: string }[];
    for (const a of absorbAlerts) {
      const clash = db
        .prepare(
          `SELECT id FROM alerts WHERE merchant_id = ? AND period = ? AND current_label = ?`
        )
        .get(keepId, a.period, a.current_label) as { id: number } | undefined;
      if (clash) {
        db.prepare(`DELETE FROM alerts WHERE id = ?`).run(a.id);
      } else {
        db.prepare(`UPDATE alerts SET merchant_id = ? WHERE id = ?`).run(keepId, a.id);
      }
    }

    db.prepare(`DELETE FROM ${SUMMARY_TABLE} WHERE merchant_id = ?`).run(absorbId);
    db.prepare(`DELETE FROM merchants WHERE id = ?`).run(absorbId);
  });

  recomputeTxnDailySummariesForDays(affectedDays);
  recomputeAlertsForMerchants([keepId]);
}