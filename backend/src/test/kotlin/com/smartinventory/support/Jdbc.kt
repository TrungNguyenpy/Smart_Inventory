package com.smartinventory.support

import java.sql.Connection
import java.sql.ResultSet
import java.sql.SQLException

fun Connection.exec(sql: String, vararg params: Any?): Int =
    prepareStatement(sql).use { ps ->
        params.forEachIndexed { i, p -> ps.setObject(i + 1, p) }
        ps.executeUpdate()
    }

fun <T> Connection.query(sql: String, vararg params: Any?, map: (ResultSet) -> T): List<T> =
    prepareStatement(sql).use { ps ->
        params.forEachIndexed { i, p -> ps.setObject(i + 1, p) }
        ps.executeQuery().use { rs ->
            val out = ArrayList<T>()
            while (rs.next()) out.add(map(rs))
            out
        }
    }

fun Connection.scalarLong(sql: String, vararg params: Any?): Long = query(sql, *params) { it.getLong(1) }.single()
fun Connection.scalarString(sql: String, vararg params: Any?): String? = query(sql, *params) { it.getString(1) }.single()
fun Connection.scalarBool(sql: String, vararg params: Any?): Boolean = query(sql, *params) { it.getBoolean(1) }.single()

/** Chạy khối lệnh, trả SQLSTATE nếu có SQLException, hoặc null nếu không có lỗi. */
fun sqlStateOf(block: () -> Unit): String? =
    try {
        block()
        null
    } catch (e: SQLException) {
        e.sqlState
    }
