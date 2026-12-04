import Compression
import Foundation

/// Reads files out of a ZIP archive, such as Letterboxd's export. Only what that needs:
/// stored and deflated files, without ZIP64 or encryption.
public struct ZipArchive {
    public struct Problem: Error, Equatable {
        public let message: String
    }

    private struct Entry {
        let name: String
        let method: UInt16
        let compressed, size: Int
        let header: Int
    }

    private let data: Data
    private let entries: [Entry]

    public var names: [String] { entries.map(\.name) }

    public init(_ data: Data) throws {
        let bytes = [UInt8](data)
        self.data = Data(bytes)
        func u16(_ at: Int) throws -> Int {
            guard at >= 0, at + 2 <= bytes.count else { throw Problem(message: "This ZIP file is damaged.") }
            return Int(bytes[at]) | Int(bytes[at + 1]) << 8
        }
        func u32(_ at: Int) throws -> Int {
            let low = try u16(at), high = try u16(at + 2)
            return low | high << 16
        }

        // The end record is last, after a comment of at most 64 KB.
        var end = -1
        var at = bytes.count - 22
        while at >= max(0, bytes.count - 22 - 65_535) {
            if try u32(at) == 0x0605_4B50 { end = at; break }
            at -= 1
        }
        guard end >= 0 else { throw Problem(message: "This isn't a ZIP file.") }
        let count = try u16(end + 10)
        var next = try u32(end + 16)
        var entries: [Entry] = []
        for _ in 0..<count {
            guard try u32(next) == 0x0201_4B50 else { throw Problem(message: "This ZIP file is damaged.") }
            let nameLength = try u16(next + 28), extra = try u16(next + 30), comment = try u16(next + 32)
            guard next + 46 + nameLength <= bytes.count else { throw Problem(message: "This ZIP file is damaged.") }
            let name = String(decoding: bytes[(next + 46)..<(next + 46 + nameLength)], as: UTF8.self)
            entries.append(Entry(name: name, method: UInt16(try u16(next + 10)), compressed: try u32(next + 20), size: try u32(next + 24),
                                 header: try u32(next + 42)))
            next += 46 + nameLength + extra + comment
        }
        self.entries = entries
    }

    /// The contents of the file with this name.
    public func file(_ name: String) throws -> Data {
        guard let entry = entries.first(where: { $0.name == name }) else { throw Problem(message: "\(name) isn't in this ZIP file.") }
        let bytes = [UInt8](data)
        let header = entry.header
        guard header + 30 <= bytes.count,
              bytes[header] == 0x50, bytes[header + 1] == 0x4B, bytes[header + 2] == 0x03, bytes[header + 3] == 0x04 else {
            throw Problem(message: "This ZIP file is damaged.")
        }
        let start = header + 30 + (Int(bytes[header + 26]) | Int(bytes[header + 27]) << 8) + (Int(bytes[header + 28]) | Int(bytes[header + 29]) << 8)
        guard start + entry.compressed <= bytes.count else { throw Problem(message: "This ZIP file is damaged.") }
        let packed = Array(bytes[start..<(start + entry.compressed)])
        switch entry.method {
        case 0:
            return Data(packed)
        case 8:
            guard entry.size > 0 else { return Data() }
            guard !packed.isEmpty else { throw Problem(message: "This ZIP file is damaged.") }
            var out = [UInt8](repeating: 0, count: entry.size)
            // Apple's ZLIB is raw DEFLATE, which is what a ZIP holds.
            let written = packed.withUnsafeBufferPointer { source in
                out.withUnsafeMutableBufferPointer { target in
                    compression_decode_buffer(target.baseAddress!, entry.size, source.baseAddress!, packed.count, nil, COMPRESSION_ZLIB)
                }
            }
            guard written == entry.size else { throw Problem(message: "This ZIP file is damaged.") }
            return Data(out)
        default:
            throw Problem(message: "This ZIP file is compressed in a way Movirank can't read.")
        }
    }
}
