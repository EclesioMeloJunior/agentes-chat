//! A connector's sign-in through the computer (ADR 0299): some vendors send a sign-in back only to an app on the
//! person's own computer (an `http://127.0.0.1` or `http://localhost` return, RFC 8252). The app listens on that fixed
//! address while a sign-in of its person's waits, and hands the return to the server it came from as a redirect to that
//! server's own callback, which does the rest exactly as for any sign-in.
//!
//! It is armed per sign-in with the SHA-256 of its state (never the state itself, nor the code's verifier): a return
//! whose state doesn't hash to one armed here is left alone, so another program that binds the port first, or a page
//! that sends someone here, gets nothing forwarded to anyone. Where it goes is the origin of the window that armed it,
//! never anything in the request. Only `state`, `code`, `iss`, `error` and `error_description` go on, each of a
//! bounded length. Each arm is used once and lasts 10 minutes, as the state does on the server; with nothing armed the
//! port is let go. A return it doesn't know gets a short page, in the browser's language, saying to paste its address
//! in agentes.chat. At most `MAX_CONNECTIONS` are read at once, each within `IO_TIMEOUT` as a whole.

use std::collections::HashMap;
use std::io::{self, BufRead, BufReader, ErrorKind, Read, Write};
use std::net::{Ipv4Addr, Ipv6Addr, SocketAddr, TcpListener, TcpStream};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::Url;

/// Mirror: `RELAY_PORT` in packages/engine/src/connectors/oauth-return.ts (servers register this exact address).
pub const PORT: u16 = 47823;
const PATH: &str = "/api/app/connectors/oauth/callback";
/// As long as the sign-in's state lives on the server (`OAUTH_STATE_TTL_MS`).
const TTL: Duration = Duration::from_secs(10 * 60);
/// A request line longer than this is no sign-in's return.
const MAX_LINE: usize = 8 * 1024;
/// The whole request head, read only so the browser isn't cut off mid-send.
const MAX_HEAD: usize = 32 * 1024;
/// A browser's speculative connection sends nothing: it waits this long on its own thread, holding nothing up. The whole
/// request head must come within it, so a client that drips a byte at a time is cut off too.
const IO_TIMEOUT: Duration = Duration::from_secs(5);
/// Connections read at once; more are closed at once (a browser opens a few, nothing needs more).
const MAX_CONNECTIONS: usize = 16;
/// What the server takes as a computer's name (`relay-ready`'s `device`), in UTF-16 units as it counts them.
const MAX_DEVICE: usize = 64;
const POLL: Duration = Duration::from_millis(100);
/// What goes on to the server, each at most this long: the server's own limits on its callback.
const FIELDS: [(&str, usize); 5] =
    [("state", 200), ("code", 2000), ("iss", 2000), ("error", 100), ("error_description", 300)];

struct Armed {
    origin: String,
    until: Instant,
}

#[derive(Default)]
struct State {
    armed: HashMap<String, Armed>,
    listening: bool,
    /// Connections being read now (`MAX_CONNECTIONS`).
    reading: usize,
}

/// The armed sign-ins and whether the port is held.
#[derive(Clone, Default)]
pub struct Relay(Arc<Mutex<State>>);

/// A connection's place among `MAX_CONNECTIONS`, given back when its thread ends, even by a panic.
struct Slot(Relay);

impl Drop for Slot {
    fn drop(&mut self) {
        self.0 .0.lock().unwrap_or_else(|e| e.into_inner()).reading -= 1;
    }
}

fn global() -> &'static Relay {
    static RELAY: OnceLock<Relay> = OnceLock::new();
    RELAY.get_or_init(Relay::default)
}

/// A state's SHA-256 as the server stores it: 64 lowercase hex characters.
pub fn is_state_hash(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// This app's id for this run, which the server's screens use to ask this one to open a sign-in.
pub fn device_id() -> &'static str {
    static ID: OnceLock<String> = OnceLock::new();
    ID.get_or_init(|| {
        let mut bytes = [0u8; 16];
        let _ = getrandom::fill(&mut bytes);
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    })
}

