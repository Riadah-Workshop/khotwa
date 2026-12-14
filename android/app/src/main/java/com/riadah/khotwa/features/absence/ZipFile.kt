package com.riadah.khotwa.features.absence

import java.io.ByteArrayOutputStream
import java.util.zip.DataFormatException
import java.util.zip.Deflater
import java.util.zip.Inflater

// A small .zip writer and reader: what an Excel file (.xlsx) is made of (ios/Khotwa/Core/ZipFile.swift). No third-party code: the only
// help is java.util.zip's raw DEFLATE. Everything is little-endian, as the format says.
// Kept in the absence package because the iOS file is Core and the Android core has no copy; it is plain Kotlin and could move to core.

/** Why a .zip could not be read. */
sealed class ZipError : Exception() {
    object NotAZip : ZipError() { private fun readResolve(): Any = NotAZip }
    object TooLarge : ZipError() { private fun readResolve(): Any = TooLarge }
    object Unreadable : ZipError() { private fun readResolve(): Any = Unreadable }
}

object CRC32 {
    private val table: LongArray = LongArray(256) { index ->
        var value = index.toLong()
        repeat(8) { value = if ((value and 1L) == 1L) (0xEDB88320L xor (value ushr 1)) else (value ushr 1) }
        value
    }

    /** The checksum as an unsigned 32-bit value (0 … 0xFFFFFFFF). */
    fun checksum(data: ByteArray): Long {
        var value = 0xFFFFFFFFL
        for (byte in data) {
            value = table[((value xor (byte.toLong() and 0xFF)) and 0xFF).toInt()] xor (value ushr 8)
        }
        return value xor 0xFFFFFFFFL
    }
}

private fun ByteArrayOutputStream.put16(value: Int) {
    write(value and 0xFF)
    write((value shr 8) and 0xFF)
}

private fun ByteArrayOutputStream.put32(value: Long) {
    var shift = 0
    while (shift < 32) {
        write(((value ushr shift) and 0xFF).toInt())
        shift += 8
    }
}

private fun ByteArray.read16(at: Int): Int = (this[at].toInt() and 0xFF) or ((this[at + 1].toInt() and 0xFF) shl 8)

private fun ByteArray.read32(at: Int): Long = read16(at).toLong() or (read16(at + 2).toLong() shl 16)

/** Builds a .zip in memory. Each file is deflated when that makes it smaller, and stored as it is otherwise. */
class ZipWriter {
    private class Entry(val name: String, val crc: Long, val method: Int, val packed: ByteArray, val size: Int, val offset: Int)

    private val body = ByteArrayOutputStream()
    private val entries = mutableListOf<Entry>()

    fun add(name: String, data: ByteArray) {
        val crc = CRC32.checksum(data)
        var method = 0
        var packed = data
        val small = deflate(data)
        if (small != null && small.size < data.size) {
            method = 8
            packed = small
        }
        val nameBytes = name.toByteArray(Charsets.UTF_8)
        val offset = body.size()
        body.put32(0x04034B50L)
        body.put16(20)
        body.put16(0x0800)
        body.put16(method)
        body.put16(0)
        body.put16(0x21)
        body.put32(crc)
        body.put32(packed.size.toLong())
        body.put32(data.size.toLong())
        body.put16(nameBytes.size)
        body.put16(0)
        body.write(nameBytes)
        body.write(packed)
        entries.add(Entry(name, crc, method, packed, data.size, offset))
    }

    fun finish(): ByteArray {
        val out = ByteArrayOutputStream()
        out.write(body.toByteArray())
        val directoryStart = out.size()
        for (entry in entries) {
            val nameBytes = entry.name.toByteArray(Charsets.UTF_8)
            out.put32(0x02014B50L)
            out.put16(20)
            out.put16(20)
            out.put16(0x0800)
            out.put16(entry.method)
            out.put16(0)
            out.put16(0x21)
            out.put32(entry.crc)
            out.put32(entry.packed.size.toLong())
            out.put32(entry.size.toLong())
            out.put16(nameBytes.size)
            out.put16(0)
            out.put16(0)
            out.put16(0)
            out.put16(0)
            out.put32(0L)
            out.put32(entry.offset.toLong())
            out.write(nameBytes)
        }
        val directorySize = out.size() - directoryStart
        out.put32(0x06054B50L)
        out.put16(0)
        out.put16(0)
        out.put16(entries.size)
        out.put16(entries.size)
        out.put32(directorySize.toLong())
        out.put32(directoryStart.toLong())
        out.put16(0)
        return out.toByteArray()
    }

