//! Streaming decompression of raw DEFLATE, zlib and zstd.
//!
//! JavaScript calls `dec_init(codec)`, then for each input chunk copies it into
//! the input buffer, calls `dec_input(len)` and drains with `dec_output(last)`
//! while `dec_status()` says more output is waiting. Every call returns at most
//! one output buffer, so the caller decides how much it keeps (its cap).
use alloc::boxed::Box;
use alloc::vec::Vec;
use miniz_oxide::inflate::stream::{inflate, InflateState};
use miniz_oxide::{DataFormat, MZError, MZFlush, MZStatus};
use ruzstd::decoding::errors::{FrameDecoderError, ReadFrameHeaderError};
use ruzstd::decoding::FrameDecoder;
use ruzstd::io::Read;

pub const RAW: u32 = 0;
pub const ZLIB: u32 = 1;
pub const ZSTD: u32 = 2;

pub const NEED_INPUT: u32 = 0;
pub const MORE_OUTPUT: u32 = 1;
pub const DONE: u32 = 2;

/// Longest zstd frame header; a frame starts only once this much input is waiting.
const ZSTD_HEADER_MAX: usize = 18;

enum Codec {
    Deflate(Box<InflateState>),
    Zstd { dec: FrameDecoder, skip: usize },
}

pub struct Decoder {
    codec: Codec,
    pending: Vec<u8>,
    pos: usize,
    /// Input bytes queued so far, so `used` can say where the stream ended.
    fed: usize,
    status: u32,
}

impl Decoder {
    pub fn new(codec: u32) -> Option<Self> {
        let codec = match codec {
            RAW => Codec::Deflate(InflateState::new_boxed(DataFormat::Raw)),
            ZLIB => Codec::Deflate(InflateState::new_boxed(DataFormat::Zlib)),
            ZSTD => Codec::Zstd { dec: FrameDecoder::new(), skip: 0 },
            _ => return None,
        };
        Some(Decoder { codec, pending: Vec::new(), pos: 0, fed: 0, status: NEED_INPUT })
    }

    pub fn input(&mut self, data: &[u8]) {
        self.pending.drain(..self.pos);
        self.pos = 0;
        self.pending.extend_from_slice(data);
        self.fed += data.len();
    }

    /// Input bytes the decoder has taken; once the stream is done, the offset just past its end.
    pub fn used(&self) -> usize {
        self.fed - (self.pending.len() - self.pos)
    }

    pub fn status(&self) -> u32 {
        self.status
    }

    /// Fills `out` as far as it can; `last` says no more input will come. Err on corrupt data.
    pub fn output(&mut self, out: &mut [u8], last: bool) -> Result<usize, ()> {
        if self.status == DONE {
            return Ok(0);
        }
        let (n, status) = match &mut self.codec {
            Codec::Deflate(st) => deflate(st, &self.pending, &mut self.pos, out)?,
            Codec::Zstd { dec, skip } => zstd(dec, skip, &self.pending, &mut self.pos, out, last)?,
        };
        self.status = status;
        Ok(n)
    }
}

fn deflate(st: &mut InflateState, src: &[u8], pos: &mut usize, out: &mut [u8]) -> Result<(usize, u32), ()> {
    let mut n = 0;
    loop {
        let r = inflate(st, &src[*pos..], &mut out[n..], MZFlush::None);
        *pos += r.bytes_consumed;
        n += r.bytes_written;
        match r.status {
            Ok(MZStatus::StreamEnd) => return Ok((n, DONE)),
            Ok(_) | Err(MZError::Buf) if n == out.len() => return Ok((n, MORE_OUTPUT)),
            // it stops when the input is used up, though its window may have filled before the last bits were decoded
            Ok(_) | Err(MZError::Buf) if r.bytes_consumed + r.bytes_written > 0 => {}
            Ok(_) | Err(MZError::Buf) => return Ok((n, NEED_INPUT)),
            Err(_) => return Err(()),
        }
    }
}

