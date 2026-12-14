package com.riadah.khotwa.features.staff

import com.riadah.khotwa.core.StaffBatchSaved
import com.riadah.khotwa.core.post

/**
 * Saves one case for many students (StaffStore+Batch.swift). The request id inside the draft is the same on every retry of this group, so a
 * retry after a lost answer never records anyone twice (the server writes each record under an id made from the request id and the student).
 * Returns what was written and who was left out, or null when it failed (`actionError` says why; the group stays as it is).
 */
suspend fun StaffStore.saveBatch(draft: BatchCaseDraft): BatchOutcome? {
    if (saving) return null
    saving = true
    try {
        val request = OpBody("case-batch", draft.payload)
        val answer = run(asAction = true) { api.post<StaffBatchSaved, OpBody<BatchCasePayload>>("/api/data", request) } ?: return null
        reload()
        val records = answer.records ?: emptyList()
        return BatchOutcome(saved = records, skipped = answer.skipped ?: 0, skippedNames = answer.skippedNames ?: emptyList())
    } finally {
        saving = false
    }
}
