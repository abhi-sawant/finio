package com.slowatcoding.finio.core.statement

import com.slowatcoding.finio.core.calc.instantArg
import com.slowatcoding.finio.core.calc.matchStatement
import com.slowatcoding.finio.core.calc.withCleared
import com.slowatcoding.finio.core.golden.Golden
import com.slowatcoding.finio.core.golden.b
import com.slowatcoding.finio.core.golden.d
import com.slowatcoding.finio.core.golden.i
import com.slowatcoding.finio.core.golden.s
import com.slowatcoding.finio.core.model.Transaction
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.File

class StatementsGoldenTest {
    private val samples = File(System.getProperty("finio.fixtures"), "statements")

    private fun grid(e: JsonElement): Grid = Golden.decode(e)
    private fun json(grid: Grid) = JsonArray(grid.map { row -> JsonArray(row.map(::JsonPrimitive)) })
    private fun read(name: String) = readStatementFile(File(samples, name).readBytes())

    @Test
    fun matchesTypeScript() = Golden.verify("statements") { c ->
        when (c.fn) {
            "readStatementFile" ->
                json(read(c.arg(0).s).map { row -> row.map { if (it.length > 200) "${it.length}:${it.take(40)}" else it } })
            "sampleStatement" -> {
                val grid = read(c.arg(0).s)
                val columns = detectColumns(grid, false)
                JsonArray(
                    listOf(
                        Golden.encode(columns),
                        JsonArray(
                            parseStatement(grid, columns).lines.map {
                                JsonArray(listOf(JsonPrimitive(it.date), JsonPrimitive(it.type.wire), JsonPrimitive(it.amount), JsonPrimitive(it.name)))
                            },
                        ),
                    ),
                )
            }
            "readCsv" -> json(readCsv(c.arg(0).s))
            "decodeText" -> JsonPrimitive(decodeText(c.arg(0).jsonArray.map { it.i.toByte() }.toByteArray()))
            "detectColumns" -> Golden.encode(detectColumns(grid(c.arg(0)), c.arg(1).b))
            "areColumnsUsable" -> JsonPrimitive(areColumnsUsable(Golden.decode(c.arg(0))))
            "parseStatement" -> Golden.encode(parseStatement(grid(c.arg(0)), Golden.decode(c.arg(1))))
            "parseAmount" -> parseAmount(c.arg(0).s)?.let { buildJsonObject { put("value", it.value); put("mark", it.mark) } } ?: JsonNull
            "parseStatementDate" -> JsonPrimitive(parseStatementDate(c.arg(0).s, c.arg(1).b))
            "statementPartyName" -> JsonPrimitive(statementPartyName(c.arg(0).s))
            "matchExisting" ->
                JsonArray(matchExisting(Golden.decode(c.arg(0)), c.arg(1).s, Golden.decode(c.arg(2))).map(::JsonPrimitive))
            "statementTransaction" -> Golden.encode(statementTransaction(Golden.decode(c.arg(0)), c.arg(1).s, c.arg(2).s, c.arg(3).b))
            "matchStatement" -> c.arg(0).jsonObject.let { account ->
                val match = matchStatement(
                    account.getValue("id").s, account.getValue("openingBalance").d,
                    Golden.decode<List<Transaction>>(c.arg(1)), c.arg(2).instantArg, c.arg(3).d,
                )
                buildJsonObject {
                    put("rows", JsonArray(match.rows.map { JsonArray(listOf(JsonPrimitive(it.transaction.id), JsonPrimitive(it.delta), JsonPrimitive(it.cleared))) }))
                    put("clearedBalance", match.clearedBalance)
                    put("difference", match.difference)
                    put("unclearedCount", match.unclearedCount)
                }
            }
            "withCleared" -> Golden.encode(withCleared(Golden.decode(c.arg(0)), c.arg(1).s, c.arg(2).b))
            else -> null
        }
    }

    /** Files cut short or filled with junk end in a message, never in another kind of crash. */
    @Test
    fun brokenFilesAreReportedNotThrown() {
        for (file in samples.listFiles()!!.filter { it.extension in setOf("xls", "xlsx") }) {
            val bytes = file.readBytes()
            for (length in listOf(4, 8, 30, 80, 512, bytes.size / 3, bytes.size / 2, bytes.size - 40)) {
                if (length !in 4..bytes.size) continue
                try {
                    readStatementFile(bytes.copyOf(length))
                } catch (_: StatementFileException) {
                }
            }
            for (at in 0 until bytes.size step maxOf(1, bytes.size / 60)) {
                try {
                    readStatementFile(bytes.copyOf().also { it[at] = (it[at].toInt() xor 0xff).toByte() })
                } catch (_: StatementFileException) {
                }
            }
        }
        assertEquals(
            "There are no rows in that file",
            assertThrows(StatementFileException::class.java) { readStatementFile(ByteArray(0)) }.message,
        )
    }
}