/// A computer's name as the server takes it: trimmed, at most `MAX_DEVICE` UTF-16 units, cut between characters;
/// the system's kind when there's none.
fn device_name(name: Option<String>) -> String {
    let mut used = 0;
    let short: String = name
        .unwrap_or_default()
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take_while(|c| {
            used += c.len_utf16();
            used <= MAX_DEVICE
        })
        .collect();
    let short = short.trim_end();
    if !short.is_empty() {
        return short.to_string();
    }
    match std::env::consts::OS {
        "macos" => "Mac".into(),
        "windows" => "Windows PC".into(),
        _ => "Linux computer".into(),
    }
}

/// What the app answers a window: this computer's name (the web says "ready on Ana's MacBook"), its id, and `busy` when
/// another program holds the port.
fn answer(busy: bool) -> Value {
    let device = device_name(crate::deep_link::computer_name());
    let mut out = json!({ "device": device, "deviceId": device_id() });
    if busy {
        out["busy"] = json!(true);
    }
    out
}

/// `this_mac` `relayArm`: listen for the sign-in whose state hashes to `state_hash`, for the window at `origin`.
pub fn arm_for_window(state_hash: &str, origin: &str) -> Value {
    answer(global().arm(state_hash, origin, PORT).is_err())
}

/// `this_mac` `relayOpen`: the same, then the sign-in's page in this computer's browser, for the app `device` names
/// only. `url` must carry the armed state, so nothing else can be opened this way. With the port taken nothing opens:
/// the return would go to the program that holds it, and the screen that asked says so and takes the pasted address.
pub fn open_for_window(app: &tauri::AppHandle, state_hash: &str, url: &str, device: &str, origin: &str) -> Value {
    if device != device_id() {
        return json!({});
    }
    let Ok(page) = Url::parse(url) else { return json!({}) };
    let state = page.query_pairs().find(|(k, _)| k == "state").map(|(_, v)| v.into_owned());
    if page.scheme() != "https" || state.map(|s| crate::local_server::sha256_hex(&s)).as_deref() != Some(state_hash) {
        return json!({});
    }
    let busy = global().arm(state_hash, origin, PORT).is_err();
    if !busy {
        use tauri_plugin_opener::OpenerExt;
        let _ = app.opener().open_url(page.as_str(), None::<&str>);
    }
    answer(busy)
}

/// No IPv6 on this system: `localhost` then reaches 127.0.0.1 alone, which is ours.
fn no_ipv6(error: &io::Error) -> bool {
    matches!(error.kind(), ErrorKind::AddrNotAvailable | ErrorKind::Unsupported)
        || error.raw_os_error().is_some_and(|code| [47, 97, 10047, 10049].contains(&code))
}

/// A request head read within one deadline for the whole of it: each read waits only for what is left.
struct Deadline {
    stream: TcpStream,
    until: Instant,
}

impl Read for Deadline {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let left = self.until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(ErrorKind::TimedOut.into());
        }
        self.stream.set_read_timeout(Some(left))?;
        self.stream.read(buf)
    }
}

