package com.riadah.khotwa.features.inbox

import kotlinx.serialization.Serializable

// The inbox (GET/POST /api/inbox, every signed-in role except the absence officer), as the route sends it: the inbox half of
// ios/Khotwa/Core/CafeModels.swift. Writes use OpBody and EmptyData from features/cafeteria/CafeModels.kt.

@Serializable
data class InboxItem(
    val id: String,
    val kind: String? = null,
    val category: String? = null,
    val priority: String? = null,
    val title: String,
    val preview: String? = null,
    val studentName: String? = null,
    val schoolName: String? = null,
    val createdAt: String,
    val read: Boolean,
)

@Serializable
data class InboxList(val items: List<InboxItem>, val unread: Int)

@Serializable
data class InboxFull(
    val id: String,
    val kind: String? = null,
    val category: String? = null,
    val priority: String? = null,
    val title: String,
    val body: String,
    val studentName: String? = null,
    val schoolName: String? = null,
    val createdAt: String,
    val read: Boolean,
    val expiresAt: String? = null,
)

@Serializable
data class InboxDetail(val item: InboxFull, val withdrawn: Boolean? = null)

@Serializable
data class InboxIds(val ids: List<String>)
