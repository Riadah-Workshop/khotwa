import Foundation
import Compression

/// A small .zip writer and reader: what an Excel file (.xlsx) is made of. No third-party code: the only help is Apple's Compression
/// framework (raw DEFLATE). Everything is little-endian, as the format says.
enum ZipError: Error {
    case notAZip
    case tooLarge
    case unreadable
}

enum CRC32 {
    private static let table: [UInt32] = (0..<256).map { index -> UInt32 in
        var value = UInt32(index)
        for _ in 0..<8 { value = (value & 1) == 1 ? (0xEDB88320 ^ (value >> 1)) : (value >> 1) }
        return value
    }

    static func checksum(_ data: Data) -> UInt32 {
        var value: UInt32 = 0xFFFFFFFF
        for byte in data { value = table[Int((value ^ UInt32(byte)) & 0xFF)] ^ (value >> 8) }
        return value ^ 0xFFFFFFFF
    }
}

private extension Data {
    mutating func put16(_ value: Int) {
        append(UInt8(value & 0xFF))
        append(UInt8((value >> 8) & 0xFF))
    }

    mutating func put32(_ value: UInt32) {
        for shift in stride(from: 0, to: 32, by: 8) { append(UInt8((value >> UInt32(shift)) & 0xFF)) }
    }

    func read16(_ at: Int) -> Int {
        Int(self[startIndex + at]) | (Int(self[startIndex + at + 1]) << 8)
    }

    func read32(_ at: Int) -> Int {
        read16(at) | (read16(at + 2) << 16)
    }
}

/// Builds a .zip in memory. Each file is deflated when that makes it smaller, and stored as it is otherwise.
struct ZipWriter {
    private struct Entry {
        let name: String
        let crc: UInt32
        let method: Int
        let packed: Data
        let size: Int
        let offset: Int
    }

    private var body = Data()
    private var entries: [Entry] = []

    mutating func add(_ name: String, _ data: Data) {
        let crc = CRC32.checksum(data)
        var method = 0
        var packed = data
        if let small = ZipWriter.deflate(data), small.count < data.count {
            method = 8
            packed = small
        }
        let nameBytes = Data(name.utf8)
        let offset = body.count
        body.put32(0x04034B50)
        body.put16(20)
        body.put16(0x0800)
        body.put16(method)
        body.put16(0)
        body.put16(0x21)
        body.put32(crc)
        body.put32(UInt32(packed.count))
        body.put32(UInt32(data.count))
        body.put16(nameBytes.count)
        body.put16(0)
        body.append(nameBytes)
        body.append(packed)
        entries.append(Entry(name: name, crc: crc, method: method, packed: packed, size: data.count, offset: offset))
    }

    func finish() -> Data {
        var out = body
        let directoryStart = out.count
        for entry in entries {
            let nameBytes = Data(entry.name.utf8)
            out.put32(0x02014B50)
            out.put16(20)
            out.put16(20)
            out.put16(0x0800)
            out.put16(entry.method)
            out.put16(0)
            out.put16(0x21)
            out.put32(entry.crc)
            out.put32(UInt32(entry.packed.count))
            out.put32(UInt32(entry.size))
            out.put16(nameBytes.count)
            out.put16(0)
            out.put16(0)
            out.put16(0)
            out.put16(0)
            out.put32(0)
            out.put32(UInt32(entry.offset))
            out.append(nameBytes)
        }
        let directorySize = out.count - directoryStart
        out.put32(0x06054B50)
        out.put16(0)
        out.put16(0)
        out.put16(entries.count)
        out.put16(entries.count)
        out.put32(UInt32(directorySize))
        out.put32(UInt32(directoryStart))
        out.put16(0)
        return out
    }

    /// Raw DEFLATE (what a .zip stores for method 8), or nil when the framework cannot do it.
    static func deflate(_ data: Data) -> Data? {
        guard !data.isEmpty else { return nil }
        let capacity = data.count + data.count / 10 + 64
        var out = [UInt8](repeating: 0, count: capacity)
        let written: Int = data.withUnsafeBytes { source -> Int in
            guard let base = source.bindMemory(to: UInt8.self).baseAddress else { return 0 }
            return compression_encode_buffer(&out, capacity, base, data.count, nil, COMPRESSION_ZLIB)
        }
        return written > 0 ? Data(out[0..<written]) : nil
    }
}

/// Reads the files of a .zip held in memory (stored or deflated). Sizes are checked before anything is unpacked.
struct ZipReader {
    static let maxFile = 40 * 1024 * 1024
    static let maxFiles = 400

    private struct Entry {
        let method: Int
        let packedSize: Int
        let size: Int
        let offset: Int
    }

    private let data: Data
    private var entries: [String: Entry] = [:]
    private(set) var names: [String] = []

    init(_ data: Data) throws {
        self.data = data
        guard data.count >= 22 else { throw ZipError.notAZip }
        var end = data.count - 22
        let lowest = max(0, data.count - 22 - 65_535)
        while end >= lowest, data.read32(end) != 0x06054B50 { end -= 1 }
        guard end >= lowest else { throw ZipError.notAZip }
        let count = data.read16(end + 10)
        var cursor = data.read32(end + 16)
        guard count <= ZipReader.maxFiles else { throw ZipError.tooLarge }
        for _ in 0..<count {
            guard cursor + 46 <= data.count, data.read32(cursor) == 0x02014B50 else { throw ZipError.notAZip }
            let method = data.read16(cursor + 10)
            let packed = data.read32(cursor + 20)
            let size = data.read32(cursor + 24)
            let nameLength = data.read16(cursor + 28)
            let extraLength = data.read16(cursor + 30)
            let commentLength = data.read16(cursor + 32)
            let offset = data.read32(cursor + 42)
            guard cursor + 46 + nameLength <= data.count else { throw ZipError.notAZip }
            let start = data.startIndex + cursor + 46
            let name = String(decoding: data[start..<(start + nameLength)], as: UTF8.self)
            entries[name] = Entry(method: method, packedSize: packed, size: size, offset: offset)
            names.append(name)
            cursor += 46 + nameLength + extraLength + commentLength
        }
    }

    func contains(_ name: String) -> Bool { entries[name] != nil }

    func file(_ name: String) throws -> Data {
        guard let entry = entries[name] else { throw ZipError.unreadable }
        guard entry.size <= ZipReader.maxFile else { throw ZipError.tooLarge }
        guard entry.offset + 30 <= data.count, data.read32(entry.offset) == 0x04034B50 else { throw ZipError.notAZip }
        let nameLength = data.read16(entry.offset + 26)
        let extraLength = data.read16(entry.offset + 28)
        let start = entry.offset + 30 + nameLength + extraLength
        guard start + entry.packedSize <= data.count else { throw ZipError.notAZip }
        let packed = data[(data.startIndex + start)..<(data.startIndex + start + entry.packedSize)]
        if entry.method == 0 { return Data(packed) }
        guard entry.method == 8 else { throw ZipError.unreadable }
        let capacity = max(entry.size, 1)
        var out = [UInt8](repeating: 0, count: capacity)
        let produced: Int = packed.withUnsafeBytes { source -> Int in
            guard let base = source.bindMemory(to: UInt8.self).baseAddress else { return 0 }
            return compression_decode_buffer(&out, capacity, base, packed.count, nil, COMPRESSION_ZLIB)
        }
        guard produced == entry.size else { throw ZipError.unreadable }
        return Data(out[0..<produced])
    }
}
