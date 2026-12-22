package com.slowatcoding.finio.core.statement

import com.slowatcoding.finio.core.js.jsNumberToString
import com.slowatcoding.finio.core.util.isJsWhitespace
import com.slowatcoding.finio.core.util.jsTrim
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.math.BigDecimal
import java.math.MathContext
import java.math.RoundingMode
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset
import java.time.LocalDate
import java.util.zip.Inflater
import java.util.zip.InflaterInputStream
import kotlin.math.floor
import kotlin.math.min

// Port of web/src/utils/statementFile.ts — reads a bank's statement file into rows of text cells: CSV
// or TSV, the HTML tables and tab-separated text many banks save as ".xls", real Excel 97–2003 .xls
// and .xlsx.
//
// Nothing leaves the device and nothing in the file is run: formulas give their saved result. Only
// the cell text is read. Dates stored as Excel dates come out as `yyyy-MM-dd`.
//
// The patterns spell out their letters (`[A-Za-z0-9_]`, not `\w`) because Android's regex engine
// treats the shorthands as Unicode and the JVM's doesn't. XML is scanned by hand: a sheet is one
// very long line, which is more than Android's engine can match lazily.

class StatementFileException(message: String) : Exception(message)

typealias Grid = List<List<String>>

/** Larger than any real statement; keeps a wrong or hostile file from freezing the app. */
const val MAX_STATEMENT_BYTES = 10 * 1024 * 1024
private const val MAX_UNPACKED_BYTES = 60 * 1024 * 1024
private const val MAX_ROWS = 20_000
private const val MAX_COLUMNS = 100

private const val UNREADABLE = "Couldn't read that file. Try downloading it from your bank as CSV"
private const val PROTECTED = "That file has a password. Open it in Excel, save a copy without one, then import the copy"
private const val TOO_LARGE = "That file is too large to be a statement"

/** Throws [StatementFileException], whose message is written for the user, when it can't be read. */
fun readStatementFile(bytes: ByteArray): Grid {
    if (bytes.size > MAX_STATEMENT_BYTES) throw StatementFileException(TOO_LARGE)
    val grid = try {
        when {
            startsWith(bytes, 0x50, 0x4b, 0x03, 0x04) -> readXlsx(bytes)
            startsWith(bytes, 0xd0, 0xcf, 0x11, 0xe0) -> readXls(bytes)
            startsWith(bytes, 0x25, 0x50, 0x44, 0x46) ->
                throw StatementFileException("PDF statements can't be read yet. Download the statement as CSV or Excel instead")
            else -> readText(decodeText(bytes))
        }
    } catch (e: StatementFileException) {
        throw e
    } catch (_: Exception) {
        // Anything unexpected in someone else's file format ends up here, never as a crash.
        throw StatementFileException(UNREADABLE)
    }
    val rows = grid.take(MAX_ROWS)
        .map { row -> row.take(MAX_COLUMNS).map(::cleanCell) }
        .filter { row -> row.any { it.isNotEmpty() } }
    if (rows.isEmpty()) throw StatementFileException("There are no rows in that file")
    return rows
}

private fun startsWith(bytes: ByteArray, vararg signature: Int): Boolean =
    bytes.size >= signature.size && signature.indices.all { bytes[it].toInt() and 0xff == signature[it] }

private fun cleanCell(cell: String): String {
    val out = StringBuilder(cell.length)
    for (c in cell) {
        if (!isJsWhitespace(c)) out.append(c) else if (out.isNotEmpty() && out.last() != ' ') out.append(' ')
    }
    return out.toString().trimEnd(' ')
}

// ─── Text ────────────────────────────────────────────────────────────

fun decodeText(bytes: ByteArray): String {
    if (startsWith(bytes, 0xff, 0xfe)) return String(bytes, 2, bytes.size - 2, Charsets.UTF_16LE)
    if (startsWith(bytes, 0xfe, 0xff)) return String(bytes, 2, bytes.size - 2, Charsets.UTF_16BE)
    return try {
        Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString().removePrefix("\uFEFF")
    } catch (_: CharacterCodingException) {
        String(bytes, Charset.forName("windows-1252"))
    }
}

