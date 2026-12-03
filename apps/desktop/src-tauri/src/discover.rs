//! "Found" on Connect: where an agentes.chat server may be. This computer first (a server installed from the
//! terminal writes `~/.agentes/server.json`; the usual ports otherwise), then the person's Tailscale network
//! when its command-line tool answers: the setup's default name, `agentes.<the tailnet>`, then online devices whose
//! name starts with "agentes" and the person's own online computers (where "Run on this computer" serves its server,
//! at the device's own name on 443, or 8443 when 443 was taken). Only addresses: the welcome window asks each one's
//! `/api/instance` whether it is an agentes.chat server, and lists only those that are.
//! No scan of the local network: servers listen on their own machine, and plain http across it is refused.

use std::path::Path;

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager};

/// Tailnet devices asked, at most: each one is asked at both `PORTS`.
const MAX_PEERS: usize = 8;
/// Where a server shared on the tailnet answers (`tailscale::https_port`): 443, or 8443 when 443 was taken.
const PORTS: &[&str] = &["", ":8443"];
/// Systems that never run a server: phones and tablets aren't asked.
const NO_SERVER_OS: &[&str] = &["iOS", "android", "tvOS"];
/// How long a program on a loopback port here gets to answer whether it is the page's server.
const PROBE_WAIT: std::time::Duration = std::time::Duration::from_secs(2);
/// Where the native server and a Docker install answer on this computer, when nothing says otherwise.
const LOCAL: &[&str] = &["http://127.0.0.1:4310", "http://127.0.0.1:3000"];

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Candidate {
    pub server: String,
    #[serde(rename = "where")]
    pub place: &'static str,
}

/// This computer: `server.json`'s own addresses first, then the usual ports.
fn here(home: &Path) -> Vec<String> {
    let mut out = Vec::new();
    if let Ok(text) = std::fs::read_to_string(home.join(".agentes").join("server.json")) {
        if let Ok(v) = serde_json::from_str::<Value>(&text) {
            for key in ["publicUrl", "url"] {
                if let Some(origin) = v.get(key).and_then(Value::as_str).and_then(crate::servers::origin_of) {
                    out.push(origin);
                }
            }
        }
    }
    out.extend(LOCAL.iter().map(|s| s.to_string()));
    out
}

