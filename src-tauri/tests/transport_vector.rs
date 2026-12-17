use shesh_desktop::transport;

const VECTOR: &str = include_str!("fixtures/desktop_transport_vector.json");

#[test]
fn a_server_sealed_response_opens_in_rust() {
    let vector: serde_json::Value = serde_json::from_str(VECTOR).unwrap();
    let nonce = vector["request_nonce"].as_str().unwrap();
    let aad = transport::response_aad("GET", "/api/v1/desktop/sync", 200, "vector-install", nonce);

    let (media, body) = transport::open_response(
        vector["device_private_key"].as_str().unwrap(),
        &vector["envelope"],
        &aad,
    )
    .expect("the server-sealed vector must open with the device key");

    assert_eq!(media, "application/json");
    assert_eq!(
        String::from_utf8(body).unwrap(),
        vector["body"].as_str().unwrap()
    );

    let wrong = transport::response_aad("GET", "/api/v1/desktop/sync", 200, "other-install", nonce);
    assert!(transport::open_response(
        vector["device_private_key"].as_str().unwrap(),
        &vector["envelope"],
        &wrong,
    )
    .is_err());
}