private val TABLE = Regex("<table[\\s>]", RegexOption.IGNORE_CASE)

fun readText(text: String): Grid = if (TABLE.containsMatchIn(text)) readHtmlTable(text) else readCsv(text)

/** The separator that appears most often outside quotes in the first lines. */
private fun detectSeparator(text: String): Char {
    val candidates = charArrayOf(',', '\t', ';', '|')
    val counts = IntArray(candidates.size)
    var quoted = false
    var lines = 0
    for (char in text) {
        if (char == '"') quoted = !quoted
        else if (char == '\n') { if (++lines >= 50) break }
        else if (!quoted) candidates.indexOf(char).let { if (it >= 0) counts[it]++ }
    }
    return candidates[counts.indices.maxBy { counts[it] }]
}

fun readCsv(text: String): Grid {
    val separator = detectSeparator(text)
    val rows = ArrayList<List<String>>()
    var row = ArrayList<String>()
    val cell = StringBuilder()
    var quoted = false
    fun endCell() { row.add(cell.toString()); cell.setLength(0) }
    fun endRow() { endCell(); rows.add(row); row = ArrayList() }
    var i = 0
    while (i < text.length && rows.size < MAX_ROWS) {
        val char = text[i]
        if (quoted) {
            if (char != '"') cell.append(char)
            else if (text.getOrNull(i + 1) == '"') { cell.append('"'); i++ }
            else quoted = false
        } else if (char == '"' && (cell.contentEquals("=") || jsTrim(cell.toString()).isEmpty())) {
            // `="0012"` is how some banks stop Excel from dropping leading zeros.
            cell.setLength(0)
            quoted = true
        } else if (char == separator) endCell()
        else if (char == '\n') endRow()
        else if (char != '\r') cell.append(char)
        i++
    }
    if (cell.isNotEmpty() || row.isNotEmpty()) endRow()
    return rows
}

private val ENTITIES = mapOf("amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'", "nbsp" to " ")
private val ENTITY = Regex("&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);")

private fun decodeEntities(text: String): String {
    if ('&' !in text) return text
    return ENTITY.replace(text) { match ->
        val name = match.groupValues[1]
        if (name[0] != '#') return@replace ENTITIES[name.lowercase()] ?: match.value
        val hex = name[1] == 'x' || name[1] == 'X'
        val code = if (hex) name.substring(2).toLongOrNull(16) else name.substring(1).toLongOrNull()
        if (code != null && code in 1..0x10ffff) String(Character.toChars(code.toInt())) else ""
    }
}

private const val WORD_END = "(?![A-Za-z0-9_])"
private val SCRIPT = Regex("<(script|style)$WORD_END[\\s\\S]*?</\\1>", RegexOption.IGNORE_CASE)
private val COMMENT = Regex("<!--[\\s\\S]*?-->")
private val ROW_START = Regex("<tr$WORD_END", RegexOption.IGNORE_CASE)
private val CELL_START = Regex("<t[dh]$WORD_END([^>]*)>", RegexOption.IGNORE_CASE)
private val CELL_END = Regex("</t[dh]|<t[dh]$WORD_END|</tr", RegexOption.IGNORE_CASE)
private val TAG = Regex("<[^>]*>")
private val COLSPAN = Regex("colspan\\s*=\\s*[\"']?([0-9]+)", RegexOption.IGNORE_CASE)

private fun readHtmlTable(html: String): Grid {
    val body = html.replace(SCRIPT, "").replace(COMMENT, "")
    return body.split(ROW_START).drop(1).take(MAX_ROWS - 1).map { part ->
        val row = ArrayList<String>()
        var start = CELL_START.find(part)
        while (start != null) {
            val from = start.range.last + 1
            val end = CELL_END.find(part, from)?.range?.first ?: part.length
            row.add(decodeEntities(part.substring(from, end).replace(TAG, " ")))
            val span = COLSPAN.find(start.groupValues[1])?.groupValues?.get(1)?.toIntOrNull() ?: 1
            for (i in 1 until min(span, MAX_COLUMNS)) row.add("")
            start = CELL_START.find(part, end)
        }
        row
    }
}