impl Relay {
    /// Armed for one sign-in; the port is taken if it isn't held already. `Err` when another program holds it.
    fn arm(&self, state_hash: &str, origin: &str, port: u16) -> Result<(), ()> {
        if !is_state_hash(state_hash) {
            return Err(());
        }
        let mut state = self.0.lock().unwrap_or_else(|e| e.into_inner());
        state.armed.insert(state_hash.to_string(), Armed { origin: origin.to_string(), until: Instant::now() + TTL });
        if state.listening {
            return Ok(());
        }
        let Ok(v4) = TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, port))) else {
            state.armed.remove(state_hash);
            return Err(());
        };
        // `localhost` may resolve to ::1 first: another program there would get the return a browser sends to it, so
        // that is busy too. A system without IPv6 still has 127.0.0.1.
        let port = v4.local_addr().map(|a| a.port()).unwrap_or(port);
        let v6 = match TcpListener::bind(SocketAddr::from((Ipv6Addr::LOCALHOST, port))) {
            Ok(v6) => Some(v6),
            Err(e) if no_ipv6(&e) => None,
            Err(_) => {
                state.armed.remove(state_hash);
                return Err(());
            }
        };
        state.listening = true;
        let relay = self.clone();
        std::thread::spawn(move || relay.serve([Some(v4), v6].into_iter().flatten().collect()));
        Ok(())
    }

    /// Takes connections, each on a thread of its own, until nothing is armed; then the port goes.
    fn serve(&self, listeners: Vec<TcpListener>) {
        for listener in &listeners {
            let _ = listener.set_nonblocking(true);
        }
        loop {
            {
                let mut state = self.0.lock().unwrap_or_else(|e| e.into_inner());
                let now = Instant::now();
                state.armed.retain(|_, a| a.until > now);
                if state.armed.is_empty() {
                    state.listening = false;
                    return;
                }
            }
            let mut took = false;
            for listener in &listeners {
                if let Ok((stream, _)) = listener.accept() {
                    took = true;
                    {
                        let mut state = self.0.lock().unwrap_or_else(|e| e.into_inner());
                        // Too many at once: this one is closed unread.
                        if state.reading >= MAX_CONNECTIONS {
                            continue;
                        }
                        state.reading += 1;
                    }
                    let slot = Slot(self.clone());
                    std::thread::spawn(move || slot.0.handle(stream));
                }
            }
            if !took {
                std::thread::sleep(POLL);
            }
        }
    }

    fn handle(&self, stream: TcpStream) {
        // An accepted socket may inherit the listener's non-blocking mode (macOS does).
        let _ = stream.set_nonblocking(false);
        let _ = stream.set_write_timeout(Some(IO_TIMEOUT));
        let Ok(reading) = stream.try_clone() else { return };
        let head = Deadline { stream: reading, until: Instant::now() + IO_TIMEOUT };
        let mut reader = BufReader::new(head.take(MAX_HEAD as u64));
        let mut line = String::new();
        let mut language = String::new();
        let reply = match reader.read_line(&mut line) {
            Ok(0) | Err(_) => return,
            Ok(n) if n > MAX_LINE || !line.ends_with('\n') => Reply::TooLong,
            Ok(_) => {
                // The rest of the head, so the answer isn't a reset of a request still being sent.
                let mut rest = String::new();
                while matches!(reader.read_line(&mut rest), Ok(n) if n > 2) {
                    if let Some((name, value)) = rest.split_once(':') {
                        if name.trim().eq_ignore_ascii_case("accept-language") {
                            language = value.trim().to_string();
                        }
                    }
                    rest.clear();
                }
                self.reply(line.trim_end(), Instant::now())
            }
        };
        let mut stream = stream;
        let _ = stream.write_all(reply.http(&language).as_bytes());
        let _ = stream.flush();
    }

    /// What a request line gets: its sign-in handed on, or nothing for one not armed here.
    fn reply(&self, line: &str, now: Instant) -> Reply {
        let mut parts = line.split(' ');
        let (Some("GET"), Some(target), Some(version), None) = (parts.next(), parts.next(), parts.next(), parts.next())
        else {
            return Reply::BadRequest;
        };
        if !version.starts_with("HTTP/1.") || !target.starts_with('/') {
            return Reply::BadRequest;
        }
        let Ok(url) = Url::parse(&format!("http://127.0.0.1{target}")) else { return Reply::BadRequest };
        if url.path() != PATH {
            return Reply::NotHere;
        }
        let mut fields = Vec::new();
        for (name, max) in FIELDS {
            if let Some(value) = url.query_pairs().find(|(k, _)| k == name).map(|(_, v)| v.into_owned()) {
                if value.len() > max {
                    return Reply::BadRequest;
                }
                fields.push((name, value));
            }
        }
        let Some((_, state)) = fields.iter().find(|(name, _)| *name == "state") else { return Reply::NotHere };
        let hash = crate::local_server::sha256_hex(state);
        let armed = {
            let mut state = self.0.lock().unwrap_or_else(|e| e.into_inner());
            match state.armed.remove(&hash) {
                Some(a) if a.until > now => a,
                _ => return Reply::NotHere,
            }
        };
        let Ok(mut back) = Url::parse(&format!("{}{PATH}", armed.origin.trim_end_matches('/'))) else {
            return Reply::NotHere;
        };
        back.query_pairs_mut().extend_pairs(fields);
        Reply::Redirect(back.to_string())
    }
}