    companion object {
        /** Raw DEFLATE (what a .zip stores for method 8), or null when there is nothing to pack. */
        fun deflate(data: ByteArray): ByteArray? {
            if (data.isEmpty()) return null
            val deflater = Deflater(Deflater.DEFAULT_COMPRESSION, true)
            return try {
                deflater.setInput(data)
                deflater.finish()
                val out = ByteArrayOutputStream(data.size / 2 + 64)
                val buffer = ByteArray(8192)
                while (!deflater.finished()) {
                    val written = deflater.deflate(buffer)
                    if (written > 0) out.write(buffer, 0, written)
                }
                out.toByteArray()
            } finally {
                deflater.end()
            }
        }
    }
}

/** Reads the files of a .zip held in memory (stored or deflated). Sizes are checked before anything is unpacked. */
class ZipReader(private val data: ByteArray) {
    private class Entry(val method: Int, val packedSize: Long, val size: Long, val offset: Long)

    private val entries = mutableMapOf<String, Entry>()
    private val nameList = mutableListOf<String>()
    val names: List<String> get() = nameList

    init {
        if (data.size < 22) throw ZipError.NotAZip
        var end = data.size - 22
        val lowest = maxOf(0, data.size - 22 - 65_535)
        while (end >= lowest && data.read32(end) != 0x06054B50L) end -= 1
        if (end < lowest) throw ZipError.NotAZip
        val count = data.read16(end + 10)
        var cursor = data.read32(end + 16)
        if (count > MAX_FILES) throw ZipError.TooLarge
        repeat(count) {
            if (cursor + 46 > data.size || data.read32(cursor.toInt()) != 0x02014B50L) throw ZipError.NotAZip
            val at = cursor.toInt()
            val method = data.read16(at + 10)
            val packed = data.read32(at + 20)
            val size = data.read32(at + 24)
            val nameLength = data.read16(at + 28)
            val extraLength = data.read16(at + 30)
            val commentLength = data.read16(at + 32)
            val offset = data.read32(at + 42)
            if (cursor + 46 + nameLength > data.size) throw ZipError.NotAZip
            val name = String(data, at + 46, nameLength, Charsets.UTF_8)
            entries[name] = Entry(method, packed, size, offset)
            nameList.add(name)
            cursor += 46L + nameLength + extraLength + commentLength
        }
    }

    fun contains(name: String): Boolean = entries.containsKey(name)

    fun file(name: String): ByteArray {
        val entry = entries[name] ?: throw ZipError.Unreadable
        if (entry.size > MAX_FILE) throw ZipError.TooLarge
        if (entry.offset + 30 > data.size || data.read32(entry.offset.toInt()) != 0x04034B50L) throw ZipError.NotAZip
        val at = entry.offset.toInt()
        val nameLength = data.read16(at + 26)
        val extraLength = data.read16(at + 28)
        val start = entry.offset + 30 + nameLength + extraLength
        if (start + entry.packedSize > data.size) throw ZipError.NotAZip
        val packed = data.copyOfRange(start.toInt(), (start + entry.packedSize).toInt())
        if (entry.method == 0) return packed
        if (entry.method != 8) throw ZipError.Unreadable
        val size = entry.size.toInt()
        if (size == 0) return ByteArray(0)
        val out = ByteArray(size)
        val inflater = Inflater(true)
        var produced = 0
        try {
            // With raw DEFLATE an extra byte after the data lets the inflater see the end of the stream.
            inflater.setInput(packed + byteArrayOf(0))
            while (produced < size && !inflater.finished()) {
                val count = inflater.inflate(out, produced, size - produced)
                if (count == 0) break
                produced += count
            }
        } catch (error: DataFormatException) {
            throw ZipError.Unreadable
        } finally {
            inflater.end()
        }
        if (produced != size) throw ZipError.Unreadable
        return out
    }

    companion object {
        const val MAX_FILE = 40 * 1024 * 1024
        const val MAX_FILES = 400
    }
}