// ─── Shared by both Excel formats ────────────────────────────────────

/** Builds rows from cells that arrive with their position. */
private class SheetBuilder {
    val rows = ArrayList<ArrayList<String>>()
    var count = 0

    fun set(row: Int, column: Int, text: String) {
        if (text.isEmpty() || row !in 0 until MAX_ROWS || column !in 0 until MAX_COLUMNS) return
        while (rows.size <= row) rows.add(ArrayList())
        val cells = rows[row]
        while (cells.size <= column) cells.add("")
        cells[column] = text
        count++
    }
}

/** The sheet with the most in it: some banks put a cover sheet first. */
private fun fullest(sheets: List<SheetBuilder>): Grid =
    (sheets.maxByOrNull { it.count } ?: throw StatementFileException(UNREADABLE)).rows

private val BUILT_IN_DATE_FORMATS = setOf(14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 57, 58)
private val FORMAT_LITERALS = Regex("\"[^\"]*\"|\\[[^\\]]*\\]|\\\\.")

private fun isDateFormat(id: Int, code: String?): Boolean =
    if (code == null) id in BUILT_IN_DATE_FORMATS else code.replace(FORMAT_LITERALS, "").any { it in "dyDY" }

/** Excel counts days from 1900 (or 1904 in files from old Macs). */
private fun numberText(value: Double, isDate: Boolean, from1904: Boolean): String {
    if (isDate && value >= 1 && value < 100_000) {
        return LocalDate.of(1899, 12, 30).plusDays(floor(value).toLong() + if (from1904) 1462 else 0).toString()
    }
    return jsNumberToString(BigDecimal(value).round(MathContext(15, RoundingMode.HALF_UP)).toDouble())
}

/** Little-endian reads past the end throw, which [readStatementFile] reports as unreadable. */
private fun ByteArray.u16(at: Int): Int = (this[at].toInt() and 0xff) or ((this[at + 1].toInt() and 0xff) shl 8)
private fun ByteArray.i32(at: Int): Int = u16(at) or (u16(at + 2) shl 16)
private fun ByteArray.u32(at: Int): Long = i32(at).toLong() and 0xffffffffL
private fun ByteArray.f64(at: Int): Double = Double.fromBits(u32(at) or (u32(at + 4) shl 32))
/** The part of the array that exists, like `subarray` on the web. */
private fun ByteArray.slice(from: Int, to: Int): ByteArray = copyOfRange(from.coerceIn(0, size), to.coerceIn(from.coerceIn(0, size), size))

// ─── .xlsx: a zip of XML ─────────────────────────────────────────────

private fun inflate(data: ByteArray): ByteArray {
    val out = ByteArrayOutputStream(data.size * 4)
    val inflater = Inflater(true)
    try {
        InflaterInputStream(ByteArrayInputStream(data), inflater).use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                out.write(buffer, 0, n)
                if (out.size() > MAX_UNPACKED_BYTES) throw StatementFileException(TOO_LARGE)
            }
        }
    } finally {
        inflater.end()
    }
    return out.toByteArray()
}

private class ZipEntryInfo(val method: Int, val size: Int, val offset: Int)

private val TAG_PREFIX = Regex("<(/?)[A-Za-z0-9]+:")

/** Finds files in a zip through its central directory; unpacks one on demand. */
private class ZipReader(private val bytes: ByteArray) {
    private val entries = HashMap<String, ZipEntryInfo>()

    init {
        var end = bytes.size - 22
        while (end >= 0 && bytes.i32(end) != 0x06054b50) end--
        if (end < 0) throw StatementFileException(UNREADABLE)
        var at = bytes.i32(end + 16)
        repeat(bytes.u16(end + 10)) {
            if (bytes.i32(at) != 0x02014b50) throw StatementFileException(UNREADABLE)
            val nameLength = bytes.u16(at + 28)
            entries[String(bytes.slice(at + 46, at + 46 + nameLength), Charsets.UTF_8)] =
                ZipEntryInfo(bytes.u16(at + 10), bytes.i32(at + 20), bytes.i32(at + 42))
            at += 46 + nameLength + bytes.u16(at + 30) + bytes.u16(at + 32)
        }
    }

