//! Splits an Annex B H.264 byte stream into access units (one per frame).

pub struct AccessUnit {
    pub key: bool,
    pub data: Vec<u8>,
}

#[derive(Default)]
pub struct Splitter {
    buf: Vec<u8>,
    scan: usize,
    has_slice: bool,
    key: bool,
}

impl Splitter {
    pub fn push(&mut self, chunk: &[u8], mut emit: impl FnMut(AccessUnit)) {
        self.buf.extend_from_slice(chunk);
        // A start code (00 00 01), the NAL header and the first slice byte must all be present.
        while self.scan + 5 <= self.buf.len() {
            let i = self.scan;
            if self.buf[i + 2] > 1 {
                self.scan += 3;
                continue;
            }
            if self.buf[i..i + 3] != [0, 0, 1] {
                self.scan += 1;
                continue;
            }
            let kind = self.buf[i + 3] & 0x1f;
            let is_slice = matches!(kind, 1 | 5);
            // first_mb_in_slice == 0 is coded as a leading 1 bit.
            let starts_picture = is_slice && self.buf[i + 4] & 0x80 != 0;
            let mut nal = i;
            if self.has_slice && (starts_picture || matches!(kind, 6..=9)) {
                let cut = if self.buf[i - 1] == 0 { i - 1 } else { i };
                emit(self.take(cut));
                nal = i - cut;
            }
            self.has_slice |= is_slice;
            self.key |= kind == 5;
            self.scan = nal + 4;
        }
    }

    pub fn has_frame(&self) -> bool {
        self.has_slice
    }

    /// Emits the buffered frame without waiting for the next one to start.
    pub fn flush(&mut self, mut emit: impl FnMut(AccessUnit)) {
        if self.has_slice {
            let end = self.buf.len();
            emit(self.take(end));
        }
    }

    fn take(&mut self, cut: usize) -> AccessUnit {
        let rest = self.buf.split_off(cut);
        let mut data = std::mem::replace(&mut self.buf, rest);
        // Bytes before the first start code are the tail of a frame that was flushed early.
        let start = data.windows(3).position(|w| w == [0, 0, 1]).unwrap_or(0);
        data.drain(..start.saturating_sub(1));
        self.scan = 0;
        self.has_slice = false;
        AccessUnit { key: std::mem::take(&mut self.key), data }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SPS: &[u8] = &[0, 0, 0, 1, 0x67, 0x42, 0xc0, 0x1f];
    const PPS: &[u8] = &[0, 0, 0, 1, 0x68, 0xce, 0x3c];
    const IDR: &[u8] = &[0, 0, 0, 1, 0x65, 0x88, 0x11, 0x22];
    const P: &[u8] = &[0, 0, 0, 1, 0x41, 0x9a, 0x33];
    const P_SLICE2: &[u8] = &[0, 0, 1, 0x41, 0x4a, 0x44];

    fn split(stream: &[u8], chunk: usize) -> Vec<(bool, Vec<u8>)> {
        let mut out = vec![];
        let mut s = Splitter::default();
        for c in stream.chunks(chunk) {
            s.push(c, |au| out.push((au.key, au.data)));
        }
        s.flush(|au| out.push((au.key, au.data)));
        out
    }

    #[test]
    fn groups_nals_into_frames_for_any_chunking() {
        let stream = [SPS, PPS, IDR, P, P_SLICE2, P, SPS, PPS, IDR].concat();
        let expected = vec![
            (true, [SPS, PPS, IDR].concat()),
            (false, [P, P_SLICE2].concat()),
            (false, P.to_vec()),
            (true, [SPS, PPS, IDR].concat()),
        ];
        for chunk in 1..=stream.len() {
            assert_eq!(split(&stream, chunk), expected, "chunk size {chunk}");
        }
    }

    #[test]
    fn parameter_sets_alone_are_not_a_frame() {
        assert!(split(&[SPS, PPS].concat(), 64).is_empty());
    }

    #[test]
    fn drops_tail_of_a_frame_that_was_flushed_early() {
        let mut out = vec![];
        let mut s = Splitter::default();
        s.push(&[SPS, PPS, IDR].concat(), |_| panic!());
        s.flush(|_| {});
        s.push(&[0x55, 0x66, 0x77], |_| panic!());
        s.push(&[P, P].concat(), |au| out.push(au.data));
        s.flush(|au| out.push(au.data));
        assert_eq!(out, vec![P.to_vec(), P.to_vec()]);
    }
}