#[derive(Debug, PartialEq)]
enum Reply {
    Redirect(String),
    /// No sign-in armed here for it: the page stays, its address the one to paste in the app's dialog.
    NotHere,
    BadRequest,
    TooLong,
}

/// The page a return not armed here shows, by the browser's first language this app speaks (English otherwise): the
/// address is the way on, pasted in agentes.chat's dialog. In the 14 languages of packages/i18n.
const NOT_HERE: [(&str, &str); 14] = [
    ("en", "Copy this page's address and paste it in agentes.chat to finish connecting."),
    ("pt", "Copie o endereço desta página e cole no agentes.chat para terminar de conectar."),
    ("de", "Kopiere die Adresse dieser Seite und füge sie in agentes.chat ein, um die Verbindung abzuschließen."),
    ("es", "Copia la dirección de esta página y pégala en agentes.chat para terminar de conectar."),
    ("fr", "Copie l'adresse de cette page et colle-la dans agentes.chat pour terminer la connexion."),
    ("id", "Salin alamat halaman ini dan tempel di agentes.chat untuk menyelesaikan koneksi."),
    ("it", "Copia l'indirizzo di questa pagina e incollalo in agentes.chat per completare la connessione."),
    ("ja", "このページのアドレスをコピーして agentes.chat に貼り付け、接続を完了してください。"),
    ("ko", "이 페이지의 주소를 복사해 agentes.chat에 붙여 넣으면 연결이 끝납니다."),
    ("nl", "Kopieer het adres van deze pagina en plak het in agentes.chat om het verbinden af te ronden."),
    ("pl", "Skopiuj adres tej strony i wklej go w agentes.chat, aby dokończyć łączenie."),
    ("ru", "Скопируйте адрес этой страницы и вставьте его в agentes.chat, чтобы завершить подключение."),
    ("tr", "Bağlantıyı bitirmek için bu sayfanın adresini kopyalayıp agentes.chat'e yapıştır."),
    ("zh", "复制此页面的地址，粘贴到 agentes.chat 中以完成连接。"),
];

/// `NOT_HERE`'s line for an `Accept-Language` value: its first language this app speaks.
fn not_here_text(accept_language: &str) -> &'static str {
    accept_language
        .split(',')
        .filter_map(|tag| tag.split(';').next()?.trim().split('-').next().map(str::to_ascii_lowercase))
        .find_map(|primary| NOT_HERE.iter().find(|(code, _)| *code == primary).map(|(_, text)| *text))
        .unwrap_or(NOT_HERE[0].1)
}