    fun file(name: String): String? {
        val entry = entries[name] ?: return null
        val start = entry.offset + 30 + bytes.u16(entry.offset + 26) + bytes.u16(entry.offset + 28)
        val data = bytes.slice(start, start + entry.size)
        val xml = String(if (entry.method == 0) data else inflate(data), Charsets.UTF_8).removePrefix("\uFEFF")
        // Some writers prefix every tag ("<x:row>"); without the prefix one set of rules fits all.
        return xml.replace(TAG_PREFIX, "<$1")
    }
}

/** The value of [name] in a tag's attributes, or null. */
private fun attribute(attributes: String, name: String): String? {
    var from = 0
    while (true) {
        val at = attributes.indexOf(name, from)
        if (at < 0) return null
        from = at + 1
        if (at > 0 && !isJsWhitespace(attributes[at - 1])) continue
        var i = at + name.length
        while (i < attributes.length && isJsWhitespace(attributes[i])) i++
        if (attributes.getOrNull(i) != '=') continue
        i++
        while (i < attributes.length && isJsWhitespace(attributes[i])) i++
        val quote = attributes.getOrNull(i)
        if (quote != '"' && quote != '\'') continue
        val end = attributes.indexOf(quote, i + 1)
        if (end < 0) continue
        return decodeEntities(attributes.substring(i + 1, end))
    }
}

/** Every `<name …>…</name>` or `<name …/>`, as (attributes, content). */
private inline fun elements(xml: String, name: String, action: (attributes: String, content: String) -> Unit) {
    val open = "<$name"
    val close = "</$name>"
    var at = xml.indexOf(open)
    while (at >= 0) {
        val afterName = at + open.length
        val next = xml.getOrNull(afterName)
        var resume = afterName
        if (next != null && (next == '>' || next == '/' || isJsWhitespace(next))) {
            val tagEnd = xml.indexOf('>', afterName)
            if (tagEnd < 0) return
            if (xml[tagEnd - 1] == '/') {
                action(xml.substring(afterName, tagEnd - 1), "")
                resume = tagEnd + 1
            } else {
                val end = xml.indexOf(close, tagEnd + 1)
                if (end >= 0) {
                    action(xml.substring(afterName, tagEnd), xml.substring(tagEnd + 1, end))
                    resume = end + close.length
                }
            }
        }
        at = xml.indexOf(open, resume)
    }
}

private val PHONETIC = Regex("<rPh$WORD_END[\\s\\S]*?</rPh>")

/** The text runs of a shared or inline string, without its phonetic guide. */
private fun richText(xml: String): String {
    val text = StringBuilder()
    elements(if ("<rPh" in xml) xml.replace(PHONETIC, "") else xml, "t") { _, run -> text.append(run) }
    return decodeEntities(text.toString())
}

private fun readXlsx(bytes: ByteArray): Grid {
    val zip = ZipReader(bytes)
    val workbook = zip.file("xl/workbook.xml") ?: throw StatementFileException(UNREADABLE)
    var from1904 = false
    elements(workbook, "workbookPr") { a, _ -> if (attribute(a, "date1904") in setOf("1", "true")) from1904 = true }

    val targets = HashMap<String, String>()
    elements(zip.file("xl/_rels/workbook.xml.rels").orEmpty(), "Relationship") { a, _ ->
        targets[attribute(a, "Id").orEmpty()] = attribute(a, "Target").orEmpty()
    }

    val strings = ArrayList<String>()
    elements(zip.file("xl/sharedStrings.xml").orEmpty(), "si") { _, item -> strings.add(richText(item)) }

    val styles = zip.file("xl/styles.xml").orEmpty()
    val formats = HashMap<Int, String>()
    elements(styles, "numFmt") { a, _ -> attribute(a, "numFmtId")?.toIntOrNull()?.let { formats[it] = attribute(a, "formatCode").orEmpty() } }
    val dateStyles = ArrayList<Boolean>()
    elements(styles, "cellXfs") { _, xfs ->
        // Only the opening tags: an <xf> may or may not have content.
        var at = xfs.indexOf("<xf")
        while (at >= 0) {
            val end = xfs.indexOf('>', at)
            if (end < 0) break
            val next = xfs[at + 3]
            if (next == '>' || next == '/' || isJsWhitespace(next)) {
                val id = attribute(xfs.substring(at + 3, end), "numFmtId")?.toIntOrNull() ?: 0
                dateStyles.add(isDateFormat(id, formats[id]))
            }
            at = xfs.indexOf("<xf", end)
        }
    }

    val sheets = ArrayList<SheetBuilder>()
    elements(workbook, "sheet") { a, _ ->
        if ((attribute(a, "state") ?: "visible") == "visible") {
            val target = targets[attribute(a, "r:id").orEmpty()].orEmpty()
            val xml = zip.file(if (target.startsWith("/")) target.substring(1) else "xl/$target")
            if (xml != null) sheets.add(readXlsxSheet(xml, strings, dateStyles, from1904))
        }
    }
    return fullest(sheets)
}

