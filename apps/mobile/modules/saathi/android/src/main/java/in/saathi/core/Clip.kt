package dev.saathi.core

import java.nio.ByteBuffer
import java.nio.ByteOrder

/** The samples inside a 16-bit mono PCM WAV. Rejects anything else before playback. */
class Clip(val bytes: ByteArray) {
    val rate: Int
    val start: Int
    val size: Int
    val frames get() = size / 2

    init {
        require(bytes.size > 44)
        val wav = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        require(wav.getInt(0) == 0x46464952 && wav.getInt(8) == 0x45564157)
        var at = 12
        var hz = 0
        while (true) {
            require(at + 8 <= bytes.size)
            val id = wav.getInt(at)
            val n = wav.getInt(at + 4)
            at += 8
            if (id == 0x61746164) {
                // A streamed WAV can carry a placeholder length, so trust the file size.
                size = (if (n in 1..bytes.size - at) n else bytes.size - at) / 2 * 2
                break
            }
            require(n >= 0 && n <= bytes.size - at)
            if (id == 0x20746d66) {
                require(n >= 16 && wav.getShort(at).toInt() == 1 &&
                    wav.getShort(at + 2).toInt() == 1 && wav.getShort(at + 14).toInt() == 16)
                hz = wav.getInt(at + 4)
            }
            at += n + n % 2
        }
        require(hz in 8000..48000 && size > 0)
        rate = hz
        start = at
    }
}