fn zstd(dec: &mut FrameDecoder, skip: &mut usize, src: &[u8], pos: &mut usize, out: &mut [u8], last: bool) -> Result<(usize, u32), ()> {
    let mut n = 0;
    loop {
        if n == out.len() {
            return Ok((n, MORE_OUTPUT));
        }
        let left = src.len() - *pos;
        if *skip > 0 {
            let k = (*skip).min(left);
            *pos += k;
            *skip -= k;
            if *skip > 0 {
                return Ok((n, NEED_INPUT));
            }
            continue;
        }
        if dec.is_finished() && dec.can_collect() == 0 {
            if left == 0 {
                return Ok((n, if last { DONE } else { NEED_INPUT }));
            }
            if left < ZSTD_HEADER_MAX && !last {
                return Ok((n, NEED_INPUT));
            }
            let mut s = &src[*pos..];
            match dec.reset(&mut s) {
                Ok(()) => {}
                // skippable frames (as in Blender's seek table) carry no content
                Err(FrameDecoderError::ReadFrameHeaderError(ReadFrameHeaderError::SkipFrame { length, .. })) => *skip = length as usize,
                Err(_) => return Err(()),
            }
            *pos = src.len() - s.len();
            continue;
        }
        // with fewer than 4 bytes waiting, decode_from_to may claim a split checksum it never read, so only drain
        let before = *pos;
        let (r, w) = if (left < 4 && !last) || dec.can_collect() >= out.len() - n {
            (0, dec.read(&mut out[n..]).map_err(|_| ())?)
        } else {
            dec.decode_from_to(&src[*pos..block_limit(src, *pos)], &mut out[n..]).map_err(|_| ())?
        };
        n += w;
        // a cut checksum: the decoder claims bytes that are not there, so the frame cannot end
        if r > left {
            *pos = src.len();
            return Ok((n, NEED_INPUT));
        }
        *pos += r;
        if *pos == before && w == 0 && !(dec.is_finished() && dec.can_collect() == 0) {
            return Ok((n, NEED_INPUT));
        }
    }
}

/// End of the input for one decode call: at most 8 whole blocks (each decodes to at most 128 KiB),
/// because decode_from_to decodes every block it is given, and 4-byte RLE blocks could balloon to gigabytes.
fn block_limit(src: &[u8], mut off: usize) -> usize {
    for _ in 0..8 {
        if off + 3 > src.len() {
            return src.len();
        }
        let h = src[off] as usize | (src[off + 1] as usize) << 8 | (src[off + 2] as usize) << 16;
        off += 3 + if (h >> 1) & 3 == 1 { 1 } else { h >> 3 };
        if h & 1 == 1 {
            // the last block may be followed by the frame's checksum
            return (off + 4).min(src.len());
        }
    }
    off.min(src.len())
}

static mut STATE: Option<Decoder> = None;

fn state() -> &'static mut Option<Decoder> {
    unsafe { &mut *core::ptr::addr_of_mut!(STATE) }
}

/// Starts a stream: 0 raw DEFLATE, 1 zlib, 2 zstd. Returns 0, or -1 for an unknown codec.
#[no_mangle]
pub extern "C" fn dec_init(codec: u32) -> i32 {
    *state() = Decoder::new(codec);
    if state().is_some() { 0 } else { -1 }
}

/// Queues the first `len` bytes of the input buffer.
#[no_mangle]
pub extern "C" fn dec_input(len: usize) {
    if let Some(d) = state() {
        d.input(crate::input(len));
    }
}

/// Writes decompressed bytes into the output buffer; returns their count, or -1 on corrupt data.
#[no_mangle]
pub extern "C" fn dec_output(last: u32) -> i32 {
    match state() {
        Some(d) => d.output(crate::output(), last != 0).map_or(-1, |n| n as i32),
        None => -1,
    }
}

/// Input bytes the stream has taken; after it ends, its length.
#[no_mangle]
pub extern "C" fn dec_used() -> usize {
    state().as_ref().map_or(0, |d| d.used())
}

/// 0 needs input, 1 has more output, 2 the stream ended.
#[no_mangle]
pub extern "C" fn dec_status() -> u32 {
    state().as_ref().map_or(DONE, |d| d.status())
}