impl Reply {
    fn http(&self, accept_language: &str) -> String {
        let (status, location, body) = match self {
            Reply::Redirect(to) => ("302 Found", format!("Location: {to}\r\n"), ""),
            Reply::NotHere => ("404 Not Found", String::new(), not_here_text(accept_language)),
            Reply::BadRequest => ("400 Bad Request", String::new(), ""),
            Reply::TooLong => ("414 URI Too Long", String::new(), ""),
        };
        let kind = if body.is_empty() { "" } else { "Content-Type: text/plain; charset=utf-8\r\n" };
        format!(
            "HTTP/1.1 {status}\r\n{location}{kind}Content-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\n\r\n{body}",
            body.len()
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    const SITE: &str = "https://app.example.com";

    fn hash(state: &str) -> String {
        crate::local_server::sha256_hex(state)
    }

    fn armed(state: &str) -> Relay {
        let relay = Relay::default();
        relay.0.lock().unwrap().armed.insert(hash(state), Armed { origin: SITE.into(), until: Instant::now() + TTL });
        relay
    }

    fn line(query: &str) -> String {
        format!("GET {PATH}?{query} HTTP/1.1")
    }

    #[test]
    fn hands_on_only_its_fields_to_the_armed_window() {
        let relay = armed("s1");
        let reply = relay.reply(&line("code=c%202&state=s1&iss=https%3A%2F%2Fas.example.com&scope=x&evil=1"), Instant::now());
        assert_eq!(
            reply,
            Reply::Redirect(format!("{SITE}{PATH}?state=s1&code=c+2&iss=https%3A%2F%2Fas.example.com"))
        );
        // Used once: the same return again finds nothing.
        assert_eq!(relay.reply(&line("state=s1&code=c"), Instant::now()), Reply::NotHere);
    }

    #[test]
    fn a_vendor_refusal_goes_on_too() {
        let relay = armed("s1");
        let reply = relay.reply(&line("state=s1&error=access_denied&error_description=No"), Instant::now());
        assert_eq!(reply, Reply::Redirect(format!("{SITE}{PATH}?state=s1&error=access_denied&error_description=No")));
    }

    #[test]
    fn leaves_other_states_alone_and_stays_armed() {
        let relay = armed("s1");
        assert_eq!(relay.reply(&line("state=other&code=c"), Instant::now()), Reply::NotHere);
        assert_eq!(relay.reply(&line("code=c"), Instant::now()), Reply::NotHere);
        assert!(matches!(relay.reply(&line("state=s1&code=c"), Instant::now()), Reply::Redirect(_)));
    }

    #[test]
    fn the_target_is_never_the_request_s() {
        let relay = armed("s1");
        // A Host header or an absolute target can't move where it goes.
        assert_eq!(relay.reply("GET http://evil.example/x?state=s1 HTTP/1.1", Instant::now()), Reply::BadRequest);
        let Reply::Redirect(to) = relay.reply(&line("state=s1&code=c&redirect=https://evil.example"), Instant::now())
        else {
            panic!("not handed on");
        };
        assert!(to.starts_with(&format!("{SITE}{PATH}?")));
        assert!(!to.contains("evil"));
    }

    #[test]
    fn caps_and_methods() {
        let relay = armed("s1");
        let long = "c".repeat(2001);
        assert_eq!(relay.reply(&line(&format!("state=s1&code={long}")), Instant::now()), Reply::BadRequest);
        assert_eq!(relay.reply(&format!("POST {PATH}?state=s1 HTTP/1.1"), Instant::now()), Reply::BadRequest);
        assert_eq!(relay.reply("GET /other?state=s1 HTTP/1.1", Instant::now()), Reply::NotHere);
        assert_eq!(relay.reply("garbage", Instant::now()), Reply::BadRequest);
    }

    #[test]
    fn an_expired_arm_hands_on_nothing() {
        let relay = armed("s1");
        assert_eq!(relay.reply(&line("state=s1&code=c"), Instant::now() + TTL + Duration::from_secs(1)), Reply::NotHere);
    }

    #[test]
    fn state_hashes_only() {
        assert!(is_state_hash(&hash("s")));
        assert!(!is_state_hash("ABC"));
        assert!(!is_state_hash(&"g".repeat(64)));
        assert!(Relay::default().arm("nope", SITE, 0).is_err());
    }

    #[test]
    fn answers_says_no_store_and_closes() {
        let http = Reply::Redirect("https://app.example.com/x".into()).http("");
        assert!(http.starts_with("HTTP/1.1 302 Found\r\nLocation: https://app.example.com/x\r\n"));
        assert!(http.contains("Connection: close\r\n") && http.contains("Cache-Control: no-store\r\n"));
    }

    #[test]
    fn a_return_it_doesn_t_know_says_to_paste_its_address_in_the_browser_s_language() {
        let page = Reply::NotHere.http("pt-BR,pt;q=0.9,en;q=0.8");
        assert!(page.starts_with("HTTP/1.1 404 Not Found\r\nContent-Type: text/plain; charset=utf-8\r\n"));
        let body = page.split("\r\n\r\n").nth(1).unwrap();
        assert_eq!(body, NOT_HERE[1].1);
        assert!(page.contains(&format!("Content-Length: {}\r\n", body.len())));
        assert_eq!(not_here_text("xx, de;q=0.5"), NOT_HERE[2].1);
        assert_eq!(not_here_text("zh-Hans-CN"), NOT_HERE[13].1);
        assert_eq!(not_here_text(""), NOT_HERE[0].1);
        // Nothing else says more than its status.
        assert!(Reply::BadRequest.http("pt").ends_with("Content-Length: 0\r\nConnection: close\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\n\r\n"));
    }

    #[test]
    fn a_computer_s_name_fits_what_the_server_takes() {
        assert_eq!(device_name(Some("  Example Mac \n".into())), "Example Mac");
        let long = device_name(Some("é".repeat(100)));
        assert_eq!(long.chars().count(), MAX_DEVICE);
        // Counted as the server counts: an emoji is two units, never cut in half.
        let emoji = device_name(Some("😀".repeat(40)));
        assert_eq!(emoji.encode_utf16().count(), MAX_DEVICE);
        assert!(!device_name(Some("   ".into())).is_empty());
        assert!(!device_name(None).is_empty());
    }

    #[test]
    fn a_program_on_the_ipv6_port_makes_it_busy() {
        // Another program holds [::1] on a port: arming there says busy and listens nowhere, unless IPv6 is absent.
        let Ok(squatter) = TcpListener::bind(SocketAddr::from((Ipv6Addr::LOCALHOST, 0))) else { return };
        let port = squatter.local_addr().unwrap().port();
        if TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, port))).is_err() {
            return;
        }
        let relay = Relay::default();
        assert!(relay.arm(&hash("s1"), SITE, port).is_err());
        let state = relay.0.lock().unwrap();
        assert!(state.armed.is_empty() && !state.listening);
    }

    fn get(port: u16, request: &str) -> String {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
        stream.write_all(request.as_bytes()).unwrap();
        let mut out = String::new();
        let _ = stream.read_to_string(&mut out);
        out
    }

    #[test]
    fn a_panicking_connection_gives_its_slot_back() {
        let relay = Relay::default();
        relay.0.lock().unwrap().reading = 1;
        let slot = Slot(relay.clone());
        let _ = std::thread::spawn(move || {
            let _slot = slot;
            panic!("handler failed");
        })
        .join();
        assert_eq!(relay.0.lock().unwrap().reading, 0);
    }

    #[test]
    fn serves_over_a_real_socket() {
        let relay = armed("s1");
        relay.0.lock().unwrap().armed.insert(hash("s2"), Armed { origin: SITE.into(), until: Instant::now() + TTL });
        relay.0.lock().unwrap().listening = true;
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let serving = relay.clone();
        std::thread::spawn(move || serving.serve(vec![listener]));
        // A browser's speculative connection that sends nothing: the real return doesn't wait behind it.
        let _silent = TcpStream::connect(("127.0.0.1", port)).unwrap();
        let started = Instant::now();
        let out = get(port, &format!("GET {PATH}?state=s1&code=c HTTP/1.1\r\nHost: evil.example\r\n\r\n"));
        assert!(started.elapsed() < IO_TIMEOUT, "waited behind the silent connection");
        assert!(out.starts_with(&format!("HTTP/1.1 302 Found\r\nLocation: {SITE}{PATH}?state=s1&code=c\r\n")), "{out}");
        assert!(out.contains("Connection: close"));
        // An oversized request line is refused, not read forever (`s2` keeps it listening).
        let long = format!("GET {PATH}?state={} HTTP/1.1\r\n\r\n", "x".repeat(MAX_LINE));
        assert!(get(port, &long).starts_with("HTTP/1.1 414"));
        // A client that drips its request is cut off once the whole head took too long, not after each byte's wait.
        let mut drip = TcpStream::connect(("127.0.0.1", port)).unwrap();
        drip.set_read_timeout(Some(IO_TIMEOUT * 3)).unwrap();
        let dripping = Instant::now();
        for byte in b"GET /x HTTP/1.1\r\nX: " {
            if drip.write_all(&[*byte]).is_err() {
                break;
            }
            std::thread::sleep(Duration::from_millis(400));
            if dripping.elapsed() > IO_TIMEOUT + Duration::from_secs(1) {
                break;
            }
        }
        let mut rest = Vec::new();
        let _ = drip.read_to_end(&mut rest);
        assert!(dripping.elapsed() < IO_TIMEOUT * 2, "kept a dripping client for {:?}", dripping.elapsed());
        // Nothing armed any more: the port is let go.
        relay.0.lock().unwrap().armed.clear();
        let deadline = Instant::now() + Duration::from_secs(5);
        while relay.0.lock().unwrap().listening && Instant::now() < deadline {
            std::thread::sleep(POLL);
        }
        assert!(!relay.0.lock().unwrap().listening);
    }
}
