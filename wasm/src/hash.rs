//! SHA-256, SHA-1, MD5 and CRC-32 of a whole file in one pass over its chunks.
use md5::Md5;
use sha1::Sha1;
use sha2::{Digest, Sha256};

pub struct Hashes {
    sha256: Sha256,
    sha1: Sha1,
    md5: Md5,
    crc: u32,
}

/// Bytes `hash_final` writes: SHA-256 (32), SHA-1 (20), MD5 (16), CRC-32 big-endian (4).
pub const DIGEST_LEN: usize = 72;

impl Hashes {
    pub fn new() -> Self {
        Hashes { sha256: Sha256::new(), sha1: Sha1::new(), md5: Md5::new(), crc: 0 }
    }

    pub fn update(&mut self, data: &[u8]) {
        self.sha256.update(data);
        self.sha1.update(data);
        self.md5.update(data);
        self.crc = crate::update(self.crc, data);
    }

    pub fn finish(self, out: &mut [u8]) {
        out[..32].copy_from_slice(&self.sha256.finalize());
        out[32..52].copy_from_slice(&self.sha1.finalize());
        out[52..68].copy_from_slice(&self.md5.finalize());
        out[68..72].copy_from_slice(&self.crc.to_be_bytes());
    }
}

static mut STATE: Option<Hashes> = None;

fn state() -> &'static mut Option<Hashes> {
    unsafe { &mut *core::ptr::addr_of_mut!(STATE) }
}

#[no_mangle]
pub extern "C" fn hash_init() {
    *state() = Some(Hashes::new());
}

/// Feeds the first `len` bytes of the input buffer to every hash.
#[no_mangle]
pub extern "C" fn hash_update(len: usize) {
    if let Some(h) = state() {
        h.update(crate::input(len));
    }
}

/// Writes the digests into the input buffer and returns their length (0 without `hash_init`).
#[no_mangle]
pub extern "C" fn hash_final() -> usize {
    match state().take() {
        Some(h) => {
            h.finish(crate::input_mut());
            DIGEST_LEN
        }
        None => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    #[test]
    fn known_digests_of_abc() {
        let mut h = Hashes::new();
        h.update(b"a");
        h.update(b"bc");
        let mut out = [0u8; DIGEST_LEN];
        h.finish(&mut out);
        assert_eq!(hex(&out[..32]), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert_eq!(hex(&out[32..52]), "a9993e364706816aba3e25717850c26c9cd0d89d");
        assert_eq!(hex(&out[52..68]), "900150983cd24fb0d6963f7d28e17f72");
        assert_eq!(hex(&out[68..]), "352441c2");
    }

    #[test]
    fn exported_api_round_trip() {
        hash_init();
        crate::input_mut()[..3].copy_from_slice(b"abc");
        hash_update(3);
        assert_eq!(hash_final(), DIGEST_LEN);
        assert_eq!(hex(&crate::input(4)[..4]), "ba7816bf");
        assert_eq!(hash_final(), 0);
    }
}