/// Drops the stream and its buffers.
#[no_mangle]
pub extern "C" fn dec_free() {
    *state() = None;
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::vec;

    /// Feeds `src` in `chunk`-byte pieces through a `cap`-byte output buffer; returns the output and whether it ended.
    fn run(codec: u32, src: &[u8], chunk: usize, cap: usize) -> Result<(Vec<u8>, bool), ()> {
        let mut d = Decoder::new(codec).unwrap();
        let mut out = vec![0u8; cap];
        let mut all = Vec::new();
        let mut parts = src.chunks(chunk).peekable();
        if src.is_empty() {
            let n = d.output(&mut out, true)?;
            all.extend_from_slice(&out[..n]);
        }
        while let Some(p) = parts.next() {
            let last = parts.peek().is_none();
            d.input(p);
            loop {
                let n = d.output(&mut out, last)?;
                all.extend_from_slice(&out[..n]);
                if d.status() != MORE_OUTPUT {
                    break;
                }
            }
        }
        Ok((all, d.status() == DONE))
    }

    fn data() -> Vec<u8> {
        (0..300_000u32).map(|i| ((i / 7) % 251 ^ (i % 13)) as u8).collect()
    }

    #[test]
    fn raw_deflate_in_small_chunks() {
        let d = data();
        let c = miniz_oxide::deflate::compress_to_vec(&d, 6);
        for (chunk, cap) in [(1, 7), (100, 4096), (1 << 20, 1 << 20)] {
            assert_eq!(run(RAW, &c, chunk, cap).unwrap(), (d.clone(), true));
        }
    }

    #[test]
    fn deflate_whose_last_bytes_give_more_than_the_window_has_room_for() {
        for k in 1..60 {
            let d = vec![0u8; k * 5000];
            let c = miniz_oxide::deflate::compress_to_vec(&d, 6);
            assert_eq!(run(RAW, &c, 1 << 20, 1 << 20).unwrap(), (d, true), "{k}");
        }
    }

    #[test]
    fn zlib_and_corruption() {
        let d = data();
        let c = miniz_oxide::deflate::compress_to_vec_zlib(&d, 9);
        assert_eq!(run(ZLIB, &c, 1000, 65536).unwrap(), (d.clone(), true));
        // a truncated stream never reports its end
        assert!(!run(ZLIB, &c[..c.len() / 2], 1000, 65536).unwrap().1);
        let mut bad = c.clone();
        bad[2] = 0xff; // first DEFLATE block header: BTYPE 3 is invalid
        assert!(run(ZLIB, &bad, 1000, 65536).is_err());
    }

    #[test]
    fn zstd_frames_skippable_frames_and_chunks() {
        use ruzstd::encoding::{compress_to_vec, CompressionLevel};
        let d = data();
        let mut c = compress_to_vec(&d[..], CompressionLevel::Fastest);
        // a skippable frame of 5 bytes, then a second frame
        c.extend_from_slice(&[0x50, 0x2a, 0x4d, 0x18, 5, 0, 0, 0, 1, 2, 3, 4, 5]);
        c.extend_from_slice(&compress_to_vec(&b"BLENDER"[..], CompressionLevel::Fastest));
        let mut want = d.clone();
        want.extend_from_slice(b"BLENDER");
        for (chunk, cap) in [(1, 3), (4096, 1000), (1 << 20, 1 << 20)] {
            assert_eq!(run(ZSTD, &c, chunk, cap).unwrap(), (want.clone(), true));
        }
        assert!(!run(ZSTD, &c[..c.len() / 3], 4096, 4096).unwrap().1);
        assert!(run(ZSTD, b"not zstd at all, long enough", 4096, 4096).is_err());
    }

    #[test]
    fn zstd_highly_compressible_stream_drains_in_buffer_sized_steps() {
        use ruzstd::encoding::{compress_to_vec, CompressionLevel};
        let d = vec![7u8; 20 << 20];
        let c = compress_to_vec(&d[..], CompressionLevel::Fastest);
        let mut dec = Decoder::new(ZSTD).unwrap();
        dec.input(&c);
        let mut out = vec![0u8; 1 << 20];
        let mut total = 0;
        loop {
            let n = dec.output(&mut out, true).unwrap();
            assert!(out[..n].iter().all(|&x| x == 7));
            total += n;
            // the decoder never holds much more than one output buffer plus its window
            assert!(dec_buffered(&dec) <= 4 << 20);
            if dec.status() != MORE_OUTPUT {
                break;
            }
        }
        assert_eq!((total, dec.status()), (d.len(), DONE));
    }

    fn dec_buffered(d: &Decoder) -> usize {
        match &d.codec {
            Codec::Zstd { dec, .. } => dec.can_collect(),
            Codec::Deflate(_) => 0,
        }
    }

    #[test]
    fn zstd_cut_inside_the_checksum_returns() {
        let z = include_bytes!("../../test/fixtures/sample.blend.zst");
        for cut in 1..=4 {
            for chunk in [1 << 20, 7] {
                let r = run(ZSTD, &z[..z.len() - cut], chunk, 1 << 20);
                assert!(!r.map_or(false, |(_, end)| end), "cut {cut} chunk {chunk}");
            }
        }
        assert!(run(ZSTD, z, 1 << 20, 1 << 20).unwrap().1);
    }

    #[test]
    fn deflate_reports_where_the_stream_ended() {
        let c = miniz_oxide::deflate::compress_to_vec(&data(), 6);
        let mut src = c.clone();
        src.extend_from_slice(b"trailer!");
        let mut d = Decoder::new(RAW).unwrap();
        let mut out = vec![0u8; 1 << 20];
        d.input(&src);
        while d.output(&mut out, true).unwrap() > 0 && d.status() == MORE_OUTPUT {}
        assert_eq!((d.status(), d.used()), (DONE, c.len()));
    }

    #[test]
    fn unknown_codec_is_refused() {
        assert!(Decoder::new(9).is_none());
    }
}
