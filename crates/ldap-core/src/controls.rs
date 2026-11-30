//! Hand-rolled BER encoding for LDAP controls that ldap3 does not provide.

use ldap3::controls::RawControl;

/// Server Side Sorting request control (RFC 2891).
pub const SORT_REQUEST_OID: &str = "1.2.840.113556.1.4.473";
/// Server Side Sorting response control (RFC 2891).
pub const SORT_RESPONSE_OID: &str = "1.2.840.113556.1.4.474";

fn ber_len(len: usize, out: &mut Vec<u8>) {
    if len < 0x80 {
        out.push(len as u8);
    } else {
        let bytes: Vec<u8> = len.to_be_bytes().into_iter().skip_while(|b| *b == 0).collect();
        out.push(0x80 | bytes.len() as u8);
        out.extend(bytes);
    }
}

fn tlv(tag: u8, content: &[u8], out: &mut Vec<u8>) {
    out.push(tag);
    ber_len(content.len(), out);
    out.extend_from_slice(content);
}

/// Encode a SortKeyList with a single key:
/// `SEQUENCE OF SEQUENCE { attributeType OCTET STRING, reverseOrder [1] BOOLEAN DEFAULT FALSE }`
pub fn encode_sort_keys(attr: &str, reverse: bool) -> Vec<u8> {
    let mut key = Vec::new();
    tlv(0x04, attr.as_bytes(), &mut key);
    if reverse {
        tlv(0x81, &[0xFF], &mut key);
    }
    let mut seq = Vec::new();
    tlv(0x30, &key, &mut seq);
    let mut out = Vec::new();
    tlv(0x30, &seq, &mut out);
    out
}

/// Non-critical sort request: servers without sort support simply ignore it.
pub fn sort_request(attr: &str, reverse: bool) -> RawControl {
    RawControl {
        ctype: SORT_REQUEST_OID.to_string(),
        crit:  false,
        val:   Some(encode_sort_keys(attr, reverse)),
    }
}

/// Decode `SortResult ::= SEQUENCE { sortResult ENUMERATED, ... }` and return the result code.
pub fn decode_sort_result(val: &[u8]) -> Option<u8> {
    if val.first() != Some(&0x30) {
        return None;
    }
    // Skip the outer length (short or long form).
    let mut i = 1;
    let l = *val.get(i)?;
    i += if l & 0x80 != 0 { 1 + (l & 0x7F) as usize } else { 1 };
    if val.get(i) != Some(&0x0A) || val.get(i + 1) != Some(&0x01) {
        return None;
    }
    val.get(i + 2).copied()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_ascending_key() {
        assert_eq!(
            encode_sort_keys("cn", false),
            vec![0x30, 0x06, 0x30, 0x04, 0x04, 0x02, b'c', b'n']
        );
    }

    #[test]
    fn encodes_descending_key() {
        assert_eq!(
            encode_sort_keys("sn", true),
            vec![0x30, 0x09, 0x30, 0x07, 0x04, 0x02, b's', b'n', 0x81, 0x01, 0xFF]
        );
    }

    #[test]
    fn encodes_long_lengths() {
        let attr = "a".repeat(200);
        let enc = encode_sort_keys(&attr, false);
        assert_eq!(&enc[..2], &[0x30, 0x81]);
        assert_eq!(enc.len(), 3 + 3 + 3 + 200);
    }

    #[test]
    fn decodes_sort_result() {
        assert_eq!(decode_sort_result(&[0x30, 0x03, 0x0A, 0x01, 0x00]), Some(0));
        assert_eq!(decode_sort_result(&[0x30, 0x07, 0x0A, 0x01, 0x10, 0x80, 0x02, b'c', b'n']), Some(16));
        assert_eq!(decode_sort_result(&[0x04, 0x00]), None);
    }
}