/** "C12" → column 2. */
private fun columnOf(reference: String): Int {
    var column = 0
    for (letter in reference) {
        if (letter !in 'A'..'Z' || column > MAX_COLUMNS) break
        column = column * 26 + (letter - 'A' + 1)
    }
    return column - 1
}

private fun readXlsxSheet(xml: String, strings: List<String>, dateStyles: List<Boolean>, from1904: Boolean): SheetBuilder {
    val sheet = SheetBuilder()
    var row = -1
    elements(xml, "row") { rowAttributes, cells ->
        row = attribute(rowAttributes, "r")?.toIntOrNull()?.minus(1) ?: (row + 1)
        var column = -1
        elements(cells, "c") { a, content ->
            column = attribute(a, "r")?.let(::columnOf) ?: (column + 1)
            val type = attribute(a, "t") ?: "n"
            if (type == "inlineStr") {
                sheet.set(row, column, richText(content))
            } else if (type != "e") {
                var value: String? = null
                elements(content, "v") { _, v -> if (value == null) value = v }
                value?.let { v ->
                    when (type) {
                        "s" -> sheet.set(row, column, v.trim().toIntOrNull()?.let(strings::getOrNull).orEmpty())
                        "str" -> sheet.set(row, column, decodeEntities(v))
                        "d" -> sheet.set(row, column, v.take(10))
                        "n" -> v.trim().toDoubleOrNull()?.takeIf { it.isFinite() }?.let { number ->
                            val isDate = dateStyles.getOrNull(attribute(a, "s")?.toIntOrNull() ?: 0) ?: false
                            sheet.set(row, column, numberText(number, isDate, from1904))
                        }
                    }
                }
            }
        }
    }
    return sheet
}

// ─── .xls: BIFF8 records inside an OLE container ─────────────────────

private const val END_OF_CHAIN = 0xfffffffaL

/** The streams of an OLE compound file. */
private class CompoundFile(private val bytes: ByteArray) {
    private class Entry(val start: Long, val size: Long)

    private val sectorSize = 1 shl bytes.u16(30)
    private val miniSize = 1 shl bytes.u16(32)
    private val miniCutoff = bytes.u32(56)
    /** No chain can be longer than the file; a loop in a broken one stops here. */
    private val maxSectors = (bytes.size + sectorSize - 1) / sectorSize
    private val fat: LongArray
    private val files = HashMap<String, Entry>()
    private var root = Entry(END_OF_CHAIN, 0)

