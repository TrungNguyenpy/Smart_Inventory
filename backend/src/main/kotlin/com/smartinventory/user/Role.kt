package com.smartinventory.user

enum class Role {
    OWNER, MANAGER, STAFF;

    companion object {
        fun parse(value: String): Role = valueOf(value)
        fun isValid(value: String?): Boolean = entries.any { it.name == value }
    }
}
