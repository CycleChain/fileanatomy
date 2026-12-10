//! CRC-32 (IEEE 802.3, as used by PNG and ZIP) compiled to WebAssembly.
//!
//! JavaScript copies up to `chunk_size()` bytes into `buffer()` and calls
//! `crc32_update` once per chunk, so memory stays fixed whatever the file size.
#![cfg_attr(not(test), no_std)]

const CHUNK: usize = 1 << 20;

static mut BUF: [u8; CHUNK] = [0; CHUNK];

/// Slice-by-8 lookup tables, built at compile time.
const fn tables() -> [[u32; 256]; 8] {
    let mut t = [[0u32; 256]; 8];
    let mut i = 0;
    while i < 256 {
        let mut c = i as u32;
        let mut k = 0;
        while k < 8 {
            c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 };
            k += 1;
        }
        t[0][i] = c;
        i += 1;
    }
    let mut i = 0;
    while i < 256 {
        let mut s = 1;
        while s < 8 {
            t[s][i] = (t[s - 1][i] >> 8) ^ t[0][(t[s - 1][i] & 0xFF) as usize];
            s += 1;
        }
        i += 1;
    }
    t
}

static T: [[u32; 256]; 8] = tables();

/// Continues a CRC-32: `update(update(0, a), b) == update(0, a ++ b)`.
pub fn update(crc: u32, data: &[u8]) -> u32 {
    let mut c = !crc;
    let mut words = data.chunks_exact(8);
    for w in &mut words {
        let lo = c ^ u32::from_le_bytes([w[0], w[1], w[2], w[3]]);
        let hi = u32::from_le_bytes([w[4], w[5], w[6], w[7]]);
        c = T[7][(lo & 0xFF) as usize]
            ^ T[6][((lo >> 8) & 0xFF) as usize]
            ^ T[5][((lo >> 16) & 0xFF) as usize]
            ^ T[4][(lo >> 24) as usize]
            ^ T[3][(hi & 0xFF) as usize]
            ^ T[2][((hi >> 8) & 0xFF) as usize]
            ^ T[1][((hi >> 16) & 0xFF) as usize]
            ^ T[0][(hi >> 24) as usize];
    }
    for &b in words.remainder() {
        c = T[0][((c ^ b as u32) & 0xFF) as usize] ^ (c >> 8);
    }
    !c
}

/// Address of the shared input buffer in linear memory.
#[no_mangle]
pub extern "C" fn buffer() -> *mut u8 {
    core::ptr::addr_of_mut!(BUF) as *mut u8
}

#[no_mangle]
pub extern "C" fn chunk_size() -> usize {
    CHUNK
}

/// CRC-32 of the first `len` bytes of the buffer, continuing from `crc`.
#[no_mangle]
pub extern "C" fn crc32_update(crc: u32, len: usize) -> u32 {
    let len = if len > CHUNK { CHUNK } else { len };
    let data = unsafe { core::slice::from_raw_parts(core::ptr::addr_of!(BUF) as *const u8, len) };
    update(crc, data)
}

#[cfg(not(test))]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    loop {}
}

#[cfg(test)]
mod tests {
    use super::update;

    #[test]
    fn check_value() {
        assert_eq!(update(0, b"123456789"), 0xCBF4_3926);
    }

    #[test]
    fn empty_input() {
        assert_eq!(update(0, b""), 0);
    }

    #[test]
    fn chunked_matches_whole() {
        let data: Vec<u8> = (0..10_000u32).map(|i| (i * 31 % 251) as u8).collect();
        let mut c = 0;
        for part in data.chunks(777) {
            c = update(c, part);
        }
        assert_eq!(c, update(0, &data));
    }
}
