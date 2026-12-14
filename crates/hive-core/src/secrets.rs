use std::io;

pub fn random_hex(byte_count: usize) -> io::Result<String> {
    let mut bytes = vec![0u8; byte_count];
    getrandom::fill(&mut bytes).map_err(|error| io::Error::other(error.to_string()))?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

pub fn is_hex_of_length(text: &str, length: usize) -> bool {
    text.len() == length && text.bytes().all(|byte| byte.is_ascii_hexdigit())
}

pub fn secrets_match(presented: &str, expected: &str) -> bool {
    let difference =
        presented.bytes().zip(expected.bytes()).fold(0u8, |difference, (left, right)| difference | (left ^ right));
    presented.len() == expected.len() && std::hint::black_box(difference) == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_only_identical_secrets() {
        assert!(secrets_match("abc123", "abc123"));
        assert!(!secrets_match("abc124", "abc123"));
        assert!(!secrets_match("abc12", "abc123"));
        assert!(!secrets_match("", "abc123"));
    }

    #[test]
    fn random_hex_is_fresh_lowercase_hex_of_twice_the_byte_count() {
        let first = random_hex(16).unwrap();
        assert!(is_hex_of_length(&first, 32));
        assert_eq!(first, first.to_lowercase());
        assert_ne!(first, random_hex(16).unwrap());
        assert!(!is_hex_of_length("zz", 2));
        assert!(!is_hex_of_length("ab", 3));
    }
}