/// The tailnet, from `tailscale status --json`: `agentes.<suffix>`, then online peers named agentes…, then the
/// person's own online computers, each at both `PORTS`.
fn tailnet(status: &Value) -> Vec<String> {
    let suffix = status
        .get("MagicDNSSuffix")
        .or_else(|| status.pointer("/CurrentTailnet/MagicDNSSuffix"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim_matches('.');
    let mut out = Vec::new();
    if !suffix.is_empty() {
        out.push(format!("https://agentes.{suffix}"));
    }
    let me = status.pointer("/Self/UserID").and_then(Value::as_u64);
    let mut peers: Vec<&Value> = status
        .get("Peer")
        .and_then(Value::as_object)
        .map(|p| p.values().filter(|p| p.get("Online").and_then(Value::as_bool).unwrap_or(false)).collect())
        .unwrap_or_default();
    let named = |p: &Value| p.get("HostName").and_then(Value::as_str).unwrap_or("").to_ascii_lowercase().starts_with("agentes");
    let mine = |p: &Value| {
        me.is_some()
            && p.get("UserID").and_then(Value::as_u64) == me
            && !NO_SERVER_OS.contains(&p.get("OS").and_then(Value::as_str).unwrap_or(""))
    };
    peers.retain(|p| named(p) || mine(p));
    // Named ones first, then by name: the same order on every look.
    peers.sort_by_key(|p| (!named(p), p.get("DNSName").and_then(Value::as_str).unwrap_or("").to_string()));
    for peer in peers.into_iter().take(MAX_PEERS) {
        if let Some(name) = peer.get("DNSName").and_then(Value::as_str).map(|n| n.trim_end_matches('.')) {
            out.extend(PORTS.iter().map(|port| format!("https://{name}{port}")));
        }
    }
    out.retain(|s| crate::servers::origin_of(s).as_deref() == Some(s.as_str()));
    out
}

/// The servers the setup's service for this computer's own agents works for, by the loopback address its homes
/// keep (on a Mac it keeps them in `~/.agentes-runner/host`, apps/server runner host.ts `defaultHostState`).
fn host_servers(home: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(home.join(".agentes-runner").join("host").join("orgs")) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter_map(|e| std::fs::read_to_string(e.path().join("config.json")).ok())
        .filter_map(|text| serde_json::from_str::<Value>(&text).ok())
        .filter(|config| config["managedBy"] == "host")
        .filter_map(|config| config["server"].as_str().and_then(crate::servers::origin_of))
        .collect()
}

/// The loopback ports a server on this computer may answer on: `here`'s, then those of the service's homes.
fn local_ports(home: &Path) -> Vec<u16> {
    let mut ports = Vec::new();
    for server in here(home).into_iter().chain(host_servers(home)) {
        let port = crate::servers::is_loopback(&server)
            .then(|| server.parse::<tauri::Url>().ok()?.port_or_known_default())
            .flatten();
        if let Some(port) = port.filter(|p| !ports.contains(p)) {
            ports.push(port);
        }
    }
    ports
}

/// Whether `origin` is a server on this computer that people reach at another address (Tailscale, a domain): a
/// server answering on a loopback port here gives it as its own. Its own computer is set up on its own, as a
/// loopback server's is, so the app doesn't pair this computer with it a second time. An SSH tunnel to that server
/// on one of those ports reads the same while it is open: "This Mac" hides then, the safe way round. Each answer is
/// kept `SERVED_FOR` (every status the site asks and every pass over the servers asked again, a request to each
/// server here), and forgotten when the server here changes (`forget_served`).
pub fn served_here(home: &Path, origin: &str) -> bool {
    let now = std::time::Instant::now();
    if let Some(&(at, served)) = served().get(origin) {
        if now.duration_since(at) < SERVED_FOR {
            return served;
        }
    }
    let answer = asks_served_here(home, origin);
    served().insert(origin.to_string(), (now, answer));
    answer
}

/// How long a `served_here` answer is kept.
const SERVED_FOR: std::time::Duration = std::time::Duration::from_secs(30);

fn served() -> std::sync::MutexGuard<'static, std::collections::HashMap<String, (std::time::Instant, bool)>> {
    static SERVED: std::sync::LazyLock<std::sync::Mutex<std::collections::HashMap<String, (std::time::Instant, bool)>>> =
        std::sync::LazyLock::new(Default::default);
    SERVED.lock().unwrap_or_else(|e| e.into_inner())
}

/// The server here started, stopped or moved: `served_here` asks again.
pub fn forget_served() {
    served().clear();
}

fn asks_served_here(home: &Path, origin: &str) -> bool {
    local_ports(home).into_iter().any(|port| {
        crate::local_server::http_within(port, "GET", "/api/instance", None, PROBE_WAIT)
            .filter(|(status, _)| *status == 200)
            .and_then(|(_, body)| serde_json::from_str::<Value>(&body).ok())
            .is_some_and(|instance| instance["url"].as_str() == Some(origin))
    })
}

pub fn find(home: &Path, status: Option<&Value>) -> Vec<Candidate> {
    let mut out: Vec<Candidate> = Vec::new();
    let mut add = |server: String, place: &'static str| {
        if !out.iter().any(|c| c.server == server) {
            out.push(Candidate { server, place });
        }
    };
    for s in here(home) {
        add(s, "here");
    }
    for s in status.map(tailnet).unwrap_or_default() {
        add(s, "tailnet");
    }
    out
}

