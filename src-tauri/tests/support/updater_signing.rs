use data_encoding::BASE64;

pub fn sign(data: &[u8]) -> (String, String) {
    let key_pair = minisign::KeyPair::generate_unencrypted_keypair().unwrap();
    let signature = minisign::sign(
        Some(&key_pair.pk),
        &key_pair.sk,
        data,
        Some("timestamp:0\tfile:test-payload\tversion:0.0.0"),
        None,
    )
    .unwrap();
    let pubkey_text = key_pair.pk.to_box().unwrap().into_string();
    (
        BASE64.encode(pubkey_text.as_bytes()),
        BASE64.encode(signature.into_string().as_bytes()),
    )
}