    init {
        if (sectorSize !in 128..65536 || miniSize !in 16..sectorSize) throw StatementFileException(UNREADABLE)
        val perSector = sectorSize / 4
        val fatSectors = (0 until 109).mapTo(ArrayList()) { bytes.u32(76 + it * 4) }
        var difat = bytes.u32(68)
        var guard = 0
        while (difat < END_OF_CHAIN && guard++ < maxSectors) {
            val at = sectorAt(difat)
            for (i in 0 until perSector - 1) fatSectors.add(bytes.u32(at + i * 4))
            difat = bytes.u32(at + (perSector - 1) * 4)
        }
        val used = fatSectors.filter { it < END_OF_CHAIN }
        fat = LongArray(used.size * perSector) { i ->
            val at = sectorAt(used[i / perSector]) + i % perSector * 4
            // The last sector of a file cut short may be missing its end.
            if (at + 4 <= bytes.size) bytes.u32(at) else 0xffffffffL
        }

        val directory = stream(bytes.u32(48), Long.MAX_VALUE)
        for (at in 0..directory.size - 128 step 128) {
            val nameLength = (directory.u16(at + 64).coerceAtMost(64) - 2).coerceAtLeast(0)
            val entry = Entry(directory.u32(at + 116), directory.u32(at + 120))
            when (directory[at + 66].toInt()) {
                5 -> root = entry
                2 -> files[String(directory, at, nameLength, Charsets.UTF_16LE).lowercase()] = entry
            }
        }
    }

    private fun sectorAt(sector: Long): Int = min((sector + 1) * sectorSize, bytes.size.toLong()).toInt()

    private fun chain(first: Long, table: LongArray, limit: Int): List<Long> {
        val sectors = ArrayList<Long>()
        var s = first
        while (s < END_OF_CHAIN && s < table.size && sectors.size < limit) {
            sectors.add(s)
            s = table[s.toInt()]
        }
        return sectors
    }

    private inline fun join(source: ByteArray, sectors: List<Long>, size: Int, length: Long, offsetOf: (Long) -> Int): ByteArray {
        val out = ByteArray(min(length, sectors.size.toLong() * size).toInt())
        sectors.forEachIndexed { i, sector ->
            val at = offsetOf(sector)
            val count = min(min(size, out.size - i * size), source.size - at)
            if (count > 0) source.copyInto(out, i * size, at, at + count)
        }
        return out
    }

    private fun stream(first: Long, length: Long): ByteArray =
        join(bytes, chain(first, fat, maxSectors), sectorSize, length, ::sectorAt)

    operator fun get(name: String): ByteArray? {
        val entry = files[name.lowercase()] ?: return null
        if (entry.size >= miniCutoff) return stream(entry.start, entry.size)
        val miniFatBytes = stream(bytes.u32(60), Long.MAX_VALUE)
        val miniFat = LongArray(miniFatBytes.size / 4) { miniFatBytes.u32(it * 4) }
        val container = stream(root.start, root.size)
        return join(container, chain(entry.start, miniFat, miniFat.size), miniSize, entry.size) {
            min(it * miniSize, container.size.toLong()).toInt()
        }
    }
}

/** Reads the strings of an SST, which may be cut anywhere and carried on in CONTINUE records. */
private class StringReader(private val segments: List<ByteArray>) {
    private var segment = 0
    private var at = 0

    val done: Boolean get() { settle(); return segment >= segments.size }

    private fun settle() {
        while (segment < segments.size && at >= segments[segment].size) { segment++; at = 0 }
    }

    private fun byte(): Int {
        settle()
        val data = segments.getOrNull(segment) ?: throw StatementFileException(UNREADABLE)
        return data[at++].toInt() and 0xff
    }

    fun uint16(): Int = byte() or (byte() shl 8)

    private fun uint32(): Long = uint16().toLong() or (uint16().toLong() shl 16)

    private fun skip(count: Long) {
        var left = count
        while (left > 0 && !done) {
            val step = min(left, (segments[segment].size - at).toLong())
            at += step.toInt()
            left -= step
        }
    }

    fun string(length: Int): String {
        var flags = byte()
        val runs = if (flags and 0x08 != 0) uint16() else 0
        val extra = if (flags and 0x04 != 0) uint32() else 0
        val text = StringBuilder(length)
        repeat(length) {
            if (at >= segments[segment].size) {
                settle()
                // Text carried over starts with a fresh "is it 16-bit" flag.
                flags = byte()
            }
            text.append((if (flags and 0x01 != 0) uint16() else byte()).toChar())
        }
        skip(runs * 4L + extra)
        return text.toString()
    }
}