#[tauri::command]
pub async fn discover(app: AppHandle) -> Vec<Candidate> {
    let Ok(home) = app.path().home_dir() else { return Vec::new() };
    tauri::async_runtime::spawn_blocking(move || find(&home, crate::tailscale::status_json().as_ref()))
        .await
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_tailnet_by_its_names_and_the_person_s_own_computers() {
        let status = json!({
            "MagicDNSSuffix": "tail1234.ts.net",
            "Self": { "UserID": 7, "DNSName": "ana-laptop.tail1234.ts.net." },
            "Peer": {
                "a": { "HostName": "agentes-mini", "DNSName": "agentes-mini.tail1234.ts.net.", "Online": true, "UserID": 9 },
                "b": { "HostName": "agentes-old", "DNSName": "agentes-old.tail1234.ts.net.", "Online": false },
                "c": { "HostName": "ana-phone", "DNSName": "ana-phone.tail1234.ts.net.", "Online": true, "UserID": 7, "OS": "iOS" },
                "d": { "HostName": "Agentes", "DNSName": "evil name.tail1234.ts.net.", "Online": true },
                "e": { "HostName": "ana-mac", "DNSName": "ana-mac.tail1234.ts.net.", "Online": true, "UserID": 7, "OS": "macOS" },
                "f": { "HostName": "bo-pc", "DNSName": "bo-pc.tail1234.ts.net.", "Online": true, "UserID": 9, "OS": "windows" },
                "g": { "HostName": "ana-nas", "DNSName": "ana-nas.tail1234.ts.net.", "Online": false, "UserID": 7, "OS": "linux" }
            }
        });
        assert_eq!(
            tailnet(&status),
            vec![
                "https://agentes.tail1234.ts.net",
                "https://agentes-mini.tail1234.ts.net",
                "https://agentes-mini.tail1234.ts.net:8443",
                "https://ana-mac.tail1234.ts.net",
                "https://ana-mac.tail1234.ts.net:8443",
            ]
        );
        assert_eq!(tailnet(&json!({ "CurrentTailnet": { "MagicDNSSuffix": "x.ts.net" } })), vec!["https://agentes.x.ts.net"]);
        assert!(tailnet(&json!({})).is_empty());
    }

    #[test]
    fn own_computers_are_asked_at_most_max_peers() {
        let peers: serde_json::Map<String, Value> = (0..20)
            .map(|i| {
                let name = format!("box{i:02}.t.ts.net.");
                (i.to_string(), json!({ "DNSName": name, "Online": true, "UserID": 1, "OS": "linux" }))
            })
            .collect();
        let found = tailnet(&json!({ "Self": { "UserID": 1 }, "Peer": peers }));
        assert_eq!(found.len(), MAX_PEERS * PORTS.len());
        assert_eq!(found[0], "https://box00.t.ts.net");
        // Without knowing who this device belongs to, no device counts as the person's own.
        let peers = json!({ "a": { "DNSName": "box.t.ts.net.", "Online": true, "UserID": 1, "OS": "linux" } });
        assert!(tailnet(&json!({ "Peer": peers })).is_empty());
    }

    #[test]
    fn this_computer_first_then_the_tailnet_once_each() {
        let home = std::env::temp_dir().join(format!("agentes-discover-{}", std::process::id()));
        std::fs::create_dir_all(home.join(".agentes")).unwrap();
        std::fs::write(
            home.join(".agentes/server.json"),
            r#"{"url":"http://127.0.0.1:4311","publicUrl":"https://agentes.tail1234.ts.net"}"#,
        )
        .unwrap();
        let found = find(&home, Some(&json!({ "MagicDNSSuffix": "tail1234.ts.net" })));
        let servers: Vec<_> = found.iter().map(|c| (c.server.as_str(), c.place)).collect();
        assert_eq!(
            servers,
            vec![
                ("https://agentes.tail1234.ts.net", "here"),
                ("http://127.0.0.1:4311", "here"),
                ("http://127.0.0.1:4310", "here"),
                ("http://127.0.0.1:3000", "here"),
            ]
        );
        std::fs::remove_dir_all(&home).unwrap();
        assert_eq!(find(&home, None).len(), LOCAL.len());
    }

    #[test]
    fn a_server_on_this_computer_at_its_address_for_people() {
        use std::io::{Read, Write};
        let home = std::env::temp_dir().join(format!("agentes-served-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        // The setup's service keeps its homes on a Mac in ~/.agentes-runner/host, at the server's loopback port.
        let org = home.join(".agentes-runner/host/orgs/0192a6b0-0000-7000-8000-00000000000a");
        std::fs::create_dir_all(&org).unwrap();
        let config = json!({ "managedBy": "host", "server": format!("http://127.0.0.1:{port}") });
        std::fs::write(org.join("config.json"), config.to_string()).unwrap();
        let server = std::thread::spawn(move || {
            for _ in 0..2 {
                let (mut s, _) = listener.accept().unwrap();
                let mut buf = [0u8; 2048];
                let _ = s.read(&mut buf).unwrap();
                let body = r#"{"name":"agentes.chat","url":"https://agentes.tail1234.ts.net"}"#;
                let reply = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{body}", body.len());
                s.write_all(reply.as_bytes()).unwrap();
            }
        });
        assert!(local_ports(&home).contains(&port));
        assert!(served_here(&home, "https://agentes.tail1234.ts.net"));
        assert!(!served_here(&home, "https://agentes-mini.tail1234.ts.net"), "another server, elsewhere");
        server.join().unwrap();
        std::fs::remove_dir_all(&home).unwrap();
    }
}
