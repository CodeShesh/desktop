use std::time::Duration;

use shesh_core::{Http, HttpError, HttpHeader, HttpRequest, HttpResponse};

pub const TOTAL_TIMEOUT: Duration = Duration::from_secs(15);
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);

pub struct ReqwestHttp {
    client: reqwest::blocking::Client,
}

impl ReqwestHttp {
    pub fn new() -> Result<ReqwestHttp, reqwest::Error> {
        let client = reqwest::blocking::Client::builder()
            .timeout(TOTAL_TIMEOUT)
            .connect_timeout(CONNECT_TIMEOUT)
            .redirect(reqwest::redirect::Policy::none())
            .retry(reqwest::retry::never())
            .build()?;
        Ok(ReqwestHttp { client })
    }
}

impl Http for ReqwestHttp {
    fn send(&self, request: HttpRequest) -> Result<HttpResponse, HttpError> {
        let method = reqwest::Method::from_bytes(request.method.as_bytes())
            .map_err(|_| HttpError::Unreachable)?;
        let mut builder = self.client.request(method, &request.url);
        for header in &request.headers {
            builder = builder.header(header.name.as_str(), header.value.as_str());
        }
        if let Some(body) = request.body {
            builder = builder.body(body);
        }
        let response = builder.send().map_err(|_| HttpError::Unreachable)?;
        let status = response.status().as_u16();
        let headers = response
            .headers()
            .iter()
            .filter_map(|(name, value)| {
                value
                    .to_str()
                    .ok()
                    .map(|value| HttpHeader::new(name.as_str(), value))
            })
            .collect();
        let body = response
            .bytes()
            .map_err(|_| HttpError::Unreachable)?
            .to_vec();
        Ok(HttpResponse {
            status,
            headers,
            body,
        })
    }
}

#[cfg(test)]
mod tests {
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::{TcpListener, TcpStream};
    use std::sync::mpsc;

    use super::*;

    struct Seen {
        request_line: String,
        headers: Vec<(String, String)>,
        body: Vec<u8>,
    }

    fn read_request(stream: &mut TcpStream) -> Seen {
        let mut reader = BufReader::new(stream.try_clone().unwrap());
        let mut request_line = String::new();
        reader.read_line(&mut request_line).unwrap();
        let mut headers = Vec::new();
        loop {
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            let line = line.trim_end();
            if line.is_empty() {
                break;
            }
            let (name, value) = line.split_once(':').unwrap();
            headers.push((name.trim().to_ascii_lowercase(), value.trim().to_string()));
        }
        let length = headers
            .iter()
            .find(|(name, _)| name == "content-length")
            .map(|(_, value)| value.parse::<usize>().unwrap())
            .unwrap_or(0);
        let mut body = vec![0; length];
        reader.read_exact(&mut body).unwrap();
        Seen {
            request_line: request_line.trim_end().to_string(),
            headers,
            body,
        }
    }

    fn serve_once(reply: &'static str) -> (String, mpsc::Receiver<Seen>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let seen = read_request(&mut stream);
            stream.write_all(reply.as_bytes()).unwrap();
            let _ = tx.send(seen);
        });
        (base, rx)
    }

    fn request(method: &str, url: String, body: Option<&[u8]>) -> HttpRequest {
        HttpRequest {
            method: method.to_string(),
            url,
            headers: vec![HttpHeader::new("X-App-Version", "9.9.9")],
            body: body.map(<[u8]>::to_vec),
        }
    }

    #[test]
    fn a_request_reaches_the_server_as_the_core_built_it() {
        let (base, seen) = serve_once(
            "HTTP/1.1 201 Created\r\nX-Shesh-Transport: sealed-v1\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok",
        );
        let http = ReqwestHttp::new().unwrap();

        let response = http
            .send(request("POST", format!("{base}/api/x"), Some(b"{\"a\":1}")))
            .unwrap();

        assert_eq!(response.status, 201);
        assert_eq!(response.header("x-shesh-transport"), Some("sealed-v1"));
        assert_eq!(response.body, b"ok");
        let seen = seen.recv().unwrap();
        assert_eq!(seen.request_line, "POST /api/x HTTP/1.1");
        assert_eq!(seen.body, b"{\"a\":1}");
        assert!(seen
            .headers
            .contains(&("x-app-version".to_string(), "9.9.9".to_string())));
        assert!(!seen.headers.iter().any(|(name, _)| name == "cookie"));
        assert!(!seen.headers.iter().any(|(name, _)| name == "content-type"));
    }

    #[test]
    fn an_error_status_is_an_answer_not_a_transport_failure() {
        let (base, _seen) = serve_once(
            "HTTP/1.1 503 Service Unavailable\r\nContent-Length: 4\r\nConnection: close\r\n\r\nbusy",
        );
        let http = ReqwestHttp::new().unwrap();

        let response = http.send(request("GET", format!("{base}/"), None)).unwrap();

        assert_eq!(response.status, 503);
        assert_eq!(response.body, b"busy");
    }

    #[test]
    fn a_redirect_is_returned_and_never_followed() {
        let (base, _seen) = serve_once(
            "HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:9/elsewhere\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
        );
        let http = ReqwestHttp::new().unwrap();

        let response = http.send(request("GET", format!("{base}/"), None)).unwrap();

        assert_eq!(response.status, 302);
        assert_eq!(
            response.header("location"),
            Some("http://127.0.0.1:9/elsewhere")
        );
    }

    #[test]
    fn a_dropped_connection_is_unreachable_and_not_retried() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let mut accepted = 0;
            listener.set_nonblocking(false).unwrap();
            while let Ok((mut stream, _)) = listener.accept() {
                accepted += 1;
                let _ = read_request(&mut stream);
                drop(stream);
                let _ = tx.send(accepted);
            }
        });
        let http = ReqwestHttp::new().unwrap();

        let out = http.send(request("DELETE", format!("{base}/api/x"), None));

        assert_eq!(out, Err(HttpError::Unreachable));
        assert_eq!(rx.recv().unwrap(), 1);
        assert!(rx.recv_timeout(Duration::from_millis(500)).is_err());
    }

    #[test]
    fn a_closed_port_is_unreachable() {
        let port = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let http = ReqwestHttp::new().unwrap();

        let out = http.send(request("GET", format!("http://127.0.0.1:{port}/"), None));

        assert_eq!(out, Err(HttpError::Unreachable));
    }
}
