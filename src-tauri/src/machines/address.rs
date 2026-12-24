use hive_server::{DEFAULT_PORT, Machine};

const SOCKET_PATH: &str = "/ws";
const PLAIN_SCHEME: &str = "ws";
const SECURE_SCHEME: &str = "wss";
const SCHEME_SEPARATOR: &str = "://";
const MAX_ADDRESS_LENGTH: usize = 253;
const INVALID_ADDRESS: &str = "Enter a machine name or address, like onyx or 100.64.0.1";
const SECURE_UNSUPPORTED: &str = "Secure wss:// addresses are not supported, use the machine's tailnet name or address";

fn is_host_character(character: char) -> bool {
    character.is_ascii_alphanumeric() || matches!(character, '.' | '-' | ':' | '[' | ']' | '_')
}

fn split_scheme(address: &str) -> (&str, &str) {
    for scheme in [SECURE_SCHEME, PLAIN_SCHEME] {
        if let Some(rest) = address.strip_prefix(scheme).and_then(|rest| rest.strip_prefix(SCHEME_SEPARATOR)) {
            return (scheme, rest);
        }
    }
    (PLAIN_SCHEME, address)
}

fn has_port(host: &str) -> bool {
    let after_bracket = host.rsplit(']').next().unwrap_or(host);
    let is_bare_ipv6 = !host.starts_with('[') && host.matches(':').count() > 1;
    !is_bare_ipv6 && after_bracket.rsplit_once(':').is_some_and(|(_, port)| port.parse::<u16>().is_ok())
}

pub fn socket_url_of(address: &str) -> Result<String, String> {
    let trimmed = address.trim().trim_end_matches('/');
    if trimmed.is_empty() || trimmed.len() > MAX_ADDRESS_LENGTH {
        return Err(INVALID_ADDRESS.to_string());
    }
    let (scheme, rest) = split_scheme(trimmed);
    if scheme == SECURE_SCHEME {
        return Err(SECURE_UNSUPPORTED.to_string());
    }
    if rest.contains(SCHEME_SEPARATOR) {
        return Err(INVALID_ADDRESS.to_string());
    }
    let (host, path) =
        rest.split_once('/').map_or((rest, SOCKET_PATH.to_string()), |(host, path)| (host, format!("/{path}")));
    if host.is_empty() || !host.chars().all(is_host_character) || path.chars().any(char::is_whitespace) {
        return Err(INVALID_ADDRESS.to_string());
    }
    let needs_default_port = scheme == PLAIN_SCHEME && !has_port(host);
    let authority = if needs_default_port { format!("{host}:{DEFAULT_PORT}") } else { host.to_string() };
    Ok(format!("{scheme}{SCHEME_SEPARATOR}{authority}{path}"))
}

fn host_name_of(address: &str) -> String {
    let (_, rest) = split_scheme(address.trim());
    let host = rest.split('/').next().unwrap_or_default();
    let name = if has_port(host) { host.rsplit_once(':').map_or(host, |(name, _)| name) } else { host };
    name.trim_start_matches('[').trim_end_matches(']').trim_end_matches('.').to_ascii_lowercase()
}

pub fn names_machine(address: &str, machine: &Machine) -> bool {
    let name = host_name_of(address);
    let dns_name = machine.dns_name.to_ascii_lowercase();
    let short_name = dns_name.split('.').next().unwrap_or_default();
    name == dns_name || name == short_name || machine.ip.as_deref() == Some(name.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn onyx() -> Machine {
        Machine {
            name: "onyx".into(),
            dns_name: "onyx.tail.ts.net".into(),
            ip: Some("100.75.9.48".into()),
            os: "linux".into(),
            online: true,
            is_self: false,
            tags: Vec::new(),
        }
    }

    #[test]
    fn a_bare_name_gets_the_default_port_and_socket_path() {
        assert_eq!(socket_url_of("onyx").unwrap(), "ws://onyx:7878/ws");
        assert_eq!(socket_url_of(" 100.75.9.48 ").unwrap(), "ws://100.75.9.48:7878/ws");
        assert_eq!(socket_url_of("onyx.tail.ts.net/").unwrap(), "ws://onyx.tail.ts.net:7878/ws");
    }

    #[test]
    fn an_explicit_scheme_port_or_path_is_kept() {
        assert_eq!(socket_url_of("ws://onyx:9000").unwrap(), "ws://onyx:9000/ws");
        assert_eq!(socket_url_of("ws://hive.example/socket").unwrap(), "ws://hive.example:7878/socket");
        assert_eq!(socket_url_of("[fd7a::1]:7878").unwrap(), "ws://[fd7a::1]:7878/ws");
        assert_eq!(socket_url_of("[fd7a::1]").unwrap(), "ws://[fd7a::1]:7878/ws");
    }

    #[test]
    fn rejects_empty_or_odd_addresses() {
        assert!(socket_url_of("").is_err());
        assert!(socket_url_of("   ").is_err());
        assert!(socket_url_of("on yx").is_err());
        assert!(socket_url_of("http://onyx").is_err());
        assert_eq!(socket_url_of("wss://hive.example"), Err(SECURE_UNSUPPORTED.to_string()));
        assert!(socket_url_of("onyx/a b").is_err());
        assert!(socket_url_of(&"a".repeat(300)).is_err());
    }

    #[test]
    fn an_address_names_a_machine_by_full_name_short_name_or_ip() {
        assert!(names_machine("onyx", &onyx()));
        assert!(names_machine("ONYX.tail.ts.net:7878", &onyx()));
        assert!(names_machine("ws://100.75.9.48:7878/ws", &onyx()));
        assert!(!names_machine("other", &onyx()));
    }
}