private fun rkNumber(raw: Int): Double {
    val value = if (raw and 0x02 != 0) (raw shr 2).toDouble()
    else Double.fromBits((raw.toLong() and 0xfffffffcL) shl 32)
    return if (raw and 0x01 != 0) value / 100 else value
}

private fun readXls(bytes: ByteArray): Grid {
    val file = CompoundFile(bytes)
    if (file["EncryptedPackage"] != null) throw StatementFileException(PROTECTED)
    val book = file["Workbook"] ?: throw StatementFileException(UNREADABLE)

    fun records(from: Int): Sequence<Pair<Int, ByteArray>> = sequence {
        var at = from
        while (at >= 0 && at + 4 <= book.size) {
            val length = book.u16(at + 2)
            yield(book.u16(at) to book.slice(at + 4, at + 4 + length))
            at += 4 + length
        }
    }

    var from1904 = false
    val formats = HashMap<Int, String>()
    val styleFormats = ArrayList<Int>()
    val sheetOffsets = ArrayList<Int>()
    val stringSegments = ArrayList<ByteArray>()
    var inStrings = false
    var first = true
    for ((type, data) in records(0)) {
        if (first && (type != 0x0809 || data.u16(0) != 0x0600)) throw StatementFileException(UNREADABLE)
        first = false
        if (type == 0x0a) break
        if (type == 0x2f) throw StatementFileException(PROTECTED)
        if (type == 0x3c && inStrings) { stringSegments.add(data); continue }
        inStrings = type == 0xfc
        when (type) {
            0xfc -> stringSegments.add(data.slice(8, data.size))
            0x22 -> from1904 = data.u16(0) == 1
            0x41e -> formats[data.u16(0)] = StringReader(listOf(data.slice(4, data.size))).string(data.u16(2))
            0xe0 -> styleFormats.add(data.u16(2))
            // Visible worksheets only.
            0x85 -> if (data[4].toInt() == 0 && data[5].toInt() == 0) sheetOffsets.add(data.i32(0))
        }
    }

    val strings = ArrayList<String>()
    val reader = StringReader(stringSegments)
    while (!reader.done) strings.add(reader.string(reader.uint16()))

    val dateStyles = styleFormats.map { isDateFormat(it, formats[it]) }
    fun text(value: Double, style: Int) = numberText(value, dateStyles.getOrNull(style) ?: false, from1904)

    return fullest(
        sheetOffsets.map { offset ->
            val sheet = SheetBuilder()
            var depth = 0
            var formulaCell: Pair<Int, Int>? = null
            for ((type, data) in records(offset)) {
                if (type == 0x0809) depth++
                if (type == 0x0a && --depth <= 0) break
                // A chart embedded in the sheet has records of its own.
                if (depth > 1) continue
                val row = if (data.size >= 6) data.u16(0) else 0
                val column = if (data.size >= 6) data.u16(2) else 0
                when (type) {
                    0xfd -> sheet.set(row, column, strings.getOrNull(data.i32(6)).orEmpty())
                    0x204, 0xd6 -> sheet.set(row, column, StringReader(listOf(data.slice(8, data.size))).string(data.u16(6)))
                    0x203 -> sheet.set(row, column, text(data.f64(6), data.u16(4)))
                    0x27e -> sheet.set(row, column, text(rkNumber(data.i32(6)), data.u16(4)))
                    0xbd -> {
                        var at = 4
                        var c = column
                        while (at + 6 <= data.size - 2) {
                            sheet.set(row, c, text(rkNumber(data.i32(at + 2)), data.u16(at)))
                            at += 6
                            c++
                        }
                    }
                    0x06 -> if (data.u16(12) != 0xffff) sheet.set(row, column, text(data.f64(6), data.u16(4)))
                    else if (data[6].toInt() == 0) formulaCell = row to column
                    0x207 -> formulaCell?.let { (r, c) ->
                        sheet.set(r, c, StringReader(listOf(data.slice(2, data.size))).string(data.u16(0)))
                        formulaCell = null
                    }
                }
            }
            sheet
        },
    )
}
